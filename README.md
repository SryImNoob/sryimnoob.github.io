# sryimnoob.com

Personal site, bilingual (EN / ZH) engineering blog, and interactive web experiments hosted on GitHub Pages.

## Structure

- `index.html` — Homepage with site-wide language (`site-i18n.js`) and theme (`site-theme.js`) sync.
- `content/posts/<slug>/{zh.md,en.md}` — Markdown sources for bilingual blog posts.
- `scripts/build_blog.py` — Zero-dependency Python 3 static blog generator producing `blog/` (index, localized article pages, language router, `posts.json`, and bilingual RSS feeds).
- `gearcraft/` — GearCraft 2D interactive mechanical sandbox.

## Adding a New Bilingual Post

1. Create `content/posts/<slug>/zh.md` and `content/posts/<slug>/en.md` with frontmatter (`title`, `subtitle`, `date`, `updated`, `tags`, `series`, `summary`).
2. Run:

```sh
python3 scripts/build_blog.py
```

3. Preview locally:

```sh
python3 -m http.server 8000
```
