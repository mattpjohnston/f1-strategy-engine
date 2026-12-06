# Portfolio Hosting & Drop-In Integration Guide (`mattpjohnston.com`)

This guide explains how to host or embed the `f1-strategy-engine` Replay Inspector (`web/`) inside an external static site or portfolio such as `mattpjohnston.com` without pulling heavy Python dependencies or raw OpenF1 archives into the frontend deploy.

## 1. Two deployment options

1. **Zero-backend static bundle hosting (recommended for a portfolio site):**
   Copy `web/` together with the derived JSON files in `web/bundles/` directly into a static subdirectory such as `public/f1-strategy/`. No Python runtime, API keys, or CORS proxy are required. Raw archives (`data/`) remain local and excluded from deployment.
2. **Optional live replay backend:**
   When hosting alongside a Python container or ASGI host, run `PYTHONPATH=src uv run python -m f1strat.server --host 0.0.0.0 --port 8765`. FastAPI serves both the UI and `/api/*` + `/ws/replay/*` routes and injects `<meta name="f1strat-live-server" content="true" />` into `/` so the browser enables the live status pill without logging 404 errors on static hosts.

## 2. Export & copy steps

Generate fresh derived bundles from cached race archives (`n_rollouts=600` per candidate lap and joint 1-stop vs 2-stop plans):

```bash
PYTHONPATH=src uv run python -m f1strat.eval export --all-cached --bundle-dir web/bundles --n-rollouts 600
```

Verified bundle payload sizes (uncompressed JSON; compresses smaller over gzip/brotli CDN):

- `web/bundles/benchmark_manifest.json`: `3.1 KB`
- `web/bundles/case_2025_sakhir.json`: `677.5 KB` (dry + 6 joint multi-stop plans)
- `web/bundles/case_2025_silverstone.json`: `558.8 KB` (wet-to-dry crossover)
- `web/bundles/case_2026_madring.json`: `743.7 KB` (2026 unseen circuit + 6 joint plans)
- `web/bundles/case_2026_mexico_city.json`: `916.3 KB` (late SC battle + 6 joint plans)

Total derived static assets: roughly `2.9 MB` of JSON plus vanilla JS/CSS modules (`web/index.html`, `styles.css`, `app.js`, `stories.js`, `track3d.js`, `track_three.js`). All paths fetched by `web/app.js` are relative (`./bundles/...`), so hosting under any URL prefix such as `/projects/f1-strategy/` works without rewriting paths.

## 3. Content Security Policy (CSP) & Three.js WebGL fallback

- `web/track_three.js` dynamically imports Three.js `0.174.0` from `https://cdn.jsdelivr.net/npm/three@0.174.0/build/three.module.js`.
- If your CSP includes `script-src 'self'`, either allow `https://cdn.jsdelivr.net` (or vendor `three.module.js` locally into `web/vendor/` and point `track_three.js` to `./vendor/three.module.js`), OR leave strict `'self'` in place: `track_three.js` catches any blocked CDN import or missing WebGL context and automatically falls back to the built-in zero-dependency 2D/perspective renderer (`F1TrackStage` in `web/track3d.js`).
- Inline `style=""` and `onclick=""` attributes are avoided across the HTML/JS codebase, so strict CSS/script CSP rules stay clean.

## 4. Embedding patterns

- **Iframe card embed:** Link or embed `/projects/f1-strategy/index.html` inside an explicit landscape container (`min-height: 760px`). Both desktop (`>= 1200px`) and mobile (`390px`) layouts are Playwright-verified for `0px` horizontal overflow.
- **Editorial essay pairing:** Publish [portfolio-case-study.md](./portfolio-case-study.md) as the long-form writeup alongside a "Launch interactive pit-wall replay" CTA button linking into the deployed `/projects/f1-strategy/` path.
