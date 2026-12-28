"""Validate the public catalog, build the offline JS bundle, or search locally."""
import argparse
import json
import re
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data/atlas.json"
OUT = ROOT / "assets/catalog.js"


def require(ok, message):
    if not ok:
        raise ValueError(message)


def strings(row, keys):
    for k in keys.split():
        require(isinstance(row[k], str) and row[k].strip(), f"Missing text: {k} in {row}")


def url(link):
    parts = urlsplit(link)
    require(parts.scheme == "https" and parts.hostname and not parts.username
            and not parts.password and not re.search(r'[\s\\<>"\x00-\x1f]', link),
            f"Invalid public URL: {link}")


def validate(d):
    date.fromisoformat(d["date"])
    topics = set(d["paperTags"])
    seen_papers = set()
    for paper in d["papers"]:
        strings(paper, "title date url")
        url(paper["url"])
        require(paper["url"] not in seen_papers, paper["url"])
        seen_papers.add(paper["url"])
        require(date.fromisoformat(paper["date"]) <= date.fromisoformat(d["date"]), paper)
        tags = paper["tags"]
        require(isinstance(tags, list) and tags and set(tags) <= topics and len(set(tags)) == len(tags), paper)
    require(isinstance(d["chips"], list) and len(set(d["chips"])) == len(d["chips"])
            and all(isinstance(c, str) and c.strip() for c in d["chips"]), "Invalid chip list")
    ids = set()
    for p in d["projects"]:
        strings(p, "id name group status summary detail")
        require(re.fullmatch(r"[a-z0-9-]+", p["id"]) and p["id"] not in ids, p["id"])
        ids.add(p["id"])
        require(p["status"] in {"已适配", "有配方", "部分适配", "社区方案", "配套工具", "待验证"}, p)
        require(p["group"] in {"Agent RL", "推理服务", "算子开发", "训练微调", "环境与调度"}, p)
        require(isinstance(p["links"], list) and p["links"], p)
        for link in p["links"]:
            url(link)
        if "task" in p:
            strings(p["task"], "kind area title context accept")
            require(p["task"]["kind"] in {"适配需求", "复现需求", "优化需求"}, p)
            require(p["task"]["area"] in {"预训练", "后训练", "推理", "算子", "Agent", "训练环境", "其他"}, p)
            require(set(p["task"].get("chips", [])) <= set(d["chips"]), p)
    lead_names = set()
    for lead in d.get("modelLeads", []):
        strings(lead, "name url status task note")
        require(lead["status"] in {"待核实", "待适配", "待上游发布", "适配受阻", "已有方案", "已有补丁"}, lead)
        require(lead["name"] not in lead_names, lead["name"])
        lead_names.add(lead["name"])
        require(lead["task"] in d["modelTags"][lead["name"]], lead)
        url(lead["url"])
        if lead["status"] in {"待适配", "待上游发布"} or lead.get("reference"):
            url(lead["reference"])
        if lead["status"] in {"适配受阻", "已有方案", "已有补丁"} or lead.get("proof"):
            url(lead["proof"])
    for labels in d.get("modelTags", {}).values():
        require(isinstance(labels, list) and labels and len(set(labels)) == len(labels)
                and all(isinstance(t, str) and t.strip() for t in labels), labels)
    configurations = {}
    issues = set()
    for name in ("models", "pulls", "receipts"):
        seen = set()
        for r in d[name]:
            require(r["project"] in ids, r)
            url(r["url"])
            if name == "models":
                strings(r, "id name route status")
                require(re.fullmatch(r"[a-z0-9-]+", r["id"]) and r["id"] not in configurations, r)
                configurations[r["id"]] = r
                require(r["status"] in {"上游支持", "仅功能支持", "实验性", "有配方", "已停维", "社区实践", "待验证"}, r)
                if "scene" in r:
                    require(r["scene"] in {"训练", "推理"}, r)
                if "topic" in r:
                    require(r["topic"] in {"算子优化", "训练优化", "推理优化"}, r)
                    strings(r, "note")
                    require(r["status"] == "社区实践", r)
                if "guide" in r:
                    url(r["guide"])
                if "note" in r:
                    strings(r, "note")
                key = (r["project"], r["name"], r["route"], tuple(r["chips"]), r["url"])
            else:
                require(re.fullmatch("[a-zA-Z0-9-]+", r["by"]), r)
                key = r["url"]
                if name == "pulls":
                    require(re.fullmatch(r"https://github.com/[^/]+/[^/]+/pull/[0-9]+", key), key)
                    strings(r, "title stage")
                    require(r["stage"] in {"draft", "open", "closed", "merged"}, r)
                    date.fromisoformat(r["date"])
                else:
                    strings(r, "hardware version command result")
                    if "config" in r:
                        strings(r, "config chip repository")
                        model = configurations.get(r["config"])
                        require(model and model["project"] == r["project"] and len(r["chip"]) <= 40, r)
                        url(r["repository"])
                        if "issue" in r:
                            number = r["issue"]
                            require(type(number) is int and number > 0 and number not in issues, r)
                            issues.add(number)
            require(key not in seen, f"Duplicate: {key}")
            seen.add(key)
    for r in d["projects"] + d["models"] + d.get("modelLeads", []):
        require(isinstance(r["chips"], list) and all(isinstance(c, str) and c for c in r["chips"]), r)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["check", "build", "find"])
    parser.add_argument("query", nargs="?", default="")
    args = parser.parse_args()
    data = json.loads(DATA.read_text(encoding="utf-8"))
    validate(data)
    if args.action == "find":
        for kind in ["projects", "models", "modelLeads", "pulls", "receipts", "papers"]:
            for r in data[kind]:
                if all(w in json.dumps(r, ensure_ascii=False).casefold() for w in args.query.casefold().split()):
                    print(kind, r.get("name", r.get("project", r.get("date"))), r.get("status", r.get("stage", " / ".join(r.get("tags", [])))),
                          r.get("summary") or r.get("title") or r.get("route") or r.get("result"),
                          r.get("url") or r["links"][0], sep="\t")
        return
    bundle = "// Generated by tools/atlas.py build. Edit data/atlas.json instead.\nwindow.ATLAS = "
    bundle += json.dumps(data, ensure_ascii=False, indent=2) + ";\n"
    if args.action == "build":
        OUT.write_bytes(bundle.encode("utf-8"))
    require(OUT.read_text(encoding="utf-8") == bundle, "Stale catalog. Run: python tools/atlas.py build")
    print("OK", data["date"], {k: len(v) for k, v in data.items() if isinstance(v, list)})


if __name__ == "__main__":
    main()
