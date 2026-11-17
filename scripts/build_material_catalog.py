"""Build the offline material catalogue from explicit processed metadata files.

Only data/02_整理工作区/阅读稿/*/metadata.json is discovered. Original files and metadata
are never rewritten. No dependencies, network access, or JavaScript are needed.
"""

from __future__ import annotations

import argparse
import html
import json
import os
from pathlib import Path
from urllib.parse import quote, urlsplit


CSS = """
:root{color-scheme:light;--paper:#f8f7f0;--card:#fffef9;--ink:#273b33;
--muted:#69766d;--green:#335c49;--line:#dce2d7;--soft:#edf2e9;--amber:#785b2f}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--paper);
color:var(--ink);font-family:"Microsoft YaHei","PingFang SC",sans-serif;line-height:1.8}
a{color:var(--green);text-underline-offset:4px}a:hover{color:#173b29}a:focus-visible,
summary:focus-visible{outline:3px solid #87ac8d;outline-offset:5px}
.wrap{max-width:1040px;padding:46px 32px 70px;margin:auto}.reading{max-width:900px}
.eyebrow{font-size:12px;letter-spacing:.15em;color:var(--muted);margin:0 0 12px}
h1,h2,h3{font-family:"Noto Serif SC","Songti SC",SimSun,serif;line-height:1.4;font-weight:600}
h1{font-size:36px;margin:0 0 14px}h2{font-size:24px;margin:0 0 12px}h3{font-size:19px;margin:0 0 8px}
p{margin:0 0 14px}.muted,.meta{color:var(--muted);font-size:14px}.intro{max-width:720px;
color:var(--muted)}.topline{display:flex;gap:18px;align-items:center;justify-content:space-between;
flex-wrap:wrap;margin-bottom:30px}.topline a{text-decoration:none;font-size:14px}
.chips,.links{display:flex;gap:8px;flex-wrap:wrap}.chips{margin:14px 0 20px}.chip{font-size:12px;
padding:3px 10px;border:1px solid var(--line);border-radius:20px;background:var(--card)}
.chip.pending{color:var(--amber);background:#f7f0e1;border-color:#e6d9be}
.cards{display:grid;gap:20px;margin:30px 0}.card{background:var(--card);border:1px solid var(--line);
border-radius:16px;padding:28px}.card .summary{font-size:15px;margin:16px 0 20px}
.links a{display:inline-block;border:1px solid var(--line);border-radius:8px;padding:7px 13px;
text-decoration:none;font-size:14px}.links a.primary{background:var(--green);color:white;
border-color:var(--green)}.links a:hover{box-shadow:0 0 0 2px var(--soft)}
details{border:1px solid var(--line);border-radius:12px;background:var(--card);margin:22px 0;
padding:17px 20px}summary{cursor:pointer;color:var(--green);font-size:15px}
details[open]>summary{margin-bottom:18px}.folder-grid{display:grid;grid-template-columns:100px 1fr;
gap:10px 20px;margin:0;font-size:14px}.folder-grid dt{font-weight:600}.folder-grid dd{margin:0;
color:var(--muted)}.note{background:var(--soft);border-radius:12px;padding:22px 26px;margin:28px 0}
.note .label{font-size:12px;color:var(--green);letter-spacing:.08em;margin-bottom:8px}
.note p:last-child{margin-bottom:0}.article{margin-top:36px;border-top:1px solid var(--line);
padding-top:28px}.article p{font-family:"Noto Serif SC","Songti SC",SimSun,serif;font-size:18px;
line-height:2.05;text-align:justify;overflow-wrap:anywhere;margin:0}.paragraph{position:relative;
margin:0 0 26px;padding-left:45px;scroll-margin-top:24px}.paragraph:target{background:#edf2e5;
border-radius:6px;box-shadow:0 0 0 10px #edf2e5}.paragraph .anchor{position:absolute;top:7px;left:0;
font-family:Arial,sans-serif;font-size:11px;color:#87958b;text-decoration:none}
.uncertain{font-family:"Microsoft YaHei",sans-serif;font-size:12px;color:var(--amber)}
.original{display:block;max-width:100%;height:auto;margin:18px auto 0;border:1px solid var(--line)}
.record{font-size:13px;overflow-wrap:anywhere}.record dt{color:var(--muted);margin-top:12px}
.record dd{margin:2px 0 0}.record code{font-size:12px}footer{font-size:12px;color:var(--muted);
border-top:1px solid var(--line);padding-top:20px;margin-top:38px}.empty{padding:30px 0;color:var(--muted)}
@media(max-width:640px){.wrap{padding:28px 20px 44px}h1{font-size:29px}.card{padding:21px}
.folder-grid{grid-template-columns:80px 1fr;gap:10px}.paragraph{padding-left:28px}
.paragraph .anchor{font-size:10px}.article p{font-size:17px;line-height:2}.note{padding:18px 20px}
.links a{padding:7px 10px}.topline{margin-bottom:24px}}
"""


def esc(value: object) -> str:
    return html.escape(str(value), quote=True)


def project_path(root: Path, value: object, *, must_exist: bool = True) -> Path:
    """Accept only project-relative paths, including on Windows."""
    if not isinstance(value, str) or not value.strip():
        raise ValueError("资料路径必须是非空字符串")
    supplied = Path(value)
    if supplied.is_absolute() or supplied.drive:
        raise ValueError(f"资料路径必须相对于项目目录：{value}")
    resolved = (root / supplied).resolve()
    if not resolved.is_relative_to(root):
        raise ValueError(f"资料路径越过项目目录：{value}")
    if must_exist and not resolved.is_file():
        raise FileNotFoundError(f"资料文件不存在：{value}")
    return resolved


def relative_href(target: Path, page: Path) -> str:
    relative = Path(os.path.relpath(target, page.parent)).as_posix()
    return esc(quote(relative, safe="/._-"))


def web_href(value: object) -> str | None:
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise ValueError("source_url 必须是 URL 字符串或 null")
    parts = urlsplit(value)
    if parts.scheme not in {"http", "https"} or not parts.netloc:
        raise ValueError("source_url 只允许完整的 HTTP(S) 地址")
    return esc(value)


def html_page(title: str, body: str) -> str:
    return (
        '<!doctype html>\n<html lang="zh-CN">\n<head>\n'
        '<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        '<meta name="referrer" content="no-referrer">\n'
        f"<title>{esc(title)}</title>\n<style>{CSS}</style>\n</head>\n"
        f"<body>\n{body}\n</body>\n</html>\n"
    )


def read_material(root: Path, metadata_file: Path) -> dict:
    metadata = json.loads(metadata_file.read_text(encoding="utf-8-sig"))
    required = [
        "source_id", "title", "author_display", "publisher_display",
        "published_at_display", "received_at", "raw_path", "raw_sha256",
        "transcript_path", "paragraphs_path", "review_path", "summary", "themes",
        "source_status_label", "transcript_status_label", "index_allowed",
    ]
    missing = [field for field in required if field not in metadata]
    if missing:
        raise ValueError(f"{metadata_file} 缺少字段：{', '.join(missing)}")
    if metadata["source_id"] != metadata_file.parent.name:
        raise ValueError(f"source_id 必须与资料目录一致：{metadata_file}")
    if not isinstance(metadata["index_allowed"], bool):
        raise ValueError("index_allowed 必须是 JSON 布尔值")
    if not isinstance(metadata["themes"], list):
        raise ValueError("themes 必须是列表")
    paths = {
        key: project_path(root, metadata[key])
        for key in ["raw_path", "transcript_path", "paragraphs_path", "review_path"]
    }
    paragraphs = []
    paragraph_ids = set()
    for line_number, line in enumerate(paths["paragraphs_path"].read_text(encoding="utf-8-sig").splitlines(), 1):
        if not line.strip():
            continue
        paragraph = json.loads(line)
        if not isinstance(paragraph.get("id"), str) or not isinstance(paragraph.get("text"), str):
            raise ValueError(f"段落必须含字符串 id 和 text：第 {line_number} 行")
        if paragraph["id"] in paragraph_ids:
            raise ValueError(f"重复段落 ID：{paragraph['id']}")
        if paragraph.get("review_status") not in {"checked_against_image", "uncertain"}:
            raise ValueError(f"未知段落核对状态：{paragraph['id']}")
        paragraph_ids.add(paragraph["id"])
        paragraphs.append(paragraph)
    return {
        "metadata": metadata,
        "metadata_file": metadata_file,
        "paths": paths,
        "paragraphs": paragraphs,
        "source_href": web_href(metadata.get("source_url")),
        "reading_page": metadata_file.parent / "阅读.html",
    }


def status_chips(metadata: dict) -> str:
    retrieval = "已允许参与检索" if metadata["index_allowed"] else "尚未放入回答检索"
    return (
        '<div class="chips">'
        f'<span class="chip">{esc(metadata["source_status_label"])}</span>'
        f'<span class="chip">{esc(metadata["transcript_status_label"])}</span>'
        f'<span class="chip pending">{retrieval}</span></div>'
    )


def resource_links(material: dict, page: Path, *, include_reading: bool = False) -> str:
    targets = []
    if include_reading:
        targets.append((material["reading_page"], "打开阅读", "primary"))
    targets.extend([
        (material["paths"]["raw_path"], "原始截图", ""),
        (material["paths"]["transcript_path"], "文字稿", ""),
        (material["paths"]["review_path"], "核对记录", ""),
    ])
    return '<div class="links">' + "".join(
        f'<a class="{class_name}" href="{relative_href(target, page)}">{label}</a>'
        for target, label, class_name in targets
    ) + '</div>'


def render_reading(material: dict, catalogue: Path) -> str:
    metadata = material["metadata"]
    page = material["reading_page"]
    themes = "".join(f'<span class="chip">{esc(theme)}</span>' for theme in metadata["themes"])
    paragraphs = []
    for number, paragraph in enumerate(material["paragraphs"], 1):
        uncertainty = '<span class="uncertain">此段仍有文字待核对</span>' if paragraph["review_status"] == "uncertain" else ""
        paragraphs.append(
            f'<section class="paragraph" id="{esc(paragraph["id"])}">'
            f'<a class="anchor" href="#{esc(quote(paragraph["id"], safe="-_"))}" aria-label="第 {number} 段">{number:02d}</a>'
            f'<p>{esc(paragraph["text"])}</p>{uncertainty}</section>'
        )
    source = (
        f'<a href="{material["source_href"]}" target="_blank" rel="noopener noreferrer">查看登记的网页来源</a>'
        if material["source_href"] else "尚未登记可确认的原文网址"
    )
    record_items = [
        ("资料编号", metadata["source_id"]),
        ("接收日期", metadata["received_at"]),
        ("原件校验值（SHA-256）", metadata["raw_sha256"]),
    ]
    record = "".join(f'<dt>{esc(label)}</dt><dd><code>{esc(value)}</code></dd>' for label, value in record_items)
    return html_page(metadata["title"], f"""
<main class="wrap reading">
  <nav class="topline"><a href="{relative_href(catalogue, page)}">← 返回资料目录</a><span class="meta">{esc(metadata['source_id'])}</span></nav>
  <header>
    <p class="eyebrow">人物资料 · 阅读与核对</p>
    <h1>{esc(metadata['title'])}</h1>
    <p class="meta">署名：{esc(metadata['author_display'])}　·　来源显示：{esc(metadata['publisher_display'])}<br>材料所示时间：{esc(metadata['published_at_display'])}</p>
    {status_chips(metadata)}
  </header>
  <aside class="note"><p class="label">整理摘要 · 以下为编辑概括，非原文</p><p>{esc(metadata['summary'])}</p><div class="chips">{themes}</div></aside>
  {resource_links(material, page)}
  <details><summary>查看原始截图</summary><p class="muted">原件单独保存，转写和清洗不会覆盖它。</p><a href="{relative_href(material['paths']['raw_path'], page)}">单独打开原图</a><img class="original" src="{relative_href(material['paths']['raw_path'], page)}" alt="{esc(metadata['title'])}的用户提供原始截图" loading="lazy"></details>
  <details><summary>来源与核对信息</summary><p class="muted">{source}。归属与转写的核对进度分别记录，保留未确定事项。</p><dl class="record">{record}</dl><p><a href="{relative_href(material['metadata_file'], page)}">查看完整资料登记</a></p></details>
  <article class="article" aria-label="文章文字稿">
    <p class="eyebrow">文章文字稿 · 左侧编号可定位段落</p>
    {''.join(paragraphs) if paragraphs else '<p class="empty">文字稿正在整理。</p>'}
  </article>
  <footer>原文与整理摘要分开保存。段落编号便于回查；待核对事项见上方核对记录。<p><a href="{relative_href(catalogue, page)}">返回资料目录</a></p></footer>
</main>""")


def render_catalogue(materials: list[dict], catalogue: Path) -> str:
    cards = []
    for material in materials:
        metadata = material["metadata"]
        cards.append(f"""
<article class="card">
  <p class="eyebrow">{esc(metadata['source_id'])} · 接收于 {esc(metadata['received_at'])}</p>
  <h2><a href="{relative_href(material['reading_page'], catalogue)}">{esc(metadata['title'])}</a></h2>
  <p class="meta">署名：{esc(metadata['author_display'])}　·　{esc(metadata['publisher_display'])}　·　{esc(metadata['published_at_display'])}</p>
  {status_chips(metadata)}
  <p class="summary"><span class="muted">整理摘要：</span>{esc(metadata['summary'])}</p>
  {resource_links(material, catalogue, include_reading=True)}
</article>""")
    guide_href = relative_href(catalogue.parent.parent / "README.md", catalogue)
    return html_page("已整理材料目录", f"""
<main class="wrap">
  <header><p class="eyebrow">我的一个许飞朋友 · 已整理阅读稿</p><h1>已整理材料目录</h1><p class="intro">这里只列已完成转写和登记的阅读稿，不包含全部新采原件。点击“打开阅读”看全文；“核对记录”说明检查进度。完整文件夹结构和原始材料入口见 <a href="{guide_href}">data 资料说明</a>。</p><p class="meta">已整理 {len(materials)} 份材料；是否可参与 RAG 以每份材料的审核状态为准。</p></header>
  <section class="cards" aria-label="材料列表">{''.join(cards) if cards else '<p class="empty">尚无已登记的阅读材料。</p>'}</section>
  <details><summary>这些文件夹分别放什么？</summary>
    <dl class="folder-grid">
      <dt>01 原始材料</dt><dd>你投放的文件、许飞署名文章、采访与节目、音乐作品、新闻背景及待补正文的线索；原件不被清洗结果覆盖。</dd>
      <dt>02 整理工作区</dt><dd>转写与核对、阅读稿和本目录；处理中的材料不会自动进入 RAG。</dd>
      <dt>03 RAG可用资料</dt><dd>按风格参考、事实背景分别保存审核后可用的片段；文件夹位置本身不代表已经核验或放行。</dd>
      <dt>04 管理记录</dt><dd>共用来源台账、采集与迁移记录、模板，以及注明作者的编辑理解；编辑理解不当作人物原话。</dd>
    </dl>
  </details>
  <footer>这是已整理阅读稿的离线目录。新收到的截图可直接放进原始材料中的“00_你提供的材料_直接放这里”；全部目录说明见 <a href="{guide_href}">data 资料说明</a>。</footer>
</main>""")


def build(root: Path) -> tuple[Path, list[Path]]:
    root = root.resolve()
    workspace = root / "data" / "02_整理工作区"
    catalogue = workspace / "资料目录.html"
    processed = workspace / "阅读稿"
    metadata_files = sorted(processed.glob("*/metadata.json"))
    # Validate every input before writing any output.
    materials = [read_material(root, path) for path in metadata_files]
    reading_pages = [(item["reading_page"], render_reading(item, catalogue)) for item in materials]
    index_html = render_catalogue(materials, catalogue)
    catalogue.parent.mkdir(parents=True, exist_ok=True)
    for page, content in reading_pages:
        page.write_text(content, encoding="utf-8")
    catalogue.write_text(index_html, encoding="utf-8")
    return catalogue, [page for page, _ in reading_pages]


def main() -> None:
    parser = argparse.ArgumentParser(description="生成离线资料目录与逐篇阅读页")
    parser.add_argument("--project-root", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    catalogue, reading_pages = build(args.project_root)
    print(f"已生成目录：{catalogue}")
    for page in reading_pages:
        print(f"已生成阅读页：{page}")


if __name__ == "__main__":
    main()
