# f1-strategy-engine

Strictly causal Hybrid Physics + Probabilistic ML Formula 1 race strategy engine and counterfactual replay benchmark evaluated on whole unseen Grand Prix seasons (2024–2026, including the 2026 regulation shift).

## Architecture

The core library (`f1strat`) is an I/O-agnostic, strictly causal event-stream engine (`RaceEvent -> StrategyEngine -> RaceSnapshot`) designed to power offline benchmarks, static case-study replay exports, and future live WebSocket/UI backends without rewriting any models:

- **Ingestion & Edge Validation:** [schemas.py](src/f1strat/schemas.py) (Pydantic v2 Rust-backed validation for OpenF1 JSON payloads; structurally drops future `lap_end`), [fetch.py](src/f1strat/fetch.py) (polite idempotent `httpx` fetcher for Race + FP2/FP1 sessions), [events.py](src/f1strat/events.py) (unified chronological `LapEvent | PitEvent | WeatherEvent | RaceControlEvent` stream).
- **Physics + Bayesian Backbone:** [models.py](src/f1strat/models.py) (`B0_FuelPersistence`, `B1_LocalLinearTrend`, `M1` conjugate Bayesian state-space stint filter with team-clustered adaptive pooling & correlated multi-step covariance), [penalties.py](src/f1strat/penalties.py) (causal `race_control` unserved-penalty tracker), [practice_priors.py](src/f1strat/practice_priors.py) (like-for-like FP2/FP1 weekend compound-delta bridge).
- **Probabilistic ML Modules:** [ml_pace.py](src/f1strat/ml_pace.py) (Hybrid Residual GBDT + Horizon-Scaled Delayed-Feedback Online Adaptive Conformal Inference), [ml_pit_policy.py](src/f1strat/ml_pit_policy.py) (Multi-Agent Relational Rival Pit-Trigger Hazard ML).
- **Unified State & Replay:** [engine.py](src/f1strat/engine.py) (`StrategyEngine`), [snapshot.py](src/f1strat/snapshot.py) (strict Pydantic `RaceSnapshot` + pit-stop-corrected virtual positions), [undercut.py](src/f1strat/undercut.py), [replay.py](src/f1strat/replay.py).

## Reproduce Locally

Raw OpenF1 snapshots (`data/`) and generated reports (`outputs/`) are git-ignored and fetched locally on demand:

```bash
# 1. Fetch & cache the 20-race manifest + matching FP2/FP1 practice sessions
PYTHONPATH=src uv run python -m f1strat.fetch --with-practice

# (Optional) Fetch the full 2023-2026 archive (~90 races, polite 30 req/min spacing)
PYTHONPATH=src uv run python -m f1strat.fetch --all-seasons --with-practice

# 2. Run strict lint, format, strict type checks, and anti-leakage/edge-validation tests
uv run ruff check .
uv run ruff format --check .
uv run ty check
uv run pytest -v

# 3. Run zero-leakage benchmarks
PYTHONPATH=src uv run python -m f1strat.evaluate
PYTHONPATH=src uv run python -m f1strat.run_ml_spikes
```
