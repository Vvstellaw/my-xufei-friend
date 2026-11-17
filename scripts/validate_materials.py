"""Validate archived originals, source records and derived article paragraphs."""

from __future__ import annotations

import hashlib
import json
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[1]


class PageLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.identifiers = set()

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in ("href", "src") and value:
                self.links.append(value)
            if key == "id" and value:
                self.identifiers.add(value)


def validate_html(page: Path) -> int:
    parser = PageLinks()
    parser.feed(page.read_text(encoding="utf-8"))
    for link in parser.links:
        parts = urlsplit(link)
        if parts.scheme in ("http", "https"):
            continue
        target = (page.parent / unquote(parts.path)).resolve() if parts.path else page.resolve()
        if not target.is_relative_to(ROOT) or not target.is_file():
            raise ValueError(f"阅读页链接失效：{page.name} -> {link}")
        if parts.fragment and target == page.resolve() and unquote(parts.fragment) not in parser.identifiers:
            raise ValueError(f"阅读页段落定位失效：{link}")
    return len(parser.links)


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def local_path(value: str) -> Path:
    path = (ROOT / value).resolve()
    if not path.is_relative_to(ROOT):
        raise ValueError(f"归档路径越界：{value}")
    if not path.is_file():
        raise ValueError(f"归档文件不存在：{value}")
    return path


def validate() -> None:
    sources = read_jsonl(ROOT / "data/04_管理记录/sources.jsonl")
    source_ids = [source["id"] for source in sources]
    if len(source_ids) != len(set(source_ids)):
        raise ValueError("来源编号重复")
    sources_by_id = {source["id"]: source for source in sources}
    total_paragraphs = 0
    count = 0
    reading_root = ROOT / "data/02_整理工作区/阅读稿"
    for metadata_path in sorted(reading_root.glob("*/metadata.json")):
        metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        source_id = metadata["source_id"]
        if metadata_path.parent.name != source_id:
            raise ValueError(f"目录与来源编号不一致：{source_id}")
        source = sources_by_id[source_id]
        raw = local_path(metadata["raw_path"])
        digest = hashlib.sha256(raw.read_bytes()).hexdigest()
        if digest != metadata["raw_sha256"] or digest != source["sha256"]:
            raise ValueError(f"原件校验和不一致：{source_id}")
        if metadata["raw_path"] != source["raw_path"]:
            raise ValueError(f"来源登记的原件路径不一致：{source_id}")
        for key in ("transcript_path", "paragraphs_path", "review_path", "transcription_path"):
            local_path(metadata[key])
        paragraphs = read_jsonl(local_path(metadata["paragraphs_path"]))
        identifiers = [paragraph["id"] for paragraph in paragraphs]
        if not identifiers or len(identifiers) != len(set(identifiers)):
            raise ValueError(f"段落为空或编号重复：{source_id}")
        for number, paragraph in enumerate(paragraphs, 1):
            if paragraph["id"] != f"{source_id}-P{number:03d}":
                raise ValueError(f"段落编号顺序错误：{source_id}")
            if paragraph["source_id"] != source_id or not paragraph["text"].strip():
                raise ValueError(f"段落来源或内容错误：{paragraph['id']}")
            if paragraph["index_allowed"] and not (metadata["index_allowed"] and source["index_allowed"]):
                raise ValueError(f"段落未获得来源与材料登记的检索放行：{paragraph['id']}")
        transcription = local_path(metadata["transcription_path"]).read_text(encoding="utf-8")
        transcription_paragraphs = [part.strip() for part in transcription.strip().split("\n\n") if part.strip()]
        if transcription_paragraphs != [paragraph["text"] for paragraph in paragraphs]:
            raise ValueError(f"转写稿与结构化段落不一致：{source_id}")
        article = local_path(metadata["transcript_path"]).read_text(encoding="utf-8")
        if any(paragraph["text"] not in article for paragraph in paragraphs):
            raise ValueError(f"阅读稿遗漏段落：{source_id}")
        candidate_value = metadata.get("candidate_segments_path")
        if candidate_value:
            candidates_path = local_path(candidate_value)
            by_id = {paragraph["id"]: paragraph for paragraph in paragraphs}
            for candidate in read_jsonl(candidates_path):
                expected = "\n\n".join(by_id[pid]["text"] for pid in candidate["paragraph_ids"])
                if candidate["text_original"] != expected or candidate["index_allowed"]:
                    raise ValueError(f"候选片段内容或放行状态错误：{candidate['id']}")
        total_paragraphs += len(paragraphs)
        count += 1
        print(f"通过：{source_id}，{len(paragraphs)} 段，原件 SHA-256 一致")
    if not count:
        raise ValueError("没有可校验的归档材料")
    pages = [ROOT / "data/02_整理工作区/资料目录.html", *sorted(reading_root.glob("*/阅读.html"))]
    link_count = sum(validate_html(page) for page in pages)
    print(f"通过：{count} 份材料，{total_paragraphs} 段；来源、原件、转写、阅读稿和候选片段一致。")
    print(f"通过：{len(pages)} 个离线页面的 {link_count} 个文件链接与段落定位。")


if __name__ == "__main__":
    validate()
