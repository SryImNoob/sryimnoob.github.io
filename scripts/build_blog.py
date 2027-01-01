#!/usr/bin/env python3
"""
Zero-dependency static bilingual (ZH / EN) blog generator for sryimnoob.com.

Reads Markdown sources from:
    content/posts/<slug>/zh.md
    content/posts/<slug>/en.md

Generates static GitHub Pages files under blog/:
    blog/index.html
    blog/posts.json
    blog/feed.zh.xml
    blog/feed.en.xml
    blog/posts/<slug>/index.html          (SiteI18n language router)
    blog/posts/<slug>/zh/index.html       (Full Chinese HTML article)
    blog/posts/<slug>/en/index.html       (Full English HTML article)

Usage:
    python3 scripts/build_blog.py
"""

from __future__ import annotations

import datetime as dt
import html
import json
import math
import re
import shutil
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SITE_ORIGIN = "https://sryimnoob.com"
SITE_AUTHOR = "Caicaizi"
BRAND_ZH = "菜菜子之歌"
BRAND_EN = "Song of Caicaizi"
FAVICON_DATA = (
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' "
    "viewBox='0 0 32 32'%3E%3Ccircle cx='16' cy='16' r='14' fill='%23b45309'/%3E"
    "%3Ccircle cx='16' cy='16' r='6' fill='%23fef3c7'/%3E%3C/svg%3E"
)

ROOT = Path(__file__).resolve().parent.parent
CONTENT_DIR = ROOT / "content" / "posts"
BLOG_DIR = ROOT / "blog"


@dataclass
class TocEntry:
    level: int
    id: str
    title: str


@dataclass
class PostLocale:
    slug: str
    lang: str
    title: str
    subtitle: str
    date: str
    updated: str
    summary: str
    tags: List[str]
    series: str
    reading_minutes: int
    body_html: str
    toc: List[TocEntry] = field(default_factory=list)


def parse_frontmatter(raw: str, path: Path) -> Tuple[Dict[str, object], str]:
    text = raw.replace("\r\n", "\n")
    if not text.startswith("---\n"):
        raise ValueError(f"{path}: missing YAML frontmatter starting with '---'")
    end = text.find("\n---\n", 4)
    if end == -1:
        raise ValueError(f"{path}: unterminated YAML frontmatter")
    header = text[4:end]
    body = text[end + 5 :].lstrip("\n")

    meta: Dict[str, object] = {}
    for line in header.splitlines():
        s = line.strip()
        if not s or s.startswith("#"):
            continue
        if ":" not in s:
            raise ValueError(f"{path}: malformed frontmatter line: {line!r}")
        k, v = s.split(":", 1)
        key = k.strip()
        val = v.strip()
        if val.startswith("[") and val.endswith("]"):
            inner = val[1:-1].strip()
            if not inner:
                meta[key] = []
            else:
                items = [
                    item.strip().strip('"').strip("'")
                    for item in inner.split(",")
                    if item.strip()
                ]
                meta[key] = items
        else:
            if (val.startswith('"') and val.endswith('"')) or (
                val.startswith("'") and val.endswith("'")
            ):
                val = val[1:-1]
            meta[key] = val
    return meta, body


def estimate_reading_minutes(markdown_text: str) -> int:
    # Strip raw SVG / figure markup and fenced code labels before counting
    cleaned = re.sub(r"<figure[\s\S]*?</figure>", " ", markdown_text)
    cleaned = re.sub(r"<svg[\s\S]*?</svg>", " ", cleaned)
    cjk_chars = len(re.findall(r"[\u4e00-\u9fff]", cleaned))
    latin_words = len(re.findall(r"[A-Za-z0-9_]+", cleaned))
    minutes = cjk_chars / 340.0 + latin_words / 220.0
    return max(1, int(math.ceil(minutes)))


def render_inline(text: str) -> str:
    # Protect inline code spans first so markdown markers inside code stay literal
    code_tokens: List[str] = []

    def stash_code(m: re.Match[str]) -> str:
        code_tokens.append(f"<code>{html.escape(m.group(1))}</code>")
        return f"\x00CODE{len(code_tokens) - 1}\x00"

    s = re.sub(r"`([^`]+)`", stash_code, text)
    s = html.escape(s)

    # Links: [label](url)
    def repl_link(m: re.Match[str]) -> str:
        label = m.group(1)
        url = html.unescape(m.group(2)).strip()
        safe_url = html.escape(url, quote=True)
        attrs = ' target="_blank" rel="noopener noreferrer"' if url.startswith(("http://", "https://")) else ""
        return f'<a href="{safe_url}"{attrs}>{label}</a>'

    s = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", repl_link, s)
    # Bold + Italic
    s = re.sub(r"\*\*\*([^*]+)\*\*\*", r"<strong><em>\1</em></strong>", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
    s = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", s)
    s = re.sub(r"~~([^~]+)~~", r"<del>\1</del>", s)

    for idx, token in enumerate(code_tokens):
        s = s.replace(f"\x00CODE{idx}\x00", token)
    return s


def strip_md_for_toc(text: str) -> str:
    s = re.sub(r"`([^`]+)`", r"\1", text)
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
    s = re.sub(r"[*_~]+", "", s)
    return s.strip()


def make_heading_id(raw_title: str, used: Dict[str, int], fallback_index: int) -> str:
    plain = strip_md_for_toc(raw_title).lower()
    slug = re.sub(r"[^a-z0-9\u4e00-\u9fff]+", "-", plain).strip("-")
    if not slug:
        slug = f"section-{fallback_index}"
    count = used.get(slug, 0)
    used[slug] = count + 1
    return slug if count == 0 else f"{slug}-{count + 1}"


def split_table_row(line: str) -> List[str]:
    stripped = line.strip()
    if stripped.startswith("|"):
        stripped = stripped[1:]
    if stripped.endswith("|"):
        stripped = stripped[:-1]
    cells: List[str] = []
    buf: List[str] = []
    escaped = False
    for ch in stripped:
        if escaped:
            buf.append(ch)
            escaped = False
        elif ch == "\\":
            escaped = True
        elif ch == "|":
            cells.append("".join(buf).strip())
            buf = []
        else:
            buf.append(ch)
    cells.append("".join(buf).strip())
    return cells


def is_table_sep(line: str) -> bool:
    s = line.strip()
    if "|" not in s:
        return False
    cells = split_table_row(s)
    return bool(cells) and all(re.fullmatch(r":?-{3,}:?", c.strip()) for c in cells)


CALLOUT_LABELS = {
    "zh": {
        "NOTE": ("💡", "说明", "callout-note"),
        "TIP": ("✦", "提示", "callout-tip"),
        "IMPORTANT": ("🎯", "核心要点", "callout-important"),
        "WARNING": ("⚠️", "边界与注意", "callout-warning"),
    },
    "en": {
        "NOTE": ("💡", "Note", "callout-note"),
        "TIP": ("✦", "Tip", "callout-tip"),
        "IMPORTANT": ("🎯", "Key Point", "callout-important"),
        "WARNING": ("⚠️", "Boundary & Caveat", "callout-warning"),
    },
}


def render_markdown(md_text: str, lang: str) -> Tuple[str, List[TocEntry]]:
    lines = md_text.splitlines()
    n = len(lines)
    i = 0
    out: List[str] = []
    toc: List[TocEntry] = []
    used_ids: Dict[str, int] = {}
    heading_counter = 0

    def is_block_start(idx: int) -> bool:
        if idx >= n:
            return True
        s = lines[idx].strip()
        if not s:
            return True
        if s.startswith(("```", "#", ">", "---", "<figure")):
            return True
        if re.match(r"^[-*+]\s+", s) or re.match(r"^\d+\.\s+", s):
            return True
        if "|" in s and idx + 1 < n and is_table_sep(lines[idx + 1]):
            return True
        return False

    while i < n:
        line = lines[i]
        stripped = line.strip()

        if not stripped:
            i += 1
            continue

        # Raw <figure ...>...</figure> diagram pass-through
        if stripped.startswith("<figure"):
            buf = [line]
            i += 1
            while i < n and "</figure>" not in buf[-1]:
                buf.append(lines[i])
                i += 1
            out.append("\n".join(buf))
            continue

        # Fenced code block
        if stripped.startswith("```"):
            lang_hint = stripped[3:].strip()
            code_lines: List[str] = []
            i += 1
            while i < n and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            if i < n:
                i += 1
            cls = f' class="language-{html.escape(lang_hint)}"' if lang_hint else ""
            out.append(f"<pre><code{cls}>{html.escape(chr(10).join(code_lines))}</code></pre>")
            continue

        # Horizontal rule
        if re.fullmatch(r"-{3,}|\*{3,}", stripped):
            out.append("<hr />")
            i += 1
            continue

        # Headings
        hm = re.match(r"^(#{2,4})\s+(.*)$", stripped)
        if hm:
            level = len(hm.group(1))
            raw_title = hm.group(2).strip()
            heading_counter += 1
            hid = make_heading_id(raw_title, used_ids, heading_counter)
            if level in (2, 3):
                toc.append(TocEntry(level=level, id=hid, title=strip_md_for_toc(raw_title)))
            out.append(
                f'<h{level} id="{html.escape(hid, quote=True)}">'
                f'{render_inline(raw_title)}'
                f'<a class="heading-anchor" href="#{html.escape(hid, quote=True)}" aria-label="Anchor">#</a>'
                f"</h{level}>"
            )
            i += 1
            continue

        # GFM Table
        if "|" in stripped and i + 1 < n and is_table_sep(lines[i + 1]):
            headers = split_table_row(lines[i])
            i += 2
            rows: List[List[str]] = []
            while i < n and lines[i].strip() and "|" in lines[i]:
                rows.append(split_table_row(lines[i]))
                i += 1
            th_html = "".join(f"<th>{render_inline(c)}</th>" for c in headers)
            body_rows = []
            for row in rows:
                padded = row + [""] * max(0, len(headers) - len(row))
                tds = "".join(f"<td>{render_inline(c)}</td>" for c in padded[: len(headers)])
                body_rows.append(f"<tr>{tds}</tr>")
            out.append(
                '<div class="table-wrap"><table>'
                f"<thead><tr>{th_html}</tr></thead>"
                f'<tbody>{"".join(body_rows)}</tbody>'
                "</table></div>"
            )
            continue

        # Blockquote / Callout
        if stripped.startswith(">"):
            q_lines: List[str] = []
            while i < n and lines[i].strip().startswith(">"):
                q_lines.append(re.sub(r"^>\s?", "", lines[i].strip()))
                i += 1
            first = q_lines[0] if q_lines else ""
            cm = re.match(r"^\[!(NOTE|TIP|IMPORTANT|WARNING)\]\s*(.*)$", first)
            if cm:
                kind = cm.group(1)
                custom_title = cm.group(2).strip()
                icon, default_title, css_cls = CALLOUT_LABELS[lang][kind]
                title_text = custom_title or default_title
                inner_body, _ = render_markdown("\n".join(q_lines[1:]), lang)
                out.append(
                    f'<aside class="callout {css_cls}">'
                    f'<div class="callout-title"><span>{icon}</span><span>{render_inline(title_text)}</span></div>'
                    f'{inner_body}</aside>'
                )
            else:
                inner_html = "<p>" + render_inline(" ".join(ql for ql in q_lines if ql)) + "</p>"
                out.append(f"<blockquote>{inner_html}</blockquote>")
            continue

        # Lists (ordered or unordered, supporting 1 level of nested sub-items)
        lm = re.match(r"^(\s*)([-*+]|\d+\.)\s+(.*)$", line)
        if lm:
            is_ordered = lm.group(2).endswith(".")
            tag = "ol" if is_ordered else "ul"
            base_indent = len(lm.group(1))
            items_html: List[str] = []
            while i < n:
                cur_line = lines[i]
                m_item = re.match(r"^(\s*)([-*+]|\d+\.)\s+(.*)$", cur_line)
                if not m_item:
                    break
                indent = len(m_item.group(1))
                item_ordered = m_item.group(2).endswith(".")
                if indent == base_indent and item_ordered == is_ordered:
                    content = m_item.group(3).strip()
                    i += 1
                    sub_items: List[str] = []
                    sub_ordered = False
                    while i < n:
                        m_sub = re.match(r"^(\s+)([-*+]|\d+\.)\s+(.*)$", lines[i])
                        if m_sub and len(m_sub.group(1)) > base_indent:
                            if not sub_items:
                                sub_ordered = m_sub.group(2).endswith(".")
                            sub_items.append(f"<li>{render_inline(m_sub.group(3).strip())}</li>")
                            i += 1
                        elif lines[i].startswith(" " * (base_indent + 2)) and lines[i].strip():
                            content += " " + lines[i].strip()
                            i += 1
                        else:
                            break
                    sub_html = ""
                    if sub_items:
                        stag = "ol" if sub_ordered else "ul"
                        sub_html = f"<{stag}>{''.join(sub_items)}</{stag}>"
                    task_m = re.match(r"^\[([ xX])\]\s+(.*)$", content)
                    if task_m and not is_ordered:
                        checked = task_m.group(1).lower() == "x"
                        box = "☑" if checked else "☐"
                        items_html.append(
                            f'<li class="task-item"><span class="task-box" aria-hidden="true">{box}</span>'
                            f'<div>{render_inline(task_m.group(2))}{sub_html}</div></li>'
                        )
                    else:
                        items_html.append(f"<li>{render_inline(content)}{sub_html}</li>")
                else:
                    break
            out.append(f"<{tag}>{''.join(items_html)}</{tag}>")
            continue

        # Paragraph
        p_lines = [stripped]
        i += 1
        while i < n and not is_block_start(i):
            p_lines.append(lines[i].strip())
            i += 1
        out.append(f"<p>{render_inline(' '.join(p_lines))}</p>")

    return "\n\n".join(out), toc


def render_topbar(root_rel: str, active: str, lang_mode: str, alt_url: Optional[str] = None) -> str:
    """
    active: 'home' | 'blog' | 'gearcraft'
    lang_mode: 'dynamic' (blog index) | 'zh' | 'en' (article pages)
    """
    nav_labels = {
        "home": ("首页", "Home"),
        "blog": ("博客", "Blog"),
        "gearcraft": ("GearCraft", "GearCraft"),
    }
    is_en = lang_mode == "en"
    brand_txt = BRAND_EN if is_en else BRAND_ZH
    home_txt = nav_labels["home"][1] if is_en else nav_labels["home"][0]
    blog_txt = nav_labels["blog"][1] if is_en else nav_labels["blog"][0]
    gear_txt = "GearCraft"

    en_active = " active" if lang_mode == "en" else ""
    zh_active = " active" if lang_mode == "zh" else ""
    alt_attr = f' data-alt-url="{html.escape(alt_url, quote=True)}"' if alt_url else ""

    return f"""  <nav class="topbar">
    <div class="topbar-inner">
      <div class="brand-group">
        <a href="{root_rel}" class="brand">
          <span class="brand-mark">♪</span>
          <span data-i18n="brandName">{brand_txt}</span>
        </a>
        <div class="nav-links">
          <a href="{root_rel}" class="nav-link{' active' if active == 'home' else ''}" data-i18n="navHome">{home_txt}</a>
          <a href="{root_rel}blog/" class="nav-link{' active' if active == 'blog' else ''}" data-i18n="navBlog">{blog_txt}</a>
          <a href="{root_rel}gearcraft/" class="nav-link{' active' if active == 'gearcraft' else ''}">{gear_txt}</a>
        </div>
      </div>
      <div class="top-controls">
        <button id="btnTheme" class="ctrl-btn" title="Toggle Theme / 切换主题" aria-label="Toggle Theme">
          <span id="themeIcon">☀</span>
        </button>
        <button id="btnLang" class="ctrl-btn"{alt_attr} title="Switch Language / 切换中英文" aria-label="Switch Language">
          <span id="langOptEn" class="lang-pill{en_active}">EN</span>
          <span class="lang-sep">/</span>
          <span id="langOptZh" class="lang-pill{zh_active}">中</span>
        </button>
      </div>
    </div>
  </nav>"""


def render_article_page(post: PostLocale, sibling: PostLocale) -> str:
    is_zh = post.lang == "zh"
    html_lang = "zh-CN" if is_zh else "en"
    other_lang = "en" if is_zh else "zh"
    alt_rel = f"../{other_lang}/"
    canonical = f"{SITE_ORIGIN}/blog/posts/{post.slug}/{post.lang}/"
    alt_canonical = f"{SITE_ORIGIN}/blog/posts/{post.slug}/{other_lang}/"
    x_default = f"{SITE_ORIGIN}/blog/posts/{post.slug}/"

    back_label = "← 返回博客列表" if is_zh else "← Back to Blog"
    switch_label = "Read in English →" if is_zh else "阅读中文版 →"
    toc_heading = "目录" if is_zh else "On this page"
    read_label = f"约 {post.reading_minutes} 分钟阅读" if is_zh else f"{post.reading_minutes} min read"
    updated_label = (
        f"更新于 {post.updated}" if is_zh else f"Updated {post.updated}"
    ) if post.updated and post.updated != post.date else ""
    footer_left = "© 2026 菜菜子 · 托管于 GitHub Pages" if is_zh else "© 2026 Caicaizi · Hosted on GitHub Pages"
    footer_right = "右上角切换语言可直达本文英文版" if is_zh else "Flip the top-right toggle anytime to hop over to the Chinese version ✨"
    brand_title = BRAND_ZH if is_zh else BRAND_EN

    tags_html = "".join(f'<span class="tag-chip">{html.escape(t)}</span>' for t in post.tags)
    toc_items = "".join(
        f'<li class="toc-item-h{e.level}"><a href="#{html.escape(e.id, quote=True)}">{html.escape(e.title)}</a></li>'
        for e in post.toc
    )
    toc_sidebar = (
        f'<aside class="toc-sidebar" aria-label="{toc_heading}">'
        f'<div class="toc-title">{toc_heading}</div>'
        f'<ul class="toc-list">{toc_items}</ul></aside>'
        if toc_items
        else ""
    )
    toc_mobile = (
        f'<details class="toc-mobile"><summary>{toc_heading}</summary>'
        f'<ul class="toc-list">{toc_items}</ul></details>'
        if toc_items
        else ""
    )

    date_bits = [f'<time datetime="{html.escape(post.date)}">{html.escape(post.date)}</time>', read_label]
    if updated_label:
        date_bits.append(updated_label)
    if post.series:
        date_bits.append(html.escape(post.series))
    kicker_html = " <span>·</span> ".join(date_bits)

    return f"""<!DOCTYPE html>
<html lang="{html_lang}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(post.title)} — {brand_title}</title>
  <link rel="icon" href="{FAVICON_DATA}" />
  <meta name="description" content="{html.escape(post.summary, quote=True)}" />
  <link rel="canonical" href="{canonical}" />
  <link rel="alternate" hreflang="{html_lang}" href="{canonical}" />
  <link rel="alternate" hreflang="{'en' if is_zh else 'zh-CN'}" href="{alt_canonical}" />
  <link rel="alternate" hreflang="x-default" href="{x_default}" />
  <script src="../../../../site-theme.js"></script>
  <script src="../../../../site-i18n.js"></script>
  <link rel="stylesheet" href="../../../../assets/analytics.css" />
  <script defer src="../../../../site-analytics.js" data-lang="{post.lang}"></script>
  <link rel="stylesheet" href="../../../../assets/site.css" />
</head>
<body>
{render_topbar("../../../../", "blog", post.lang, alt_rel)}

  <main class="container-wide">
    <a class="article-back" href="../../../">{back_label}</a>
    <div class="article-layout">
      <article>
        <header class="article-header">
          <div class="article-kicker">{kicker_html}</div>
          <h1>{html.escape(post.title)}</h1>
          {f'<p class="article-subtitle">{html.escape(post.subtitle)}</p>' if post.subtitle else ''}
          <div class="article-meta-bar">
            <div class="post-tags">{tags_html}</div>
            <a class="lang-switch-banner" id="articleAltLink" href="{alt_rel}">{switch_label}</a>
          </div>
        </header>

        {toc_mobile}

        <div class="prose">
{post.body_html}
        </div>
      </article>
      {toc_sidebar}
    </div>

    <footer>
      <span>{footer_left}</span>
      <span>{footer_right}</span>
    </footer>
  </main>

  <script>
    (() => {{
      'use strict';
      const PAGE_LANG = '{post.lang}';
      const OTHER_LANG = '{other_lang}';
      const ALT_URL = '{alt_rel}';
      const store = window.SiteI18n;
      const theme = window.SiteTheme;

      // Respect explicit ?lang= override on article URLs
      try {{
        const urlLang = new URLSearchParams(window.location.search).get('lang');
        if (urlLang && urlLang.toLowerCase().startsWith(OTHER_LANG)) {{
          if (store) store.setLang(OTHER_LANG);
          window.location.replace(ALT_URL + window.location.hash);
          return;
        }}
      }} catch (_) {{}}

      function goAlt() {{
        if (store) store.setLang(OTHER_LANG);
        window.location.href = ALT_URL + window.location.hash;
      }}

      document.getElementById('btnLang').addEventListener('click', goAlt);
      document.getElementById('articleAltLink').addEventListener('click', () => {{
        if (store) store.setLang(OTHER_LANG);
      }});

      function syncThemeIcon() {{
        const isDark = theme ? theme.getTheme() === 'dark' : document.documentElement.classList.contains('dark');
        document.getElementById('themeIcon').textContent = isDark ? '☀' : '🌙';
      }}
      document.getElementById('btnTheme').addEventListener('click', () => {{
        if (theme) theme.toggleTheme();
        syncThemeIcon();
      }});
      if (theme) theme.onChange(syncThemeIcon);
      syncThemeIcon();
    }})();
  </script>
</body>
</html>
"""


def render_router_page(zh: PostLocale, en: PostLocale) -> str:
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{html.escape(en.title)} / {html.escape(zh.title)}</title>
  <link rel="icon" href="{FAVICON_DATA}" />
  <link rel="alternate" hreflang="zh-CN" href="{SITE_ORIGIN}/blog/posts/{zh.slug}/zh/" />
  <link rel="alternate" hreflang="en" href="{SITE_ORIGIN}/blog/posts/{en.slug}/en/" />
  <script src="../../../site-theme.js"></script>
  <script src="../../../site-i18n.js"></script>
  <script>
    (() => {{
      const lang = window.SiteI18n ? window.SiteI18n.getLang() : 'en';
      const target = lang === 'zh' ? './zh/' : './en/';
      window.location.replace(target + window.location.hash);
    }})();
  </script>
  <link rel="stylesheet" href="../../../assets/site.css" />
</head>
<body>
  <main class="container">
    <header class="hero">
      <h1>Choose Language / 选择语言</h1>
      <p>Redirecting based on your language preference…</p>
    </header>
    <div class="projects-grid">
      <a class="project-card" href="./zh/">
        <div class="project-header">
          <span class="project-name">{html.escape(zh.title)}</span>
          <span class="project-tag">中文</span>
        </div>
        <p class="project-desc">{html.escape(zh.summary)}</p>
        <span class="project-cta">阅读中文版 →</span>
      </a>
      <a class="project-card" href="./en/">
        <div class="project-header">
          <span class="project-name">{html.escape(en.title)}</span>
          <span class="project-tag">EN</span>
        </div>
        <p class="project-desc">{html.escape(en.summary)}</p>
        <span class="project-cta">Read in English →</span>
      </a>
    </div>
  </main>
</body>
</html>
"""


def render_blog_index(pairs: List[Tuple[PostLocale, PostLocale]]) -> str:
    # Build static fallback cards (Chinese default, live-swapped by JS for EN/ZH)
    manifest = []
    for zh, en in pairs:
        manifest.append(
            {
                "slug": zh.slug,
                "date": zh.date,
                "updated": zh.updated,
                "tags": en.tags,
                "zh": {
                    "title": zh.title,
                    "subtitle": zh.subtitle,
                    "summary": zh.summary,
                    "tags": zh.tags,
                    "series": zh.series,
                    "readingMinutes": zh.reading_minutes,
                    "url": f"./posts/{zh.slug}/zh/",
                },
                "en": {
                    "title": en.title,
                    "subtitle": en.subtitle,
                    "summary": en.summary,
                    "tags": en.tags,
                    "series": en.series,
                    "readingMinutes": en.reading_minutes,
                    "url": f"./posts/{en.slug}/en/",
                },
            }
        )

    all_tags: List[str] = []
    for item in manifest:
        for t in item["tags"]:
            if t not in all_tags:
                all_tags.append(t)

    static_cards = []
    for zh, en in pairs:
        tags_html = "".join(f'<span class="tag-chip">{html.escape(t)}</span>' for t in zh.tags)
        static_cards.append(
            f"""      <article class="post-card" data-slug="{html.escape(zh.slug)}">
        <div class="post-card-meta">
          <time datetime="{html.escape(zh.date)}">{html.escape(zh.date)}</time>
          <span>·</span>
          <span>约 {zh.reading_minutes} 分钟阅读</span>
        </div>
        <a class="post-card-title" href="./posts/{html.escape(zh.slug)}/zh/">{html.escape(zh.title)}</a>
        <p class="post-card-summary">{html.escape(zh.summary)}</p>
        <div class="post-card-footer">
          <div class="post-tags">{tags_html}</div>
          <div class="post-lang-links">
            <a class="post-lang-link primary" href="./posts/{html.escape(zh.slug)}/zh/">中文</a>
            <a class="post-lang-link" href="./posts/{html.escape(en.slug)}/en/">EN</a>
          </div>
        </div>
      </article>"""
        )

    manifest_json = json.dumps(manifest, ensure_ascii=False, indent=2)
    tags_json = json.dumps(all_tags, ensure_ascii=False)

    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>博客 — 菜菜子之歌</title>
  <link rel="icon" href="{FAVICON_DATA}" />
  <meta name="description" content="菜菜子之歌 · 博客 — 一条大河波浪宽，风吹稻花香两岸。" />
  <link rel="alternate" type="application/rss+xml" title="菜菜子之歌 · 博客（中文）" href="./feed.zh.xml" />
  <link rel="alternate" type="application/rss+xml" title="Song of Caicaizi · Blog (English)" href="./feed.en.xml" />
  <script src="../site-theme.js"></script>
  <script src="../site-i18n.js"></script>
  <link rel="stylesheet" href="../assets/analytics.css" />
  <script defer src="../site-analytics.js"></script>
  <link rel="stylesheet" href="../assets/site.css" />
</head>
<body>
{render_topbar("../", "blog", "dynamic")}

  <main class="container">
    <header class="hero">
      <h1 data-i18n="blogTitle">架构笔记与技术博客</h1>
      <p data-i18n="blogSubtitle">一条大河波浪宽，风吹稻花香两岸</p>
    </header>

    <div class="filter-bar">
      <div class="tag-filters" id="tagFilters"></div>
      <div class="feed-links">
        <a href="./feed.zh.xml">RSS 中文</a>
        <a href="./feed.en.xml">RSS EN</a>
      </div>
    </div>

    <section class="post-list" id="postList">
{chr(10).join(static_cards)}
    </section>

    <footer>
      <span data-i18n="footerCopy">© 2026 菜菜子 · 托管于 GitHub Pages</span>
      <span data-i18n="footerLangNote">右上角语言设置将在全站自动同步</span>
    </footer>
  </main>

  <script>
    (() => {{
      'use strict';

      const POSTS = {manifest_json};
      const ALL_TAGS = {tags_json};

      const UI = {{
        zh: {{
          pageTitle: '博客 — 菜菜子之歌',
          brandName: '菜菜子之歌',
          navHome: '首页',
          navBlog: '博客',
          blogTitle: '架构笔记与技术博客',
          blogSubtitle: '一条大河波浪宽，风吹稻花香两岸',
          allTag: '全部',
          readMin: (m) => `约 ${{m}} 分钟阅读`,
          footerCopy: '© 2026 菜菜子 · 托管于 GitHub Pages',
          footerLangNote: '右上角语言设置将在全站自动同步'
        }},
        en: {{
          pageTitle: 'Blog — Song of Caicaizi',
          brandName: 'Song of Caicaizi',
          navHome: 'Home',
          navBlog: 'Blog',
          blogTitle: 'Notebook & Deep-Dive Essays',
          blogSubtitle: 'A wide river rolling with bright waves, a warm breeze drifting across golden fields — welcome to my little garden of wild ideas ✨',
          allTag: 'All',
          readMin: (m) => `${{m}} min read`,
          footerCopy: '© 2026 Caicaizi · Hosted on GitHub Pages',
          footerLangNote: 'Flip the language toggle anytime — the whole site follows along ✨'
        }}
      }};

      let activeTag = 'ALL';
      let currentLang = window.SiteI18n ? window.SiteI18n.getLang() : 'en';

      function esc(s) {{
        return String(s).replace(/[&<>"']/g, c => ({{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}}[c]));
      }}

      function renderFilters() {{
        const dict = UI[currentLang];
        const wrap = document.getElementById('tagFilters');
        const btns = [`<button class="filter-btn${{activeTag === 'ALL' ? ' active' : ''}}" data-tag="ALL">${{esc(dict.allTag)}}</button>`];
        ALL_TAGS.forEach(tag => {{
          btns.push(`<button class="filter-btn${{activeTag === tag ? ' active' : ''}}" data-tag="${{esc(tag)}}">${{esc(tag)}}</button>`);
        }});
        wrap.innerHTML = btns.join('');
        wrap.querySelectorAll('.filter-btn').forEach(btn => {{
          btn.addEventListener('click', () => {{
            activeTag = btn.dataset.tag;
            renderFilters();
            renderPosts();
          }});
        }});
      }}

      function renderPosts() {{
        const dict = UI[currentLang];
        const list = document.getElementById('postList');
        const filtered = activeTag === 'ALL' ? POSTS : POSTS.filter(p => p.tags.includes(activeTag));
        list.innerHTML = filtered.map(p => {{
          const loc = p[currentLang];
          const tagsHtml = loc.tags.map(t => `<span class="tag-chip">${{esc(t)}}</span>`).join('');
          return `
            <article class="post-card">
              <div class="post-card-meta">
                <time datetime="${{esc(p.date)}}">${{esc(p.date)}}</time>
                <span>·</span>
                <span>${{esc(dict.readMin(loc.readingMinutes))}}</span>
                ${{loc.series ? `<span>·</span><span>${{esc(loc.series)}}</span>` : ''}}
              </div>
              <a class="post-card-title" href="${{esc(loc.url)}}">${{esc(loc.title)}}</a>
              <p class="post-card-summary">${{esc(loc.summary)}}</p>
              <div class="post-card-footer">
                <div class="post-tags">${{tagsHtml}}</div>
                <div class="post-lang-links">
                  <a class="post-lang-link${{currentLang === 'zh' ? ' primary' : ''}}" href="${{esc(p.zh.url)}}">中文</a>
                  <a class="post-lang-link${{currentLang === 'en' ? ' primary' : ''}}" href="${{esc(p.en.url)}}">EN</a>
                </div>
              </div>
            </article>`;
        }}).join('');
      }}

      function applyLang(lang) {{
        currentLang = lang === 'zh' ? 'zh' : 'en';
        const dict = UI[currentLang];
        document.documentElement.lang = currentLang === 'zh' ? 'zh-CN' : 'en';
        document.title = dict.pageTitle;
        document.querySelectorAll('[data-i18n]').forEach(el => {{
          const k = el.dataset.i18n;
          if (dict[k]) el.textContent = dict[k];
        }});
        document.getElementById('langOptEn').classList.toggle('active', currentLang === 'en');
        document.getElementById('langOptZh').classList.toggle('active', currentLang === 'zh');
        renderFilters();
        renderPosts();
      }}

      const store = window.SiteI18n;
      applyLang(store ? store.getLang() : 'en');
      if (store) store.onChange(applyLang);
      document.getElementById('btnLang').addEventListener('click', () => store && store.toggleLang());

      const theme = window.SiteTheme;
      function syncThemeIcon() {{
        const isDark = theme ? theme.getTheme() === 'dark' : document.documentElement.classList.contains('dark');
        document.getElementById('themeIcon').textContent = isDark ? '☀' : '🌙';
      }}
      document.getElementById('btnTheme').addEventListener('click', () => {{
        if (theme) theme.toggleTheme();
        syncThemeIcon();
      }});
      if (theme) theme.onChange(syncThemeIcon);
      syncThemeIcon();
    }})();
  </script>
</body>
</html>
"""


def render_rss(pairs: List[Tuple[PostLocale, PostLocale]], lang: str) -> str:
    is_zh = lang == "zh"
    title = "菜菜子之歌 · 博客（中文）" if is_zh else "Song of Caicaizi · Blog (English)"
    desc = (
        "一条大河波浪宽，风吹稻花香两岸。"
        if is_zh
        else "A wide river rolling with bright waves, a warm breeze drifting across golden fields — Caicaizi's bilingual notebook."
    )
    items_xml = []
    for zh, en in pairs:
        p = zh if is_zh else en
        link = f"{SITE_ORIGIN}/blog/posts/{p.slug}/{lang}/"
        pub = dt.datetime.strptime(p.date, "%Y-%m-%d").strftime("%a, %d %b %Y 00:00:00 GMT")
        items_xml.append(
            f"""    <item>
      <title>{html.escape(p.title)}</title>
      <link>{link}</link>
      <guid isPermaLink="true">{link}</guid>
      <pubDate>{pub}</pubDate>
      <description>{html.escape(p.summary)}</description>
    </item>"""
        )
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>{html.escape(title)}</title>
    <link>{SITE_ORIGIN}/blog/</link>
    <atom:link href="{SITE_ORIGIN}/blog/feed.{lang}.xml" rel="self" type="application/rss+xml" />
    <description>{html.escape(desc)}</description>
    <language>{'zh-CN' if is_zh else 'en'}</language>
{chr(10).join(items_xml)}
  </channel>
</rss>
"""


def load_locale(slug: str, lang: str, path: Path) -> PostLocale:
    meta, body_md = parse_frontmatter(path.read_text(encoding="utf-8"), path)
    for req in ("title", "date", "summary"):
        if not meta.get(req):
            raise ValueError(f"{path}: missing required frontmatter key '{req}'")
    body_html, toc = render_markdown(body_md, lang)
    tags = meta.get("tags", [])
    if not isinstance(tags, list):
        raise ValueError(f"{path}: 'tags' must be a list")
    reading_raw = meta.get("reading_minutes")
    reading_minutes = int(reading_raw) if reading_raw else estimate_reading_minutes(body_md)
    return PostLocale(
        slug=slug,
        lang=lang,
        title=str(meta["title"]),
        subtitle=str(meta.get("subtitle", "")),
        date=str(meta["date"]),
        updated=str(meta.get("updated", meta["date"])),
        summary=str(meta["summary"]),
        tags=[str(t) for t in tags],
        series=str(meta.get("series", "")),
        reading_minutes=reading_minutes,
        body_html=body_html,
        toc=toc,
    )


def build() -> None:
    if not CONTENT_DIR.exists():
        raise SystemExit(f"Missing content directory: {CONTENT_DIR}")

    pairs: List[Tuple[PostLocale, PostLocale]] = []
    for post_dir in sorted(p for p in CONTENT_DIR.iterdir() if p.is_dir()):
        slug = post_dir.name
        zh_path = post_dir / "zh.md"
        en_path = post_dir / "en.md"
        if not zh_path.exists() or not en_path.exists():
            raise SystemExit(f"Post '{slug}' must include both zh.md and en.md")
        zh = load_locale(slug, "zh", zh_path)
        en = load_locale(slug, "en", en_path)
        pairs.append((zh, en))

    # Sort newest first
    pairs.sort(key=lambda pair: (pair[0].date, pair[0].slug), reverse=True)

    # Clean generated posts folder and regenerate
    posts_out = BLOG_DIR / "posts"
    if posts_out.exists():
        shutil.rmtree(posts_out)
    posts_out.mkdir(parents=True, exist_ok=True)

    manifest = []
    for zh, en in pairs:
        slug_dir = posts_out / zh.slug
        (slug_dir / "zh").mkdir(parents=True, exist_ok=True)
        (slug_dir / "en").mkdir(parents=True, exist_ok=True)
        (slug_dir / "index.html").write_text(render_router_page(zh, en), encoding="utf-8")
        (slug_dir / "zh" / "index.html").write_text(render_article_page(zh, en), encoding="utf-8")
        (slug_dir / "en" / "index.html").write_text(render_article_page(en, zh), encoding="utf-8")
        manifest.append(
            {
                "slug": zh.slug,
                "date": zh.date,
                "updated": zh.updated,
                "tags": en.tags,
                "zh": {
                    "title": zh.title,
                    "subtitle": zh.subtitle,
                    "summary": zh.summary,
                    "tags": zh.tags,
                    "series": zh.series,
                    "readingMinutes": zh.reading_minutes,
                    "url": f"./blog/posts/{zh.slug}/zh/",
                },
                "en": {
                    "title": en.title,
                    "subtitle": en.subtitle,
                    "summary": en.summary,
                    "tags": en.tags,
                    "series": en.series,
                    "readingMinutes": en.reading_minutes,
                    "url": f"./blog/posts/{en.slug}/en/",
                },
            }
        )

    (BLOG_DIR / "index.html").write_text(render_blog_index(pairs), encoding="utf-8")
    (BLOG_DIR / "posts.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    (BLOG_DIR / "feed.zh.xml").write_text(render_rss(pairs, "zh"), encoding="utf-8")
    (BLOG_DIR / "feed.en.xml").write_text(render_rss(pairs, "en"), encoding="utf-8")

    print(f"Built {len(pairs)} bilingual post(s) into {BLOG_DIR}")


if __name__ == "__main__":
    build()
