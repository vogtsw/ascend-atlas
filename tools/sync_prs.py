"""Archive upstream PRs in GitHub, separately from the site's public catalog."""
import json
import os
import re
from datetime import datetime, timedelta, timezone
from urllib.error import HTTPError, URLError
from progress import SOURCES, build, references, save
from sync_issues import MARKERS, overlap
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

DATA = Path(__file__).resolve().parents[1] / "data"


def relevant(slug, item):
    if "ascend" in slug.lower() or slug == "hw-native-sys/pto-isa":
        return True
    body = re.sub(r"<!--.*?-->", "", item.get("body") or "", flags=re.S)
    # Generic labels can also be attached to unrelated backends.
    if MARKERS.search(item["title"]):
        return True
    # GPU changes sometimes only mention that NPU paths were excluded.
    gpu = re.search(r"\b(?:CUDA|SM\d+|Hopper|NVIDIA|NVLink)\b", item["title"], re.I)
    for line in body.splitlines():
        if not MARKERS.search(line) or re.search(
                r"\b(?:skip(?:ped)?|not tested|untested|guarded against|unchanged)\b", line, re.I):
            continue
        if not gpu or re.search(r"910[B-C]|950(?:DT|PR)|Ascend [A235]|torch_npu|HCCL", line, re.I):
            return True
    return False


def get(path, **params):
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "Ascend-Atlas"}
    if os.getenv("GITHUB_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["GITHUB_TOKEN"]
    req = Request("https://api.github.com/" + path + "?" + urlencode(params), headers=headers)
    with urlopen(req, timeout=30) as response:
        return json.load(response)


def changes(slug, since):
    page = 1
    while True:
        items = get(f"repos/{slug}/issues", state="all", since=since, sort="updated",
                    direction="asc", per_page=100, page=page)
        yield from (item for item in items if "pull_request" in item)
        if len(items) < 100:
            return
        page += 1


def update(rows, item, framework):
    if (item.get("user") or {}).get("type") == "Bot":
        return
    url = item["html_url"]
    merged = item.get("merged_at") or item.get("pull_request", {}).get("merged_at")
    stage = "merged" if merged else "closed" if item["state"] == "closed" else (
        "draft" if item.get("draft") else "open")
    context = rows.get(url.lower(), {}).get("context_only")
    rows[url.lower()] = dict(url=url, framework=framework, stage=stage,
                     author=(item.get("user") or {}).get("login"), title=item["title"].strip(),
                     updated_at=item["updated_at"], references=references(url, item.get("body")))
    if context:
        rows[url.lower()]["context_only"] = True


def main():
    target = DATA / "prs.json"
    archive = json.loads(target.read_bytes())
    catalog = json.loads((DATA / "atlas.json").read_bytes())
    names = {p["id"]: p["name"] for p in catalog["projects"]}
    rows = {r["url"].lower(): r for r in archive["records"]}
    before = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    cursors = archive.get("synced", {})
    failed = []
    initial = (datetime.now(timezone.utc) - timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    for slug, project in SOURCES.items():
        since = overlap(cursors[slug]) if slug in cursors else initial
        try:
            pending = rows.copy()
            for item in changes(slug, since):
                if item["html_url"].lower() in rows or relevant(slug, item):
                    update(pending, item, names[project])
            rows = pending
            cursors[slug] = before
        except (URLError, TimeoutError, ValueError) as exc:
            if isinstance(exc, HTTPError) and exc.code in (401, 403):
                raise
            failed.append(slug)
            print(f"::warning::{slug}: {exc}")
    for p in catalog["pulls"]:
        url = p["url"]
        row = rows.get(url.lower(), {})
        if row.get("stage") == "merged" and len(row["updated_at"]) > 10:
            continue
        slug, number = url.removeprefix("https://github.com/").split("/pull/")
        update(rows, get(f"repos/{slug}/pulls/{number}"), names[p["project"]])
    output = dict(since=before, synced=cursors, failed=failed, records=sorted(rows.values(), key=lambda r: r["updated_at"], reverse=True))
    save("prs.json", output)
    build(output, catalog)
    print(f"Archived {len(rows)} PRs")


if __name__ == "__main__":
    main()
