"""Build the public PR index without publishing raw body excerpts in the UI."""
import json
import re
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "data"
# Values are catalog project IDs. Only dedicated repositories use full collection.
SOURCES = {
    "vllm-project/vllm-ascend": "vllm",
    "verl-project/verl-ascend-recipe": "verl",
    "verl-project/verl": "verl",
    "sgl-project/sglang": "sglang",
    "kvcache-ai/Mooncake": "mooncake",
    "Ascend/TransferQueue": "transferqueue",
    "Ascend/pytorch": "pytorch",
    "modelscope/ms-swift": "swift",
    "ByteDance-Seed/VeOmni": "veomni",
    "LMCache/LMCache": "lmcache",
    "hw-native-sys/pto-isa": "pto",
    "ggml-org/llama.cpp": "llamacpp",
    "hiyouga/LLaMA-Factory": "llamafactory",
    "Ascend/MindSpeed": "mindspeed",
    "Ascend/MindSpeed-LLM": "mindspeed",
    "Ascend/MindIE-LLM": "mindie",
}
REFERENCE = re.compile(
    r"(?:^|\s)(?:fix(?:es|ed)?|close[sd]?|resolve[sd]?|refs?|addresses|related to|part of|"
    r"implements|关联任务|关联问题|解决|修复)\s*[:：]?\s+"
    r"(?:(?:https://github\.com/)?(?P<repo>[\w.-]+/[\w.-]+))?"
    r"(?:#|/issues/)(?P<id>\d+)\b", re.I)


def references(url, body):
    base = url.split("/pull/")[0]
    plain = re.sub(r"<!--.*?-->|~~~.*?~~~|\x60{3}.*?\x60{3}|\x60[^\n\x60]*\x60|^>.*?$", "", body or "", flags=re.S | re.M)
    return sorted({f'{base}/issues/{m["id"]}' for m in REFERENCE.finditer(plain)
                   if not m["repo"] or base.lower() == "https://github.com/" + m["repo"].lower()})


def read(name):
    return json.loads((DATA / name).read_bytes())


def save(name, data):
    (DATA / name).write_bytes((json.dumps(data, indent=2, ensure_ascii=False) + "\n").encode())


def build(archive, catalog):
    issues = {r["url"].lower(): r for r in read("issues.json")["records"]}
    reviews = read("reviews.json")
    ids = {p["url"].lower(): p["project"] for p in catalog["pulls"]}
    public = []
    for row in archive["records"]:
        url = row["url"]
        slug = url.split("/pull/")[0].removeprefix("https://github.com/")
        project = SOURCES.get(slug) or ids.get(url.lower())
        if not project or row.get("context_only"):
            continue
        review = reviews.get(url, {})
        links = [review["issue"]] if review else row.get("references", [])
        linked = [issues[u.lower()] for u in links if u.lower() in issues]
        item = dict(project=project, url=url, title=row["title"], by=row["author"] or "ghost",
                    stage=row["stage"], date=row["updated_at"][:10])
        if linked:
            item["issues"] = [{"url": r["url"], "title": r["title"]} for r in linked]
        if review:
            if not linked:
                raise ValueError("Missing Issue: " + review["issue"])
            item.update(plan=review["plan"], result=review.get("result", ""))
        public.append(item)
    if missing := reviews.keys() - {p["url"] for p in public}:
        raise ValueError(f"Missing reviewed PRs: {missing}")
    save("progress.json", dict(since=archive["since"], failed=archive.get("failed", []), records=public))


if __name__ == "__main__":
    build(read("prs.json"), read("atlas.json"))
