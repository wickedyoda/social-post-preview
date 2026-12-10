# Social Post Preview

A small container that shows you a post the way each platform would render it — before you post it.

Type once on the left; the right side shows the same text as Facebook, Instagram, X, LinkedIn,
Threads, Bluesky, TikTok and Mastodon would lay it out, with each platform's character limit,
its feed cut ("See more"), and the warnings that matter at that length.

![Screenshot of the app](docs/screenshot.png)

## What it does and does not do

It renders. It does not post.

- No platform API is called, so there is nothing to authenticate, no app review, no rate limit.
- No link is fetched — a pasted URL is shown as text, never resolved, so the container has no
  server-side request forgery surface and no egress requirement at run time.
- Nothing is written to disk. Drafts live in the browser tab and disappear when it closes.

That also sets the honesty bar: these are faithful *mock* renders using the published limits and
observed layout, not screenshots from the real apps. When a platform redesigns, the CSS is what
goes stale, and the constants in `app/limits.py` are the only place to correct.

## Run it

```sh
docker compose up -d --build
```

Then open <http://127.0.0.1:8099>. The compose file binds to loopback by default; set
`PREVIEW_BIND=0.0.0.0` or `PREVIEW_PORT` to change that.

Without compose:

```sh
docker build -t social-post-preview .
docker run --rm -p 127.0.0.1:8099:8000 --read-only --tmpfs /tmp \
  --cap-drop ALL --security-opt no-new-privileges:true social-post-preview
```

## Platforms and the rules applied

| Platform | Limit | Feed cut | Image | Note |
| --- | --- | --- | --- | --- |
| Facebook | 63,206 | ~250 | 1.91:1 | Page-style header |
| Instagram | 2,200 | ~125 | 4:5 | 30-hashtag guidance |
| X | 280 | — | 16:9 | each link counts as 23 characters |
| LinkedIn | 3,000 | ~210 | 1.91:1 | 1st-degree header |
| Threads | 500 | — | 4:5 | |
| Bluesky | 300 | — | 16:9 | each link counts as 24 characters |
| TikTok | 2,200 | ~150 | 9:16 | dark surface, caption below |
| Mastodon | 500 | — | 16:9 | federated handle |

Limits are the published ones. Feed cut points are approximations — every app trims at a different
place per surface and per device — and are labelled as such in the UI. X and Bluesky count links as
a fixed length rather than their literal length, which is why their counters can read lower than
the raw character count; the cards say so when the post contains a link.

## How it is put together

- `app/limits.py` — the rules: limits, feed cuts, link weighting, truncation on word boundaries,
  hashtag/mention/link extraction, and the warnings (over limit, hashtag count, shouting caps).
- `app/main.py` — FastAPI: `POST /api/preview` returns the analysis; `/healthz` for the container;
  the static UI is served from the same process.
- `app/static/` — a hand-written UI with no build step and no CDN: one card per platform, live
  counts, per-platform image crops, and a copy button.

The split matters: the browser renders, the server decides. Rules that are easy to get subtly wrong
(truncation boundaries, weighted link counting) are testable Python rather than scattered DOM code.

## Development

```sh
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q
ruff check app tests
uvicorn app.main:app --reload --port 8081
```

Seventeen tests cover the counting rules, truncation, hashtag guidance, the API contract and the
oversized-body rejection.

## Security posture

- Runs as uid `10001`, never root; compose additionally sets `read_only`, `cap_drop: ALL`,
  `no-new-privileges` and a tmpfs for `/tmp`.
- No secrets, no database, no persistent volume, no outbound requests during normal operation.
- Request bodies are capped at 100,000 characters; unknown platform keys are rejected with 422.
- Every value the user types is HTML-escaped before decoration, so a post containing markup renders
  as text.

## Licence

MIT. See `LICENSE`.
