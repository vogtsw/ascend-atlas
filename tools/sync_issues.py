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


def query(variables):
    req = Request("https://api.github.com/graphql",
                  data=json.dumps(dict(query=QUERY, variables=variables)).encode(),
                  headers={"Authorization": "Bearer " + os.environ["GITHUB_TOKEN"],
                           "Content-Type": "application/json", "User-Agent": "Ascend-Atlas"})
    for attempt in range(3):
        try:
            with urlopen(req, timeout=40) as response:
                answer = json.load(response)
            if answer.get("errors"):
                raise ValueError(answer["errors"][0]["message"])
            return answer["data"]["repository"]
        except (URLError, TimeoutError, ValueError) as exc:
            if attempt == 2 or isinstance(exc, HTTPError) and exc.code in (401, 403):
                raise
            time.sleep(2 ** attempt)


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
            rows[url.lower()] = dict(project=project, url=url, title=item["title"],
                                     state=item["state"].lower(), created=item["createdAt"],
                                     updated=item["updatedAt"])
            if item.get("stateReason"):
                rows[url.lower()]["reason"] = item["stateReason"].lower()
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
    for slug, project in catalog:
        try:
            pending = rows.copy()
            count = collect(slug, project, overlap(cursors.get(slug, START)), pending)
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
