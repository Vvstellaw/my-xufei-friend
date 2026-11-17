"""Reproducible, local first-round text preparation; no network or model calls."""
from __future__ import annotations

import hashlib
import html as html_std
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

from lxml import html

ROOT = Path(__file__).resolve().parents[1]
RUN = "round1-2026-11-14"
OUT = ROOT / "data/02_整理工作区/批次结果" / RUN
READING = ROOT / "data/02_整理工作区/阅读稿"
INPUTS: dict[str, dict] = {}
SOURCES: dict[str, dict] = {}
PARAGRAPHS: dict[str, list[dict]] = {}
CHUNKS: list[dict] = []
REJECTED: list[dict] = []
MAX_CHARS = 400
SELECTED = ["RCV-20261114-001", "COL-201", "COL-005", "COL-202", "COL-003", "SRC-0004", "COL-101"]
PUBLISHED = {"COL-201": "2026-11-06", "COL-005": "2026-11-03", "COL-202": "2018-10-10", "COL-003": "2019-11-22", "SRC-0004": "2016-11-29", "COL-101": "2020-07-03"}


def relative(path: Path) -> str:
    return path.resolve().relative_to(ROOT).as_posix()


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_input(path: Path) -> bytes:
    resolved = path.resolve()
    if not resolved.is_relative_to(ROOT):
        raise ValueError("Input outside workspace")
    data = resolved.read_bytes()
    INPUTS[relative(resolved)] = {"path": relative(resolved), "bytes": len(data), "sha256": sha(data)}
    return data


def read_json(path: Path):
    return json.loads(read_input(path).decode("utf-8-sig"))


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in read_input(path).decode("utf-8-sig").splitlines() if line.strip()]


def write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def write_jsonl(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(row, ensure_ascii=False) + "\n" for row in rows), encoding="utf-8")


def normalize(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip()


def source(sid: str, kind: str, author_status: str, title: str | None = None) -> dict:
    item = INVENTORY[sid]
    result = {"source_id": sid, "title": title or item["title"], "source_type": kind,
              "source_url": item.get("source_url"), "source_directory": item["storage_directory"],
              "published_at": PUBLISHED.get(sid), "author_status": author_status,
              "formal_index_allowed": False, "experiment_scope": "user_authorized_internal_round1",
              "selection_note": "", "excluded_note": ""}
    for record in item["files"]:
        data = read_input(ROOT / record["path"])
        if sha(data) != record["sha256"]:
            raise ValueError(f"Original checksum mismatch: {record['path']}")
    SOURCES[sid] = result
    PARAGRAPHS[sid] = []
    return result


def paragraph(sid: str, pid: str, text: str, path: str, locator: dict,
              kind: str, speaker: str | None, *, uncertain: bool = False,
              note: str | None = None, quote_verified: bool = False) -> dict:
    row = {"id": pid, "source_id": sid, "text": text, "source_path": path,
           "locator": locator, "content_type": kind, "speaker": speaker,
           "author_status": SOURCES[sid]["author_status"], "quote_verified": quote_verified,
           "uncertainty": uncertain, "uncertainty_note": note,
           "text_sha256": sha(text.encode("utf-8"))}
    PARAGRAPHS[sid].append(row)
    return row


def html_paragraphs(sid: str) -> tuple[Path, list[dict]]:
    path = ROOT / INVENTORY[sid]["storage_directory"] / "response.html"
    # Explicit UTF-8 avoids lxml's Latin-1 fallback on the Sohu response.
    tree = html.fromstring(read_input(path).decode("utf-8-sig"))
    return path, [{"index": i, "text": normalize(node.text_content()),
                   "xpath": tree.getroottree().getpath(node)} for i, node in enumerate(tree.xpath("//p"))]


def add_html(sid: str, path: Path, row: dict, kind: str, speaker: str | None) -> dict:
    return paragraph(sid, f"{sid}-P{row['index'] + 1:03d}", row["text"], relative(path),
                     {"type": "html_xpath", "xpath": row["xpath"], "normalization": "whitespace_only"}, kind, speaker)


def split_semantically(text: str) -> list[str]:
    if len(text) <= MAX_CHARS:
        return [text]
    units = [part for part in re.split(r"(?<=[。！？])|(?<=\n\n)", text) if part]
    result, current = [], ""
    for unit in units:
        if len(unit) > MAX_CHARS:
            raise ValueError("An indivisible sentence exceeds the safe embedding length; review before indexing")
        if current and len(current + unit) > MAX_CHARS:
            result.append(current.strip())
            current = ""
        current += unit
    if current.strip():
        result.append(current.strip())
    return result


def chunk(sid: str, rows: list[dict], usage: list[str], *, note: str = "",
          quote_as_person_allowed: bool = False, kind: str | None = None) -> None:
    if not rows:
        return
    if any(row["uncertainty"] or "[无法辨认]" in row["text"] for row in rows):
        REJECTED.append({"source_id": sid, "paragraph_ids": [row["id"] for row in rows], "reason": "uncertain_transcription", "notes": [row["uncertainty_note"] for row in rows]})
        return
    full = "\n\n".join(row["text"] for row in rows)
    for part in split_semantically(full):
        number = 1 + sum(item["source_id"] == sid for item in CHUNKS)
        cid = f"{sid}-C{number:03d}"
        CHUNKS.append({"id": cid, "chunk_id": cid, "source_id": sid,
                       "title": SOURCES[sid]["title"], "text": part, "usage": usage,
                       "source_type": SOURCES[sid]["source_type"], "content_type": kind or rows[0]["content_type"],
                       "published_at": SOURCES[sid]["published_at"],
                       "source_path": rows[0]["source_path"], "source_paths": list(dict.fromkeys(row["source_path"] for row in rows)),
                       "locator": {"paragraph_ids": [row["id"] for row in rows], "locations": [row["locator"] for row in rows]},
                       "speaker": rows[0]["speaker"] if all(row["speaker"] == rows[0]["speaker"] for row in rows) else "mixed",
                       "author_status": SOURCES[sid]["author_status"],
                       "quote_verified": all(row["quote_verified"] for row in rows),
                       "quote_as_person_allowed": quote_as_person_allowed,
                       "factual_claims_allowed": "fact" in usage,
                       "claim_scope": "attributed_source_only_not_independent_verification",
                       "uncertainty": False, "review_status": "initial_processing_checked_internal_only",
                       "index_allowed": False, "formal_index_allowed": False,
                       "experiment_index_allowed": True, "experiment_scope": "user_authorized_internal_round1",
                       "selection_note": note, "text_sha256": sha(part.encode("utf-8")),
                       "parent_text_sha256": sha(full.encode("utf-8")), "parent_text_characters": len(full)})


def prepare_images() -> None:
    sid = "RCV-20261114-001"
    item = source(sid, "user_provided_style_candidate", "author_unverified_from_reposted_screenshots")
    item["selection_note"] = "全部10张图片进入逐图核对稿；清楚的配文仅作为用户指定的内部风格候选，不当已核实许飞原话或事实。"
    item["excluded_note"] = "I024-B02、I027-B01、I029-B02含遮挡/裁切，留稿不入索引；I024-B01王尔德转引、I023-B01引号句归属未知，也不作本人风格。"
    directory = ROOT / "data/02_整理工作区/转写与核对" / sid
    pages = read_jsonl(directory / "pages_22_26.jsonl") + read_jsonl(directory / "pages_27_31.jsonl")
    if sorted(page["image_number"] for page in pages) != list(range(22, 32)):
        raise ValueError("All ten distinct image records are required")
    for page in sorted(pages, key=lambda row: row["image_number"]):
        for block in sorted(page["blocks"], key=lambda row: row["order"]):
            row = paragraph(sid, f"{sid}-{block['block_id']}", block["text"], page["source_image"],
                            {"type": "image_visual_block", "image_number_in_filename": page["image_number"],
                             "block_id": block["block_id"], "block_order": block["order"],
                             "page_order_status": "filename_order_candidate_not_verified_original_pagination"},
                            "third_party_quote" if block["block_id"] == "I024-B01" else "style_candidate_unverified_author",
                            None, uncertain=block["uncertain"], note=block["uncertainty_note"])
            if block["block_id"] in {"I024-B01", "I023-B01"}:
                REJECTED.append({"source_id": sid, "paragraph_ids": [row["id"]], "reason": "third_party_or_unattributed_quote_not_person_style"})
            else:
                chunk(sid, [row], ["style"], note="用户提供的写作参考；作者尚未核实，不可当本人事实或本人引语")
    item["image_count"] = len(pages)
    item["extraction_method"] = "assistant_visual_transcription_and_image_recheck_not_automated_ocr"


def prepare_programme() -> None:
    sid = "COL-201"
    item = source(sid, "media_commentary_with_program_quotes", "看理想署名作者吴呈杰；非许飞文章")
    item["selection_note"] = "只选第02节许飞与厉娜相关的背景、鸭舌、家一样安稳的感觉、长信及心结等场景；媒体评价与引语一并保留归属。"
    item["excluded_note"] = "剔除站点导航、其他嘉宾章节及与人物无关的理论转引；并非官方节目逐字稿，节目引语未与原片核验。"
    path, rows = html_paragraphs(sid)
    by_text = {row["index"]: row for row in rows}
    assert by_text[17]["text"].startswith("老秀粉大概没想到") and by_text[28]["text"] == "03."
    selected = {}
    for number in [17, 18, 19, 20, 21, 22, 24, 25]:
        selected[number] = add_html(sid, path, by_text[number], "media_report_and_interpretation", "吴呈杰（评论中转述许飞/厉娜）")
    for numbers in [[17, 18], [19, 20], [21, 22], [24, 25]]:
        chunk(sid, [selected[number] for number in numbers], ["fact"], note="只支持带来源归属的节目报道/解读，不证明争议真相或私下内心")


def prepare_popularity() -> None:
    sid = "COL-005"
    item = source(sid, "media_report_republication", "21世纪经济报道记者贺泓源、实习生王瀚迎；新浪转载")
    item["selection_note"] = "只选开头画地为牢引语与节目级市占率两段。"
    item["excluded_note"] = "财经公司分析、股票和其余消费快讯与本轮人物语料无关，未纳入片段。节目市场占有率不等于语录点赞量。"
    path, rows = html_paragraphs(sid)
    assert "我画地为牢" in rows[3]["text"] and "74.3%" in rows[4]["text"]
    selected = [add_html(sid, path, rows[number], "program_popularity_reporting", "21世纪经济报道（含节目引语）") for number in [3, 4]]
    chunk(sid, selected, ["fact"], note="节目引语未经原片核验，比例是报道中的节目级统计")


def prepare_song_interview() -> None:
    sid = "COL-202"
    item = source(sid, "program_account_published_interview", "搜狐页面署名新声有范官微，明确标注许飞回答；账号认证未另核验")
    item["selection_note"] = "保留4组完整Q&A及文末给学员的祝福，Q2/Q3为必选作品创作信息；同时保留问题而非只摘金句。"
    item["excluded_note"] = "不收开头广告情绪文案、宣传排期、导航及图片水印；这不是歌词全文，也未核对访谈音视频。"
    path, rows = html_paragraphs(sid)
    assert "Q2：《父亲写的散文诗》" in rows[19]["text"] and "董玉方" in rows[20]["text"]
    for q, a in [(16, 17), (19, 20), (21, 22), (24, 25)]:
        question = add_html(sid, path, rows[q], "interview_question", "采访者")
        answer = add_html(sid, path, rows[a], "published_interview_answer", "许飞（页面标注回答）")
        chunk(sid, [question, answer], ["style", "fact"], note="采访文字含问题与回答；引用应说明来自发布采访，不伪装成原片已核对")
    answer = add_html(sid, path, rows[27], "published_interview_answer", "许飞（页面标注回答）")
    chunk(sid, [answer], ["style", "fact"], note="文末祝福，保留采访语境")


def prepare_song_metadata() -> None:
    sid = "COL-003"
    item = source(sid, "platform_work_metadata", "平台发布账号显示许飞_FeiXu，认证状态未另核验")
    item["selection_note"] = "读取成功公开JSON的标题、发布账号、原简介署名及统计字段。"
    item["excluded_note"] = "失败接口响应不入索引；未收到歌词或MV音视频。数字只对应采集时点的这一条MV。"
    directory = ROOT / INVENTORY[sid]["storage_directory"]
    data = read_json(directory / "response.json")
    assert data["code"] == 0
    work = data["data"]
    capture = read_json(directory / "采集记录/attempt-002/capture.json")
    metadata = f"视频标题：{work['title']}\n发布账号显示名：{work['owner']['name']}\n原始简介：{work['desc']}"
    row = paragraph(sid, f"{sid}-P001", metadata, relative(directory / "response.json"),
                    {"type": "json_fields", "fields": ["data.title", "data.owner.name", "data.desc"], "derivation": "verbatim_field_projection_with_labels"}, "work_credits", "平台作品资料")
    chunk(sid, [row], ["fact"], note="词、曲、演唱分别归属；简介不是歌词")
    metrics = work["stat"]
    text = f"统计采集时间（UTC）：{capture['collected_at_utc']}\n作品：{work['title']}\n播放：{metrics['view']}；点赞：{metrics['like']}；收藏：{metrics['favorite']}；投币：{metrics['coin']}；分享：{metrics['share']}；评论：{metrics['reply']}；弹幕：{metrics['danmaku']}。"
    row = paragraph(sid, f"{sid}-P002", text, relative(directory / "response.json"),
                    {"type": "json_fields", "fields": ["data.stat"], "captured_at_utc": capture["collected_at_utc"], "capture_record": relative(directory / "采集记录/attempt-002/capture.json")}, "timestamped_work_statistics", "平台统计")
    chunk(sid, [row], ["fact"], note="采集时点统计，不是今天实时值或采访点赞量")


def prepare_existing_essay() -> None:
    sid = "SRC-0004"
    item = source(sid, "user_supplied_signed_article_screenshot", "截图署名许飞；原始发布网址待核实")
    item["selection_note"] = "读取此前核对过的24段，段落正文不改；只选正文2–21，祝词和签名不作检索片段。"
    item["excluded_note"] = "开头柏拉图转引不作本人风格；宇宙年龄段不作科学事实；古语与自述混合段只作带归属的事实参考。"
    path = READING / sid / "paragraphs.jsonl"
    rows = read_jsonl(path)
    metadata = read_json(READING / sid / "metadata.json")
    assert len(rows) == 24 and metadata["raw_sha256"] == INVENTORY[sid]["files"][0]["sha256"]
    for old in rows:
        row = {**old, "source_path": metadata["raw_path"], "locator": {"type": "existing_image_paragraph", "paragraph_id": old["id"], "paragraph_number": old["ordinal"], "raw_path": metadata["raw_path"], "derived_paragraphs_path": relative(path)},
               "content_type": "signed_article_self_narration", "speaker": "许飞（截图署名自述）", "author_status": item["author_status"], "quote_verified": True, "uncertainty": old["review_status"] == "uncertain", "uncertainty_note": None, "text_sha256": sha(old["text"].encode("utf-8"))}
        PARAGRAPHS[sid].append(row)
        number = old["ordinal"]
        if 2 <= number <= 21:
            usage = ["style"] if number == 12 else ["fact"] if number == 11 else ["style", "fact"]
            chunk(sid, [row], usage, quote_as_person_allowed=number != 11, note="2016年截图中的署名自述，日期范围不向今天外推；来源未逐项独立核实")


def prepare_supplement() -> None:
    sid = "COL-101"
    item = source(sid, "original_interview_and_self_narration", "街声原发布明确标出后半为许飞自述；前半为记者莹莹")
    item["selection_note"] = "保留记者介绍与后半自述的归属；仅将完整的本人自述语义段纳入风格/事实实验。"
    item["excluded_note"] = "歌词12–16及第三方转引34、依附该转引的35留在阅读稿，不作本人原创风格；编辑页尾与推荐不收。"
    path, rows = html_paragraphs(sid)
    assert rows[11]["text"].startswith("以下是许飞的自述") and rows[41]["text"].startswith("本文图片")
    selected = {}
    for number, raw in enumerate(rows):
        if not raw["text"] or number < 1 or number > 40:
            continue
        kind = "reporter_intro" if number <= 11 else "lyrics_excerpt" if 12 <= number <= 16 else "third_party_quote" if number == 34 else "self_narration"
        selected[number] = add_html(sid, path, raw, kind, "莹莹（记者）" if number <= 11 else "第三方歌词/转引" if kind in {"lyrics_excerpt", "third_party_quote"} else "许飞（页面明确自述）")
    groups = [[17, 18, 19], [20], [21, 22], [24, 25], [26, 27], [28, 29], [30, 31], [32, 33], [36, 37, 38], [39, 40]]
    for numbers in groups:
        chunk(sid, [selected[number] for number in numbers], ["style", "fact"], note="2020年原发布采访中的本人自述，未将记者、歌词或第三方转引归为本人原创")


def link(page: Path, target: Path) -> str:
    return quote(Path(os.path.relpath(target, page.parent)).as_posix(), safe="/._-")


def write_outputs() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for sid in SELECTED:
        if sid == "SRC-0004":
            continue
        directory = READING / sid
        directory.mkdir(parents=True, exist_ok=True)
        write_json(directory / "source.json", SOURCES[sid])
        write_jsonl(directory / "paragraphs.jsonl", PARAGRAPHS[sid])
        sections = [f"# {SOURCES[sid]['title']}", f"来源类型：{SOURCES[sid]['source_type']}。作者／说话者归属：{SOURCES[sid]['author_status']}。", "这是第一轮核对稿，未代表正式事实库放行。"]
        for row in PARAGRAPHS[sid]:
            label = f"## {row['id']} · {row['content_type']}"
            sections += [label, row["text"]]
            if row["uncertainty"]:
                sections += ["待核对：" + str(row["uncertainty_note"])]
        (directory / "document.md").write_text("\n\n".join(sections) + "\n", encoding="utf-8")
    write_jsonl(OUT / "chunks.jsonl", CHUNKS)
    write_jsonl(OUT / "excluded_blocks.jsonl", REJECTED)
    write_jsonl(ROOT / f"data/03_RAG可用资料/风格参考/{RUN}.jsonl", [row for row in CHUNKS if "style" in row["usage"]])
    write_jsonl(ROOT / f"data/03_RAG可用资料/事实背景/{RUN}.jsonl", [row for row in CHUNKS if "fact" in row["usage"]])
    counts = [{"source_id": sid, "paragraphs": len(PARAGRAPHS[sid]), "chunks": sum(row["source_id"] == sid for row in CHUNKS), "characters": sum(len(row["text"]) for row in CHUNKS if row["source_id"] == sid)} for sid in SELECTED]
    manifest = {"run_id": RUN, "generated_at_utc": datetime.now(timezone.utc).isoformat(), "stage": "text_preparation_complete_embedding_by_separate_script", "script": "scripts/pipeline_round1.py", "scope": "internal_round1_experiment_not_formal_release", "mandatory_sources": SELECTED[:5], "supplementary_sources": SELECTED[5:], "selected_sources": [SOURCES[sid] for sid in SELECTED], "not_selected": {"COL-001": "访客页，未收原帖", "COL-002": "只有节目页，无字幕", "COL-004": "抓取失败", "COL-102": "同类采访留作后续，首轮已有代表", "COL-103": "同类创作访谈留作后续，首轮用作品直接采访", "COL-104": "同类采访留作后续"}, "source_counts": counts, "total_chunks": len(CHUNKS), "style_chunks": sum("style" in row["usage"] for row in CHUNKS), "fact_chunks": sum("fact" in row["usage"] for row in CHUNKS), "excluded_blocks": REJECTED, "max_chunk_characters": max(len(row["text"]) for row in CHUNKS), "input_checksums": list(INPUTS.values()), "all_input_hashes_unchanged": True, "formal_registry_modified": False, "eval_files_read": False, "embedding_performed": False}
    for record in INPUTS.values():
        if sha((ROOT / record["path"]).read_bytes()) != record["sha256"]:
            raise ValueError("Input changed during preparation: " + record["path"])
    write_json(OUT / "manifest.json", manifest)
    lines = ["# 第一轮数据初步处理报告", "", "范围：内部实验快照。原件、原有正式来源审核状态与正式空片段文件均未改动。本脚本未读取评测题、不联网、不调用模型。", "", "已纳入用户指定的全部10图、《后会友期》相关报道/评论及《父亲写的散文诗》作品资料和创作采访；另用原有长文和街声自述作补充。", "", "| 来源 | 核对稿段数 | 实验片段 | 片段字符数 |", "| --- | ---: | ---: | ---: |"]
    lines += [f"| {row['source_id']} | {row['paragraphs']} | {row['chunks']} | {row['characters']} |" for row in counts]
    lines += ["", f"去重前按用途写入的风格片段{manifest['style_chunks']}条、事实片段{manifest['fact_chunks']}条；主片段按ID去重后{len(CHUNKS)}条。同一片段可有两种用途，不算两条独立证据。", "", "十图使用AI视觉转写并回看图片核对，未声称是OCR软件自动识别。全部18个文字块保留阅读稿；3个遮挡/裁切块不入索引；王尔德转引及来源未知引号句另排除。作者仍待核实，图文清楚部分仅作用户指定内部风格候选。", "", "网页用本地lxml提取正文、只归一化空白。保留每段XPath和图片块定位，原句不改，不填看不清的字。作品统计来自原JSON并保留采集时间；未收歌词全文。", "", "按完整段落、问答和连续语义组合切片；过长组合仅沿完整句自然分组，没有固定字符硬截。最大片段" + str(manifest["max_chunk_characters"]) + "字符。", "", "所有参与输入文件处理前后SHA-256一致。正式库仍不放行；本轮向量与检索由独立索引脚本继续。", "", "[直接审阅](审阅.html) · [全部实验片段](chunks.jsonl) · [处理清单](manifest.json)"]
    (OUT / "处理报告.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    page = OUT / "审阅.html"
    esc = html_std.escape
    cards = []
    for sid in SELECTED:
        src = SOURCES[sid]
        paragraphs_html = []
        for row in PARAGRAPHS[sid]:
            target = ROOT / row["source_path"]
            state = "待核对，未入索引" if row["uncertainty"] else "核对稿；是否选入见片段文件"
            paragraphs_html.append(f'<section id="{esc(row["id"])}"><h4>{esc(row["id"])} · {esc(row["content_type"])}</h4><p class="meta">{esc(state)} · <a href="{link(page,target)}">回看原件</a></p><p class="text">{esc(row["text"])}</p>' + (f'<p class="warn">{esc(str(row["uncertainty_note"]))}</p>' if row["uncertainty"] else "") + '</section>')
        cards.append(f'<article><h2>{esc(sid)} · {esc(src["title"])}</h2><p class="meta">{esc(src["author_status"])}</p><p>{esc(src["selection_note"])}</p><p class="warn">{esc(src["excluded_note"])}</p><details><summary>展开核对稿（{len(PARAGRAPHS[sid])}段）</summary>{"".join(paragraphs_html)}</details></article>')
    page.write_text('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>第一轮资料审阅</title><style>body{font:16px/1.8 "Microsoft YaHei",sans-serif;max-width:1000px;margin:36px auto;padding:0 24px;background:#f7f8f4;color:#26372f}article{background:white;border:1px solid #d7dfd8;border-radius:12px;padding:24px;margin:22px 0}section{border-top:1px solid #ddd;margin-top:20px;padding-top:10px}.meta{color:#65766d;font-size:14px}.warn{color:#856025}.text{white-space:pre-wrap}a{color:#315c43}summary{cursor:pointer}</style><h1>第一轮资料审阅</h1><p>仅为用户授权的内部实验。十张图片全部进入核对稿；未知作者、媒体转述、歌词、引文和事实分别标明。正式库未放行。</p><p><a href="处理报告.md">处理报告</a> · <a href="chunks.jsonl">实验片段</a> · <a href="manifest.json">版本与输入校验</a></p>' + "".join(cards) + '</html>', encoding="utf-8")
    print(json.dumps({"run_id": RUN, "sources": len(SELECTED), "chunks": len(CHUNKS), "style_chunks": manifest["style_chunks"], "fact_chunks": manifest["fact_chunks"], "excluded_blocks": len(REJECTED), "max_chunk_characters": manifest["max_chunk_characters"], "input_files_verified": len(INPUTS), "report": relative(OUT / "处理报告.md")}, ensure_ascii=False))


if __name__ == "__main__":
    inventory = read_json(ROOT / "data/04_管理记录/原始材料目录.json")
    INVENTORY = {row["id"]: row for row in inventory["materials"]}
    # Snapshot formal registrations too, proving this preparation does not release them.
    for value in ["data/04_管理记录/sources.jsonl", "data/03_RAG可用资料/风格参考/style_segments.jsonl", "data/03_RAG可用资料/事实背景/segments.jsonl"]:
        read_input(ROOT / value)
    prepare_images()
    prepare_programme()
    prepare_popularity()
    prepare_song_interview()
    prepare_song_metadata()
    prepare_existing_essay()
    prepare_supplement()
    assert len({row["id"] for row in CHUNKS}) == len(CHUNKS)
    assert all(not row["uncertainty"] and row["experiment_index_allowed"] and not row["formal_index_allowed"] for row in CHUNKS)
    write_outputs()
