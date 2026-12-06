# Portfolio Hosting & Cloudflare Workers Integration Guide (`mattpjohnston.com`)

This guide explains how to deploy the `f1-strategy-engine` Pit-Wall Replay Inspector (`web/`) to Cloudflare Workers (Architecture A: edge-native static assets + client-side Rust/WASM simulation) or run it alongside a local **Litestar + Granian** live telemetry stream (Architecture B).

## 1. Two deployment modes

1. **Cloudflare Workers static + SSR bundle (recommended for `mattpjohnston.com`):**
   `web/` compiles with **TanStack Start (`2.0-rc`) + Solid `2.0` + StyleX + Three.js `WebGPURenderer` (TSL) + `@cloudflare/vite-plugin` (`wrangler.jsonc`)**. Derived race bundles in `web/public/bundles/` plus the compiled Rust WASM binary (`f1strat_sim_core_bg-*.wasm`, `118.11 KB` gzipped) ship as Workers static assets so interactive 20-car Monte Carlo sweeps run 100% client-side in a browser Web Worker with zero Python backend compute needed.
2. **Optional live Litestar + Granian backend:**
   Run `PYTHONPATH=src uv run python -m f1strat.server --host 0.0.0.0 --port 8765`. Litestar serves the built UI (`web/dist/client/` when present), exposes `/api/health`, `/api/races`, `/api/replay/{session_key}/lap/{lap}`, and `/ws/replay/{session_key}`, and injects `<meta name="f1strat-live-server" content="true" />` onto `/` so the green `LIVE REPLAY SERVER` badge activates cleanly without 404 console errors on static hosts.

## 2. Export & build steps

```bash
# 1. Build derived race bundles (including causal sim_grid for browser WASM sweeps)
PYTHONPATH=src uv run python -m f1strat.eval export --all-cached --bundle-dir web/public/bundles --n-rollouts 600

# 2. Typecheck, lint, format check, test, and build Cloudflare Workers output
cd web
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm build

# 3. Preview locally or deploy to Cloudflare Workers (requires account auth)
pnpm exec wrangler deploy
```

Verified bundle payload sizes (uncompressed JSON):

- `web/public/bundles/benchmark_manifest.json`: `3.1 KB`
- `web/public/bundles/case_2025_sakhir.json`: `694.3 KB`
- `web/public/bundles/case_2025_silverstone.json`: `572.1 KB`
- `web/public/bundles/case_2026_madring.json`: `762.4 KB`
- `web/public/bundles/case_2026_mexico_city.json`: `933.5 KB`

Total client build output includes StyleX compiled atomic CSS (`2.78 KB` gzipped), lazy-loaded `three/webgpu` + `three/tsl` chunks, Web Worker chunk, and `f1strat_sim_core_bg.wasm` (`118.11 KB` gzipped).

## 3. Browser Security, WebGPU & StyleX CSP Notes

- **Zero runtime style tags or external CDNs required:** All StyleX rules compile cleanly at build time via `@stylexjs/unplugin` into static hashed CSS files, and Three.js `0.187.0` + `three/webgpu` + `three/tsl` bundle directly into `dist/client/assets/`.
- **Workers & WASM CSP:** Allow `worker-src 'self'` and `script-src 'self' 'wasm-unsafe-eval'` if enforcing strict CSP headers so module Web Workers can instantiate `f1strat_sim_core_bg.wasm`.
- **Automatic GPU fallback:** `WebGPURenderer` uses native WebGPU where available and automatically falls back to WebGL 2 or 2D Canvas projection without errors.

## 4. Embedding patterns

- **Route mount or iframe embed:** Deploy as a dedicated Cloudflare Worker routed to `mattpjohnston.com/f1-strategy/` (or embed inside an explicit landscape container `min-height: 760px`). Both `1440px` desktop and `390px` mobile layouts are Playwright-verified at `0px` horizontal overflow.
- **Editorial pairing:** Pair with [portfolio-case-study.md](./portfolio-case-study.md) as the engineering deep-dive.
