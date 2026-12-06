# f1-strategy-engine

Strictly causal hybrid physics and probabilistic ML Formula 1 race strategy engine and counterfactual replay benchmark evaluated on whole unseen Grand Prix seasons (2023 to 2026, including the 2026 regulation shift).

## Package layout

The `f1strat` library keeps a strictly acyclic, one-level domain package layout so the live event engine (`RaceEvent -> StrategyEngine -> RaceSnapshot`) stays I/O-agnostic and reusable across offline benchmarks, static replay bundles, and future live backends.

- `src/f1strat/engine.py` and `src/f1strat/metrics.py` hold the top-level `StrategyEngine` orchestrator and shared proper scoring rules and clustered bootstrap intervals.
- `src/f1strat/core/` holds 100% I/O-agnostic contracts: `types.py` (domain records), `events.py` (`RaceEvent` union), `penalties.py` (causal time, stop/go, and drive-through penalty tracker), and `snapshot.py` (versioned Pydantic `RaceSnapshot` and pit-corrected virtual positions).
- `src/f1strat/ingest/` holds external OpenF1 boundaries: `manifest.py` (split manifest and local cache discovery), `schemas.py` (Pydantic v2 JSON validators that drop future `lap_end`), `fetch.py` (polite idempotent `httpx` snapshot fetcher), `loader.py` (`load_race` and `build_event_stream`), and `practice.py` (causal FP2/FP1 weekend prior bridge).
- `src/f1strat/models/` holds strictly causal physics and ML models: `pace_bayes.py` (`B0`, `B1`, team-clustered `M1-v2`), `pace_hybrid.py` (residual GBDT and delayed-feedback Online ACI), `pit_policy.py` (OOF-calibrated multi-agent pit-trigger hazard and dry next-compound policy), `overtake.py` (overtaking probability and blocked-lap traffic delay), and `sc_hazard.py` (dynamic SC/VSC hazard benchmark and regularized baseline).
- `src/f1strat/sim/` holds counterfactual strategy tools: `sim20.py` (vectorized coupled 20-car Monte Carlo simulator with CRN pit-window regret curves and sensitivity decomposition), `undercut.py` (causal undercut extraction and full-archive `UB0`/`UM1`/`UM2` settlement), and `replay.py` (causal pivot-lap pit-window sweep).
- `src/f1strat/eval/` holds the unified offline benchmark CLI (`python -m f1strat.eval`).

## Reproduce locally

Raw OpenF1 snapshots (`data/`) and generated reports (`outputs/`) are git-ignored and fetched locally on demand.

```bash
# 1. Fetch and cache the 20-race manifest and matching FP2/FP1 practice sessions
PYTHONPATH=src uv run python -m f1strat.ingest.fetch --with-practice

# (Optional) Fetch the full 2023-2026 archive (~90 races, polite 30 req/min spacing)
PYTHONPATH=src uv run python -m f1strat.ingest.fetch --all-seasons --with-practice

# 2. Run strict lint, format, strict type checks, and anti-leakage/edge-validation tests
uv run ruff check .
uv run ruff format --check .
uv run ty check
uv run pytest -v

# 3. Run zero-leakage benchmarks (pass --all-cached to evaluate on all cached 2023-2026 races)
PYTHONPATH=src uv run python -m f1strat.eval all
PYTHONPATH=src uv run python -m f1strat.eval pit --all-cached
```
