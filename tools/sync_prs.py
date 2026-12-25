"""Archive upstream PRs in GitHub, separately from the site's public catalog."""
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

DATA = Path(__file__).resolve().parents[1] / "data"
SOURCES = {"vllm-project/vllm-ascend": "vLLM-Ascend",
           "verl-project/verl-ascend-recipe": "verl-ascend-recipe"}


def get(path, **params):
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "Ascend-Atlas"}
    if os.getenv("GITHUB_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["GITHUB_TOKEN"]
    req = Request("https://api.github.com/" + path + "?" + urlencode(params), headers=headers)
    with urlopen(req, timeout=30) as response:
        return json.load(response)


def changes(slug, since):
    if not since:
        yield from get("search/issues", q=f"is:pr repo:{slug}", sort="updated",
                       order="desc", per_page=20)["items"]
        return
    page = 1
    while True:
        items = get(f"repos/{slug}/issues", state="all", since=since, sort="updated",
                    direction="asc", per_page=100, page=page)
        yield from (item for item in items if "pull_request" in item)
        if len(items) < 100:
            return
        page += 1


def excerpt(text):
    lines = [s.strip(" -*\t") for s in text.splitlines()
             if s.strip() and not s.lstrip().startswith(("#", "|", ">", "- [", "<", "~~~"))]
    value = re.sub(r"\[([^\]]+)\]\(https?://[^)]+\)", r"\1", " ".join(lines))
    value = re.sub(r"\s+", " ", value).strip()
    return value if len(value) <= 320 else value[:317].rsplit(" ", 1)[0] + "…"


def summarize(item):
    body = re.sub(r"<!--.*?-->|~~~.*?~~~|```.*?```", "", item.get("body") or "", flags=re.S)
    parts = re.split(r"^#{1,6}[ \t]+(.+?)\s*$", body, flags=re.M)
    problem, solution = "", ""
    for heading, content in zip(parts[1::2], parts[2::2]):
        if re.match(r"problem|motivation|background|问题|背景|动机", heading, re.I):
            problem = problem or excerpt(content)
        elif re.match(r"solution|fix|changes|what|summary|方案|改动|概述|主要改动", heading, re.I):
            solution = solution or excerpt(content)
    fallback = next((excerpt(part) for part in parts[::2] if excerpt(part) and excerpt(part) != problem), "")
    return problem or item["title"].strip(), solution or fallback or "未单列方案，见原 PR"


def update(rows, item, framework):
    if (item.get("user") or {}).get("type") == "Bot":
        return
    url = item["html_url"]
    old = rows.get(url.lower(), {})
    merged = item.get("merged_at") or item.get("pull_request", {}).get("merged_at")
    stage = "merged" if merged else "closed" if item["state"] == "closed" else (
        "draft" if item.get("draft") else "open")
    curated = old.get("summary_source") == "curated"
    problem, solution = (old["problem"], old["solution"]) if curated else summarize(item)
    rows[url.lower()] = dict(url=url, framework=framework, problem=problem, solution=solution,
                     summary_source="curated" if curated else "pr_excerpt", stage=stage,
                     author=(item.get("user") or {}).get("login"), title=item["title"].strip(),
                     updated_at=item["updated_at"])


def main():
    target = DATA / "prs.json"
    archive = json.loads(target.read_bytes())
    catalog = json.loads((DATA / "atlas.json").read_bytes())
    names = {p["id"]: p["name"] for p in catalog["projects"]}
    rows = {r["url"].lower(): r for r in archive["records"]}
    before = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for slug, framework in SOURCES.items():
        for item in changes(slug, archive.get("since")):
            update(rows, item, framework)
    for p in catalog["pulls"]:
        url = p["url"]
        row = rows.get(url.lower(), {})
        if row.get("stage") == "merged" and len(row["updated_at"]) > 10:
            continue
        slug, number = url.removeprefix("https://github.com/").split("/pull/")
        update(rows, get(f"repos/{slug}/pulls/{number}"), SOURCES.get(slug, names[p["project"]]))
    output = dict(since=before, records=sorted(rows.values(), key=lambda r: r["updated_at"], reverse=True))
    target.write_bytes((json.dumps(output, indent=2, ensure_ascii=False) + "\n").encode())
    print(f"Archived {len(rows)} PRs")


if __name__ == "__main__":
    main()
