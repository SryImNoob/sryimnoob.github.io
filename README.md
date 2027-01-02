# sryimnoob.com

Personal site, bilingual (EN / ZH) engineering blog, and interactive web experiments hosted on GitHub Pages.

## Structure

- `index.html` — Homepage with site-wide language (`site-i18n.js`) and theme (`site-theme.js`) sync.
- `content/posts/<slug>/{zh.md,en.md}` — Markdown sources for bilingual blog posts.
- `scripts/build_blog.py` — Zero-dependency Python 3 static blog generator producing `blog/` (index, localized article pages, language router, `posts.json`, and bilingual RSS feeds).
- `gearcraft/` — GearCraft 2D interactive mechanical sandbox.
- `philosophy/` — PHTI, a Chinese philosophy quiz with 18 pairs of questions and 16 fictional profiles. Run `node --test scripts/philosophy/test.mjs` and see [the trial notes](scripts/philosophy/README.md) for the simulation.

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

## Analytics

The homepage, blog index, localized posts and GearCraft share one GA4 web stream.
`site-analytics.js` loads the Google tag only on `https://sryimnoob.com` after a
visitor opts in. Local previews and language redirects do not send page views.
The choice is stored in `site_analytics` in local storage. Visitors can change it
in **Privacy settings** in the footer or the GearCraft inspector. Turning it off
disables this tag and removes its first-party analytics cookies.

For new standalone pages, include the same deferred script and stylesheet as
`index.html` and provide a footer for the settings button. For posts, run the
generator as usual. To check a deployment, visit a post in a fresh browser,
allow analytics and look for its localized path in GA4 Realtime.
