# f1-strategy-lab

Strictly causal hybrid physics and probabilistic machine learning Formula 1 race strategy engine, dual-target Rust PyO3 + WebAssembly simulator, Litestar + Granian replay backend, and TanStack Start + Solid 2.0 + StyleX + Three.js WebGPU studio evaluated across 86 Grand Prix (2023 to 2026, including the 2026 regulation shift).

## Package layout

The `f1strat` library keeps an acyclic one-level domain package layout so the causal event engine stays I/O-agnostic and shared across offline evaluations, Databricks promotion gates, static Cloudflare Workers bundles, and live streaming backends.

- `src/f1strat/engine.py` and `src/f1strat/metrics.py` hold the top-level `StrategyEngine` orchestrator, proper scoring rules, and race-clustered bootstrap intervals.
- `src/f1strat/core/` holds pure domain contracts: `types.py` (domain records), `events.py` (`RaceEvent` union), `penalties.py` (causal time, stop/go, and drive-through penalty tracker), and `snapshot.py` (`RaceSnapshot` and pit-corrected virtual positions).
- `src/f1strat/ingest/` holds OpenF1 boundaries: `manifest.py`, `schemas.py` (Pydantic v2 JSON validators that strip future `lap_end`), `fetch.py`, `loader.py`, and `practice.py`.
- `src/f1strat/models/` holds strictly causal physics and ML models: `pace_bayes.py` (`B0`, `B1`, team-clustered `M1-v2`), `pace_hybrid.py` (residual GBDT and horizon-scaled Online ACI), `pit_policy.py` (`PM2`, `CM1`), `overtake.py` (`OM1`, `DB0` vs `DM1`), `sc_hazard.py` (`SCB1` vs `ML-4`), and `serialize.py` (compact JSON export of exact split thresholds for pure Rust execution).
- `src/f1strat/sim/` holds counterfactual tools: `grid.py`, `sim20.py` (coupled 20-car Monte Carlo simulator enforcing FIA dry 2-compound rules, correlated tyre noise, and CRN variance reduction), `rust_accel.py`, `undercut.py`, and `replay.py`.
- `crates/f1strat-sim-core/` is a single dual-target Rust crate compiling both to native Python via `PyO3` + `maturin` (`--features python`) and to WebAssembly via `wasm-bindgen` (`--features wasm`, ChaCha8 CRN), evaluating exported GBDT/logistic weights directly in `models.rs`.
- `mlops/databricks/` holds medallion silver/gold sanitizers and `src/promotion_gate.py`, reading real 86-race evaluation outputs and automatically promoting passing candidates while rejecting models that fail unseen holdouts.
- `web/` holds the **Apex Wall** UI built with **TanStack Start (`2.0-rc`) + Solid 2.0 + StyleX + Three.js `WebGPURenderer` (TSL)** organized around three routes: `/` (Platform Guide & 14-Unit Curriculum Map), `/labs/signals-and-noise` (Unit 1 interactive telemetry studio on 2025 Bahrain laps with `Plain English` / `Engineer` toggle and native `popover="auto"` glossary), and `/pit-wall` (Grand Prix Pit Wall with 3D circuit stage, Live Rust/WASM Simulator, and 86-Race Evidence Ledger).

## Measured 86-race out-of-sample benchmark

Models fit strictly on 40 cached 2023 to 2024 training races and evaluate out of sample on 24 unseen 2025 races and 22 unseen 2026 regulation-shift races:

| Component | Task | Unseen 2025 (24 races) | Reg-shift 2026 (22 races) | Gate Verdict |
| --- | --- | --- | --- | --- |
| `ML-1` Pace + Online ACI | H=+5 lap pace and 80% coverage vs `M1-v2` | CRPS `0.439` (`-0.036`), Cov80 `0.873` | CRPS `0.723` (`-0.028`), Cov80 `0.810` | `PASSED` |
| `ML-2A` Pit Trigger (`PM2`) | Next-lap rival pit hazard (OOF Platt) | LL `0.1144`, PR-AUC `0.129` (`4.35x` base) | LL `0.1321`, PR-AUC `0.113` (`3.37x` base) | `PASSED` |
| `ML-2B` Next Compound (`CM1`) | Conditional dry compound (OOF Temp) | LL `0.7320` (`-0.215`), Top-1 `69.7%` | LL `0.8170` (`-0.128`), Top-1 `62.5%` | `PASSED` |
| `ML-3A` Overtake Prob (`OM1`) | Per-lap pass probability (OOF Platt) | ROC `0.915`, LL `0.1457` (`-0.017`) | ROC `0.875`, LL `0.2272` (`-0.014`) | `PASSED` |
| `ML-3B` Traffic Delay (`DM1` vs `DB0`) | Blocked-lap time loss (`DB0` retained) | `DB0` MAE `0.543s` vs `DM1` `0.495s` (`-0.049s`) | `DB0` MAE `1.040s` vs `DM1` `1.012s`; 2026 RMSE `+0.118s` worse | `NEGATIVE_REJECTED` |
| `ML-4` SC/VSC Hazard | Next-5-lap SC/VSC deployment (`GBDT` vs `SCB1`) | `SCB1` LL `0.2677` (`GBDT` `0.3029` rejected) | `SCB1` LL `0.2030` (`GBDT` `0.2349` rejected) | `NEGATIVE_REJECTED` |
| `Sim20` Undercut (`UM2`) | Coupled 20-car undercut win probability | Wet Brier `-0.089` vs `UB0`; Comb Brier `0.2581` | Overall Brier `0.2070`, Acc `71.6%` | `CONDITIONAL` |

## Reproduce locally

Raw OpenF1 snapshots (`data/`), generated reports (`outputs/`), and derived web bundles (`web/public/bundles/`) are excluded from git and generated locally on demand.

```bash
# 1. Python lint, format, strict type checks, promotion gate, and pytest suite
uv run ruff check . && uv run ruff format --check . && uv run ty check
PYTHONPATH=. uv run python mlops/databricks/src/promotion_gate.py --outputs-dir outputs
PYTHONPATH=src uv run pytest -v

# 2. Rust crate unit tests, PyO3 native extension, and WASM browser build
cargo test --manifest-path crates/f1strat-sim-core/Cargo.toml
uv run maturin develop --release --manifest-path crates/f1strat-sim-core/Cargo.toml --features python
cargo build --manifest-path crates/f1strat-sim-core/Cargo.toml --target wasm32-unknown-unknown --release --features wasm
wasm-bindgen --target web --out-dir web/src/wasm crates/f1strat-sim-core/target/wasm32-unknown-unknown/release/f1strat_sim_core.wasm

# 3. Export derived case-study bundles, Unit 1 telemetry, and trained Rust models into web/public/bundles
PYTHONPATH=src uv run python -m f1strat.eval export --all-cached --bundle-dir web/public/bundles --n-rollouts 600
PYTHONPATH=src uv run python scripts/export_unit1_telemetry.py

# 4. Web checks (TanStack Start + Solid 2.0 + StyleX + Three.js WebGPU) & Playwright e2e
cd web && pnpm run format:check && pnpm run lint && pnpm run build && pnpm run typecheck && pnpm run test
cd .. && node tests/verify_web.mjs
```
