"""Keep public Issue metadata for the GitHub repositories linked by Ascend Atlas."""
import json
import os
import re
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

DATA = Path(__file__).resolve().parents[1] / "data"
START = "2026-09-30T16:00:00Z"  # 2026-10-01 00:00 Asia/Shanghai
# Query the issue connection directly: no PRs, no 1,000-result search ceiling.
QUERY = """
query($owner:String!, $name:String!, $since:DateTime!, $cursor:String) {
  repository(owner:$owner, name:$name) {
    nameWithOwner isPrivate
    issues(first:100, after:$cursor, filterBy:{since:$since},
           states:[OPEN,CLOSED], orderBy:{field:UPDATED_AT,direction:ASC}) {
      nodes { number title state stateReason createdAt updatedAt body labels(first:30) { nodes { name } } }
      pageInfo { hasNextPage endCursor }
    }
  }
}
"""
MARKERS = re.compile(
    r"昇腾|升腾|ascend(?!ing)|torch[._-]?npu|mindie|mindspeed|hccl|"
    r"(?<![a-z])(?:cann|npu[s]?|910[b-c]\d?|950pr|950dt)(?![a-z])", re.I)


def sources(catalog):
    result = {}
    for row in [*catalog["projects"], *catalog["models"], *catalog["pulls"]]:
        for link in row.get("links", [row.get("url", "")]):
            match = re.match(r"https://github\.com/([\w.-]+/[\w.-]+)(?:/|$)", link)
            if match:
                slug = match[1]
                result.setdefault(slug.lower(), (slug, row.get("project") or row["id"]))
    return sorted(result.values())


def relevant(slug, item):
    if "ascend" in slug.lower() or slug.lower() == "hw-native-sys/pto-isa":
        return True
    # Ignore HTML template comments, which often enumerate every device.
    body = re.sub(r"<!--.*?-->", "", item.get("body") or "", flags=re.S)
    labels = [label["name"] for label in (item.get("labels") or {}).get("nodes", [])]
    return bool(MARKERS.search(" ".join([item["title"], *labels, body])))


LINK_QUERY = """
query($owner:String!, $name:String!, $number:Int!) {
  repository(owner:$owner, name:$name) {
    isPrivate
    issueOrPullRequest(number:$number) {
      ... on Issue { url title state stateReason createdAt updatedAt }
    }
  }
}
"""


def query(variables, document=QUERY):
    req = Request("https://api.github.com/graphql",
                  data=json.dumps(dict(query=document, variables=variables)).encode(),
                  headers={"Authorization": "Bearer " + os.environ["GITHUB_TOKEN"],
                           "Content-Type": "application/json", "User-Agent": "Ascend-Atlas"})
    for attempt in range(3):
        try:
            with urlopen(req, timeout=40) as response:
                answer = json.load(response)
            if document == LINK_QUERY and answer.get("errors") and all(
                    e.get("type") == "NOT_FOUND" for e in answer["errors"]):
                return None
            if answer.get("errors"):
                raise ValueError(answer["errors"][0]["message"])
            return answer["data"]["repository"]
        except (URLError, TimeoutError, ValueError) as exc:
            if attempt == 2 or isinstance(exc, HTTPError) and exc.code in (401, 403):
                raise
            time.sleep(2 ** attempt)


def store(rows, url, project, item):
    row = dict(project=project, url=url, title=item["title"], state=item["state"].lower(),
               created=item["createdAt"], updated=item["updatedAt"])
    if item.get("stateReason"):
        row["reason"] = item["stateReason"].lower()
    rows[url.lower()] = row


def linked_candidates(prs, manual):
    # General-purpose repositories may describe the device only in the PR.
    links = {}
    for pr in prs:
        slug = pr["url"].removeprefix("https://github.com/").split("/pull/")[0].lower()
        if pr.get("context_only") or "ascend" in slug or slug == "hw-native-sys/pto-isa":
            continue
        if pr["url"] in manual:
            refs = [manual[pr["url"]]]
        elif MARKERS.search(pr["title"]):
            refs = pr.get("references", [])
        else:
            continue
        for url in refs:
            match = re.fullmatch(r"https://github[.]com/([\w.-]+/[\w.-]+)/issues/([1-9]\d{0,8})", url)
            if match and match[1].lower() == slug:
                links.setdefault(slug, set()).add(int(match[2]))
    return links


def collect_linked(slug, project, numbers, rows):
    owner, name = slug.split("/")
    for number in sorted(numbers):
        key = f"https://github.com/{slug}/issues/{number}".lower()
        if key in rows:
            continue
        repo = query(dict(owner=owner, name=name, number=number), LINK_QUERY)
        if not repo or repo["isPrivate"]:
            continue
        item = repo["issueOrPullRequest"]
        if item and item.get("url", "").lower() == key and item["updatedAt"] >= START:
            store(rows, item["url"], project, item)


def collect(slug, project, since, rows):
    owner, name = slug.split("/")
    cursor = None
    scanned = 0
    while True:
        repository = query(dict(owner=owner, name=name, since=since, cursor=cursor))
        if not repository or repository["isPrivate"]:
            raise ValueError("Not a public repository")
        page = repository["issues"]
        for item in page["nodes"]:
            scanned += 1
            url = f'https://github.com/{repository["nameWithOwner"]}/issues/{item["number"]}'
            if item["updatedAt"] < START or (url.lower() not in rows and not relevant(slug, item)):
                continue
            store(rows, url, project, item)
        if not page["pageInfo"]["hasNextPage"]:
            return scanned
        cursor = page["pageInfo"]["endCursor"]


def overlap(timestamp):
    # Re-read the last day: page boundaries can move during a multi-page scan.
    point = datetime.fromisoformat(timestamp.replace("Z", "+00:00")) - timedelta(days=1)
    return max(START, point.strftime("%Y-%m-%dT%H:%M:%SZ"))


def main():
    target = DATA / "issues.json"
    archive = json.loads(target.read_bytes()) if target.exists() else {}
    rows = {r["url"].lower(): r for r in archive.get("records", [])}
    cursors = archive.get("synced", {})
    failed = []
    before = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    catalog = sources(json.loads((DATA / "atlas.json").read_bytes()))
    cursors = {slug: cursors[slug] for slug, _ in catalog if slug in cursors}
    links = linked_candidates(json.loads((DATA / "prs.json").read_bytes())["records"],
                              json.loads((DATA / "links.json").read_bytes()))
    for slug, project in catalog:
        try:
            pending = rows.copy()
            count = collect(slug, project, overlap(cursors.get(slug, START)), pending)
            collect_linked(slug, project, links.get(slug.lower(), ()), pending)
            rows = pending
            cursors[slug] = before
            print(slug, count, "scanned;", len(rows), "saved", flush=True)
        except (URLError, TimeoutError, ValueError, KeyError, TypeError) as exc:
            if isinstance(exc, HTTPError) and exc.code in (401, 403):
                raise
            print(f"::warning::{slug}: {exc}", flush=True)
            failed.append(slug)
            if len(failed) >= 4 and not cursors:
                raise
    output = dict(start=START, synced=cursors, failed=failed,
                  records=sorted(rows.values(), key=lambda r: (r["updated"], r["url"]), reverse=True))
    target.write_bytes((json.dumps(output, ensure_ascii=False, indent=2) + "\n").encode())
    print(f"Saved {len(rows)} issues; {len(failed)} repositories need retry.")


if __name__ == "__main__":
    main()
