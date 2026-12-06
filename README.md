# f1-strategy-engine

Strictly causal hybrid physics and probabilistic ML Formula 1 race strategy engine, dual-target Rust PyO3 + WebAssembly simulator, Litestar + Granian replay backend, and TanStack Start + Solid 2.0 + StyleX + Three.js WebGPU Pit-Wall Replay Inspector evaluated across 86 Grand Prix (2023 to 2026, including the 2026 regulation shift).

## Package layout

The `f1strat` library keeps a strictly acyclic, one-level domain package layout so the live event engine (`RaceEvent -> StrategyEngine -> RaceSnapshot`) stays I/O-agnostic and reusable across offline benchmarks, static Cloudflare Workers bundles, and live streaming backends.

- `src/f1strat/engine.py` and `src/f1strat/metrics.py` hold the top-level `StrategyEngine` orchestrator and shared proper scoring rules and clustered bootstrap intervals.
- `src/f1strat/core/` holds 100% I/O-agnostic contracts: `types.py` (domain records), `events.py` (`RaceEvent` union), `penalties.py` (causal time, stop/go, and drive-through penalty tracker), and `snapshot.py` (versioned Pydantic `RaceSnapshot` and pit-corrected virtual positions).
- `src/f1strat/ingest/` holds external OpenF1 boundaries: `manifest.py` (split manifest and local cache discovery), `schemas.py` (Pydantic v2 JSON validators that drop future `lap_end`), `fetch.py` (polite idempotent `httpx` snapshot fetcher), `loader.py` (`load_race` and `build_event_stream`), and `practice.py` (causal FP2/FP1 weekend prior bridge).
- `src/f1strat/models/` holds strictly causal physics and ML models: `pace_bayes.py` (`B0`, `B1`, team-clustered `M1-v2`), `pace_hybrid.py` (residual GBDT and delayed-feedback Online ACI), `pit_policy.py` (OOF-calibrated multi-agent pit-trigger hazard and dry next-compound policy), `overtake.py` (overtaking probability and blocked-lap traffic delay), and `sc_hazard.py` (dynamic SC/VSC hazard benchmark and regularized baseline).
- `src/f1strat/sim/` holds counterfactual strategy tools: `grid.py` (causal grid snapshot builder and Pydantic rollout contracts including `JointStrategyOption`), `sim20.py` (vectorized coupled 20-car Monte Carlo simulator with CRN pit-window regret curves, `sweep_joint_strategy_grid`, and sensitivity decomposition), `rust_accel.py` (optional PyO3 wrapper around `f1strat_sim_core`), `undercut.py` (causal undercut extraction and full-archive `UB0`/`UM1`/`UM2` settlement), and `replay.py` (causal pivot-lap pit-window sweep).
- `crates/f1strat-sim-core/` is a single dual-target Rust crate compiling both to native Python via `PyO3` + `maturin` (`--features python`) and to WebAssembly via `wasm-bindgen` (`--features wasm`, ChaCha8 CRN with zero OS entropy) for off-thread Web Worker simulation in the browser.
- `src/f1strat/eval/` holds the unified offline benchmark CLI (`python -m f1strat.eval`) and derived static replay bundle exporter (`export.py`, attaching `sim_grid` for live browser WASM simulation).
- `src/f1strat/server/` holds the **Litestar + Granian** HTTP & WebSocket streaming replay server (`/api/health`, `/api/races`, `/api/replay/{session_key}/lap/{lap}`, `/ws/replay/{session_key}`).
- `web/` holds the **TanStack Start (`2.0-rc`) + Solid 2.0 + StyleX + Three.js `WebGPURenderer` (TSL)** frontend targeting Cloudflare Workers (`wrangler.jsonc`), complete with Broadcast vs Race Engineer views, Pit-Wall Strategy Briefs, 3-step guided race walkthroughs, live Rust/WASM 20-car Monte Carlo sandbox (`sim.worker.ts`), joint 1-stop vs 2-stop table, hard epistemic wall separating scored vs simulated outputs, native `popover="auto"` glossary tooltips, and the 5-chapter **Learn: How it works** guide.
- `docs/` holds [portfolio-case-study.md](docs/portfolio-case-study.md) and [mattpjohnston-dropin.md](docs/mattpjohnston-dropin.md).

## Measured 86-race out-of-sample benchmark & Rust speedup

Models fit strictly on 40 cached 2023 to 2024 training races and evaluate out of sample on 24 unseen 2025 races and 22 unseen 2026 regulation-shift races:

- **Coupled ML Python (`1,000` rollouts x 46 laps on Sakhir):** `1,280.2 ms` median (`1,157.2 ms` baseline prior export).
- **Analytic Python NumPy vs Rust PyO3 (`1,000` rollouts x 46 laps):** Rust `61.76 ms` vs NumPy `111.03 ms` (`1.8x` speedup; ~20x faster than ML-coupled Python).
- **Browser Rust/WASM (`f1strat_sim_core_bg.wasm`, `117.90 KB` gzipped):** Computes full CRN pit-window sweep + 5-way sensitivity decomposition + joint 1-stop vs 2-stop rankings inside a Web Worker on demand (`~825 ms` measured for the multi-sweep 400-rollout grid inside headless Chromium).

| Component | Task | Unseen 2025 (24 races) | Reg-shift 2026 (22 races) | Verdict |
| --- | --- | --- | --- | --- |
| `ML-1` Pace + Online ACI | H=+5 lap pace and 80% coverage vs `M1-v2` | CRPS `0.417` (`-0.064`), Cov80 `0.869` | CRPS `0.599` (`-0.104`), Cov80 `0.828` | Passed |
| `ML-2A` Pit Trigger (`PM2`) | Next-lap rival pit hazard (OOF Platt) | LL `0.1136`, PR-AUC `0.134`, Ratio `1.10x` | LL `0.1316`, PR-AUC `0.114`, Ratio `1.02x` | Passed |
| `ML-2B` Next Compound (`CM1`) | Conditional dry compound (OOF Temp) | LL `0.7366` (`-0.272`), Top-1 `69.2%` | LL `0.8235` (`-0.159`), Top-1 `64.4%` | Passed |
| `ML-3` Overtake + Delay | Per-lap pass prob and blocked traffic delay | ROC `0.925`, Delay MAE `0.445s` (`-0.022s`) | ROC `0.877`, Delay MAE `0.623s` (`-0.020s`) | Passed |
| `ML-4` SC/VSC Hazard | Next-5-lap SC/VSC deployment (`GBDT` vs `SCB1`) | `SCB1` LL `0.2605` (`GBDT` `0.2783` rejected) | `SCB1` LL `0.1989` (`GBDT` Brier `+0.0067`) | Negative / rejected |
| `Sim20` Undercut (`UM2`) | Coupled 20-car undercut win probability | Wet Brier `-0.080` vs `UB0`; Comb Brier `0.1819` | Best overall Brier `0.1538`, Acc `79.1%` | Conditional |

## Reproduce locally

Raw OpenF1 snapshots (`data/`), generated reports (`outputs/`), and derived web bundles (`web/bundles/`, `web/public/bundles/`) are git-ignored and generated locally on demand.

```bash
# 1. Python lint, format, strict type checks, and unit tests
uv run ruff check . && uv run ruff format --check . && uv run ty check && uv run pytest -v

# 2. Rust crate unit tests, PyO3 native extension, and WASM browser build
cargo test --manifest-path crates/f1strat-sim-core/Cargo.toml
uv run maturin develop --release --manifest-path crates/f1strat-sim-core/Cargo.toml --features python
cargo build --manifest-path crates/f1strat-sim-core/Cargo.toml --target wasm32-unknown-unknown --release --features wasm
wasm-bindgen --target web --out-dir web/src/wasm crates/f1strat-sim-core/target/wasm32-unknown-unknown/release/f1strat_sim_core.wasm

# 3. Export derived case-study bundles (with causal sim_grid) into web/public/bundles
PYTHONPATH=src uv run python -m f1strat.eval export --all-cached --bundle-dir web/public/bundles --n-rollouts 600

# 4. Web checks (TanStack Start + Solid 2.0 + StyleX + Three.js WebGPU) & Playwright e2e
cd web && pnpm typecheck && pnpm lint && pnpm format:check && pnpm test && pnpm build
cd .. && node tests/verify_web.mjs

# 5. Optional: run local Litestar + Granian live replay server
PYTHONPATH=src uv run python -m f1strat.server --host 127.0.0.1 --port 8765
```
