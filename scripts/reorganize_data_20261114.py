"""One-time, byte-preserving data relocation. Run --plan before --apply."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parents[1]
RAW = "data/01_原始材料"
WORK = "data/02_整理工作区"
RAG = "data/03_RAG可用资料"
ADMIN = "data/04_管理记录"
OLD_CRAWL = "data/inbox/crawled"
MATERIALS = [
    ("SRC-0004", "少年去游荡", "01_许飞署名文章", "SRC-0004_少年去游荡", "data/raw/SRC-0004", None, "user_provided", "用户提供长图，原始发布页待核实"),
    ("COL-001", "微博置顶文字线索", "90_待补正文的线索", "COL-001_微博置顶文字_未取得原帖", f"{OLD_CRAWL}/batch-2026-11-13-001/COL-001", "https://www.weibo.com/xufei2006?lpage=profileRecom", "crawled", "只收到访客验证页和索引线索，未收到原帖正文"),
    ("COL-002", "后会友期悬崖小屋官方入口", "90_待补正文的线索", "COL-002_后会友期悬崖小屋_仅官方页面", f"{OLD_CRAWL}/batch-2026-11-13-001/COL-002", "https://www.mgtv.com/b/914227/24733768.html", "crawled", "只收到官方页面，未取得原片或字幕"),
    ("COL-003", "父亲写的散文诗MV作品信息与热度", "03_音乐作品", "COL-003_父亲写的散文诗_作品信息与热度", f"{OLD_CRAWL}/batch-2026-11-13-001/COL-003", "https://www.bilibili.com/video/BV1sJ41127wK/", "crawled", "已收作品元数据和统计，未收音视频或歌词全文"),
    ("COL-004", "父亲写的散文诗历史发行报道线索", "90_待补正文的线索", "COL-004_父亲写的散文诗_发行报道抓取失败", f"{OLD_CRAWL}/batch-2026-11-13-001/COL-004", "https://music.yule.sohu.com/20160621/n455428446.shtml", "crawled", "原站请求失败，公开页面服务返回另存在历史批次记录"),
    ("COL-005", "画地为牢与芒果超媒报道", "04_新闻报道与背景", "COL-005_画地为牢_21世纪经济报道", f"{OLD_CRAWL}/batch-2026-11-13-001/COL-005", "https://finance.sina.com.cn/roll/2026-11-03/doc-inixmnqe2350747.shtml", "crawled", "财经报道全文，少量节目引语，不能当作许飞文章或完整字幕"),
    ("COL-101", "人设、创作与节目后的采访自述", "02_采访与节目", "COL-101_人设自述_街声", f"{OLD_CRAWL}/batch-2026-11-13-002/COL-101", "https://dashi.streetvoice.cn/article/20200703/001/", "crawled", "采访和自述混合，含记者叙述及转引，待区分说话者"),
    ("COL-102", "唱哭岳云鹏与音乐创作访谈", "02_采访与节目", "COL-102_唱哭岳云鹏_新京报", f"{OLD_CRAWL}/batch-2026-11-13-002/COL-102", "https://m.bjnews.com.cn/detail/155152327714467.html", "crawled", "记者报道与许飞引语混合，来源质量待审"),
    ("COL-103", "新专辑访谈", "02_采访与节目", "COL-103_新专辑访谈_新浪转载新京报", f"{OLD_CRAWL}/batch-2026-11-13-002/COL-103", "https://news.sina.com.cn/c/2019-08-02/doc-ihytcerm8145036.shtml", "crawled", "采访转载，含记者叙述、许飞引语和歌词，待分开归属"),
    ("COL-104", "独立做音乐访谈与问答", "02_采访与节目", "COL-104_独立做音乐_街声", f"{OLD_CRAWL}/batch-2026-11-13-002/COL-104", "https://dashi.streetvoice.cn/article/20190918/001/", "crawled", "采访与Q&A混合，页内日期2019-09-19，待审"),
    ("COL-201", "后会友期与许飞厉娜评论", "04_新闻报道与背景", "COL-201_后会友期_看理想评论", f"{OLD_CRAWL}/batch-2026-11-14-001/COL-201", "https://www.thepaper.cn/newsDetail_forward_34411688", "crawled", "看理想评论，含多段节目引语，不能当作完整对谈"),
    ("COL-202", "父亲写的散文诗创作采访", "02_采访与节目", "COL-202_父亲写的散文诗_创作采访", f"{OLD_CRAWL}/batch-2026-11-14-001/COL-202", "https://www.sohu.com/a/258681551_726031", "crawled", "页面署名新声有范官微，作品背景访谈，不是歌词全文"),
]

PREFIXES = {
    "data/interim": f"{WORK}/转写与核对",
    "data/processed": f"{WORK}/阅读稿",
    "data/editorial": f"{ADMIN}/编辑理解",
    "data/templates": f"{ADMIN}/模板",
}
EXACT = {
    "data/资料目录.html": f"{WORK}/资料目录.html",
    "data/corpus/sources.jsonl": f"{ADMIN}/sources.jsonl",
    "data/corpus/segments.jsonl": f"{RAG}/事实背景/segments.jsonl",
    "data/inbox/user_provided/README.md": f"{RAW}/00_你提供的材料_直接放这里/README.md",
    "data/inbox/README.md": f"{ADMIN}/目录迁移记录/旧目录说明/原收集箱.md",
    f"{OLD_CRAWL}/README.md": f"{ADMIN}/采集记录/README.md",
    f"{OLD_CRAWL}/热门主题先看.md": "data/热门主题先看.md",
}


def checked(value: str) -> Path:
    target = (ROOT / value).resolve()
    if not target.is_relative_to(ROOT / "data"):
        raise ValueError(f"路径不在项目data目录内：{value}")
    return target


def destination(old: str) -> str:
    if old in EXACT:
        return EXACT[old]
    for mid, title, category, folder, original, *_ in MATERIALS:
        if old.startswith(original + "/"):
            suffix = old[len(original) + 1:]
            base = f"{RAW}/{category}/{folder}"
            if mid == "SRC-0004":
                return f"{base}/{suffix}"
            parts = suffix.split("/")
            attempt = parts.pop(0) if parts[0].startswith("attempt-") else "attempt-001"
            filename = "/".join(parts)
            if filename in {"request.json", "capture.json", "text-capture.json"}:
                return f"{base}/采集记录/{attempt}/{filename}"
            if mid == "COL-003" and attempt == "attempt-001" and filename == "response.html":
                return f"{base}/采集记录/{attempt}/response.html"
            return f"{base}/{filename}"
    for old_prefix, new_prefix in PREFIXES.items():
        if old.startswith(old_prefix + "/"):
            return new_prefix + old[len(old_prefix):]
    if old.startswith(OLD_CRAWL + "/batch-"):
        return f"{ADMIN}/采集记录/" + old[len(OLD_CRAWL) + 1:]
    if old == "data/README.md":
        return old
    raise ValueError(f"没有指定迁移规则：{old}")


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def make_plan() -> list[dict]:
    entries = []
    targets = set()
    for source in sorted((ROOT / "data").rglob("*")):
        if not source.is_file():
            continue
        old = source.relative_to(ROOT).as_posix()
        new = destination(old)
        target = checked(new)
        if new in targets or (old != new and target.exists()):
            raise ValueError(f"目标冲突：{new}")
        targets.add(new)
        entries.append({"old_path": old, "new_path": new, "bytes": source.stat().st_size, "sha256": digest(source)})
    return entries


def write_json(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def update_references(entries: list[dict]) -> None:
    mapping = {entry["old_path"]: entry["new_path"] for entry in entries}
    substitutions = sorted(mapping.items(), key=lambda pair: len(pair[0]), reverse=True)
    substitutions += [(old + "/", new + "/") for old, new in PREFIXES.items()]
    substitutions += [("data/raw/SRC-0004/", f"{RAW}/01_许飞署名文章/SRC-0004_少年去游荡/"),
                      ("data/inbox/user_provided/", f"{RAW}/00_你提供的材料_直接放这里/"),
                      ("data/inbox/crawled/", f"{ADMIN}/采集记录/"),
                      ("data/inbox/", f"{RAW}/00_你提供的材料_直接放这里/")]

    def replace_paths(value):
        if isinstance(value, str):
            for old, new in substitutions:
                value = value.replace(old, new)
            return value
        if isinstance(value, dict):
            return {key: replace_paths(item) for key, item in value.items()}
        if isinstance(value, list):
            return [replace_paths(item) for item in value]
        return value

    # These are application registrations, not original capture logs.
    for value in [f"{ADMIN}/sources.jsonl", f"{WORK}/阅读稿/SRC-0004/metadata.json", f"{WORK}/转写与核对/SRC-0004/segment_candidates.jsonl"]:
        file = checked(value)
        if file.suffix == ".jsonl":
            records = [replace_paths(json.loads(line)) for line in file.read_text(encoding="utf-8").splitlines() if line.strip()]
            file.write_text("".join(json.dumps(item, ensure_ascii=False) + "\n" for item in records), encoding="utf-8")
        else:
            write_json(file, replace_paths(json.loads(file.read_text(encoding="utf-8"))))

    old_pages = {entry["new_path"]: entry["old_path"] for entry in entries if entry["new_path"].endswith(".md")}
    pages = list((ROOT / "docs").glob("*.md")) + [ROOT / "README.md", ROOT / "资料怎么查看.md", ROOT / "scripts/README.md", ROOT / "prototype/README.md"]
    pages += [checked(value) for value in old_pages]
    for page in pages:
        if not page.exists():
            continue
        new_name = page.relative_to(ROOT).as_posix()
        old_page = ROOT / old_pages.get(new_name, new_name)

        def link(match):
            href = match.group(1)
            if re.match(r"(?:https?:|mailto:|#)", href):
                return match.group(0)
            location, mark, fragment = href.partition("#")
            old_target = (old_page.parent / unquote(location)).resolve()
            if not old_target.is_relative_to(ROOT):
                return match.group(0)
            key = old_target.relative_to(ROOT).as_posix()
            target = ROOT / mapping.get(key, key)
            if key not in mapping:
                return match.group(0)
            relative = Path(os.path.relpath(target, page.parent)).as_posix()
            return "](" + relative + (mark + fragment if mark else "") + ")"

        content = re.sub(r"\]\(([^)]+)\)", link, page.read_text(encoding="utf-8"))
        page.write_text(replace_paths(content), encoding="utf-8")


def material_index() -> None:
    records = []
    for mid, title, category, folder, old, url, channel, status in MATERIALS:
        relative = f"{RAW}/{category}/{folder}"
        directory = checked(relative)
        files = [file for file in directory.iterdir() if file.is_file() and (file.name.startswith("response.") or file.suffix in {".jpg", ".txt"})]
        record = {"id": mid, "title": title, "category": category, "acquisition_channel": channel,
                  "storage_directory": relative, "source_url": url, "content_status": status,
                  "source_quality_review": "pending", "index_allowed": False,
                  "files": [{"path": file.relative_to(ROOT).as_posix(), "bytes": file.stat().st_size, "sha256": digest(file)} for file in sorted(files)]}
        if mid == "COL-101":
            record["related_registered_source_id"] = "SRC-0002"
        if mid == "SRC-0004":
            record["transcription_status"] = "checked_against_image"
        write_json(directory / "来源说明.json", record)
        links = [f"- [{file.name}]({file.name})" for file in files]
        note = f"# {title}\n\n资料编号：{mid}。收集渠道：{'你提供' if channel == 'user_provided' else '公开采集'}。\n\n当前内容：{status}。\n\n" + "\n".join(links)
        note += "\n\n原件保持原样；采访或评论中的说话者尚未拆分。当前不因目录分类就进入RAG。\n"
        note += f"\n原始链接：{url or '用户提供图片，原始发布网址待核实'}\n\n[来源与校验值](来源说明.json)\n"
        (directory / "材料说明.md").write_text(note, encoding="utf-8")
        records.append(record)
    write_json(checked(f"{ADMIN}/原始材料目录.json"), {"schema_version": 1, "updated_at": "2026-11-14", "path_base": "project_root", "scope": "raw_inventory_not_rag_allowlist", "materials": records})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--plan", action="store_true")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.plan == args.apply:
        parser.error("请选择 --plan 或 --apply")
    migration_record = checked(f"{ADMIN}/目录迁移记录/2026-11-14_目录迁移.json")
    if migration_record.exists():
        print("本次目录迁移已经执行，不重复移动；请查看现行data/README.md。")
        return
    entries = make_plan()
    print(json.dumps({"files": len(entries), "moved_files": sum(item["old_path"] != item["new_path"] for item in entries), "materials": len(MATERIALS), "workspace": str(ROOT)}, ensure_ascii=False))
    if args.plan:
        return
    moved = []
    try:
        for entry in entries:
            source, target = checked(entry["old_path"]), checked(entry["new_path"])
            if source != target:
                target.parent.mkdir(parents=True, exist_ok=True)
                source.rename(target)
                moved.append((source, target))
        for entry in entries:
            if digest(checked(entry["new_path"])) != entry["sha256"]:
                raise ValueError(f"移动后校验不一致：{entry['new_path']}")
    except Exception:
        for source, target in reversed(moved):
            source.parent.mkdir(parents=True, exist_ok=True)
            target.rename(source)
        raise
    # Empty old directories only: never recursively delete originals.
    for directory in sorted((ROOT / "data").rglob("*"), key=lambda p: len(p.parts), reverse=True):
        if directory.is_dir():
            checked(directory.relative_to(ROOT).as_posix())
            try:
                directory.rmdir()
            except OSError:
                pass
    write_json(checked(f"{ADMIN}/目录迁移记录/2026-11-14_目录迁移.json"), {"date": "2026-11-14", "workspace": str(ROOT), "status": "all_original_files_moved_and_hash_verified", "path_base": "project_root", "capture_logs_preserved_with_historical_paths": True, "files": entries})
    update_references(entries)
    material_index()
    print("迁移完成：所有原有文件移动后逐一核对SHA-256；正文未清洗，来源与RAG审核状态未放行。")


if __name__ == "__main__":
    main()
