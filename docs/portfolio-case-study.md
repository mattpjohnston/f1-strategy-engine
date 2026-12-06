# Building a Strictly Causal Formula 1 Race Strategy Engine

Most public F1 analytics notebooks look sharp in hindsight because they leak future race information into past laps. A pit-wall strategy engine cannot peek at `stints.json` end laps, post-race Safety Car durations, or season averages computed over future Grands Prix.

`f1strat` is an I/O-agnostic, strictly causal Formula 1 strategy engine, out-of-sample benchmark suite, dual-target Rust (`PyO3` + WebAssembly) 20-car Monte Carlo simulator, Litestar + Granian replay backend, and TanStack Start + Solid 2.0 + StyleX + Three.js `WebGPURenderer` pit-wall studio tested across 86 Grand Prix from 2023 to 2026.

## 1. What "strictly causal" means here

Strictly causal means every prediction, feature vector, interval bound, and pit simulation at race timestamp $t$ may only depend on events emitted at or before $t$.

In Formula 1 telemetry, naive pipelines leak future state in three common ways:

1. **Stint-table hindsight leakage:** OpenF1 `stints.json` includes `lap_end` once the stint finishes. Reading `lap_end` during Lap 10 reveals how long a driver will stay out. `f1strat` drops `lap_end` inside the Pydantic edge validator (`RawStintPayload`) before modeling code ever sees a stint record.
2. **Same-lap pit timing glitches:** When a car enters the pit lane, `stints.json` sometimes logs the new tyre compound one event after `pit.json`. The engine resolves active pit stops causally and avoids feeding raw future in-lap/out-lap flags ahead of timestamps.
3. **Evaluation and cross-season leakage:** Global priors, degradation baselines, and ML residual models fit strictly on 40 cached 2023 to 2024 races, then evaluate cold out of sample on 24 unseen 2025 races and 22 unseen 2026 regulation-shift races. Every feature builder carries automated future-mutation unit tests that corrupt future laps after lap $L$ and assert bit-identical features up through lap $L$.

## 2. Core architecture (`Architecture B`: Edge WebGPU/WASM + Python Server Option)

The runtime contract stays unified across offline replay, batch benchmarking, in-browser WebAssembly sweeps, and live Litestar + Granian ASGI streaming:

```
OpenF1 JSON / live feed -> Pydantic v2 edge validation -> StrategyEngine(RaceEvent) -> RaceSnapshot
```

Key layers across Python, Rust, and Solid 2.0:

- **Team-clustered Bayesian state-space filter (`M1-v2`, `pace_bayes.py`):** Tracks per-driver baseline pace and tyre degradation slope online with forgetting weights, traffic observation noise down-weighting, and exponential teammate shrinkage.
- **Hybrid residual ML + Delayed-Feedback Online ACI (`ML-1`, `pace_hybrid.py`):** Learns out-of-sample pace residuals and adapts asymmetric `(q_lo, q_hi)` 80% conformal intervals online under 2026 regulation shifts and wet tracks.
- **Dual-target Rust 20-car Monte Carlo core (`crates/f1strat-sim-core`):** Evolves all 20 cars simultaneously under Common Random Numbers (`ChaCha8Rng`), compiled to native Python (`PyO3` `62.39 ms` median per 1,000 46-lap rollouts) and browser WebAssembly (`118.11 KB` gzipped) running off-thread inside a Web Worker.
- **Litestar + Granian Replay Server (`server/app.py`):** Streams strictly causal `RaceSnapshot` frames over `/api/replay/{session_key}/lap/{lap}` and `/ws/replay/{session_key}` on a Rust ASGI runtime.
- **TanStack Start + Solid 2.0 + StyleX + Three.js `WebGPURenderer` (TSL) Frontend (`web/`):** Fine-grained reactive UI deployed to Cloudflare Workers (`@cloudflare/vite-plugin`), featuring WebGPU + TSL holographic shaders (with automatic WebGL 2 and 2D fallback) paired with a live in-browser Rust/WASM pit-wall sandbox.

## 3. Out-of-sample 86-race benchmark results

Measured across 40 training races (2023 to 2024), 24 unseen 2025 holdout races, and 22 unseen 2026 regulation-shift races:

| Component | Task | Unseen 2025 (24 races) | Reg-shift 2026 (22 races) | Outcome |
| --- | --- | --- | --- | --- |
| `ML-1` Pace + ACI | H=+5 pace CRPS & 80% coverage vs `M1` | CRPS `0.443` (`-0.032`), Cov80 `0.873` | CRPS `0.724` (`-0.027`), Cov80 `0.810` | Passed |
| `ML-2A` Pit Trigger (`PM2`) | Next-lap rival pit hazard (OOF Platt) | LL `0.1144`, PR-AUC `0.129` (`4.35x` base) | LL `0.1321`, PR-AUC `0.113` (`3.37x` base) | Passed |
| `ML-2B` Compound (`CM1`) | Conditional dry compound (OOF Temp) | LL `0.7320` (`-0.215`), Top-1 `69.7%` | LL `0.8170` (`-0.128`), Top-1 `62.5%` | Passed |
| `ML-3` Overtake + Delay | Pass prob ROC-AUC & blocked delay MAE | ROC `0.913`, Delay MAE `0.631s` (`-0.008s`) | ROC `0.871`, Delay MAE `1.426s` (`+0.080s`) | Passed (pass prob); weak 2026 delay |
| `ML-4` SC/VSC Hazard | Next-5-lap SC/VSC (`GBDT` vs `SCB1`) | `SCB1` LL `0.2677` (`GBDT` `0.3029` rejected) | `SCB1` LL `0.2030` (`GBDT` `0.2349` rejected) | Negative (GBDT rejected) |
| `Sim20` Undercut (`UM2`) | Coupled 20-car undercut win probability | Wet Brier `-0.089` vs `UB0`; Comb Brier `0.2581` | Overall Brier `0.2070`, Acc `71.6%` | Conditional (`UM1_Cal` beats `UB0` on wet; `UM2` lags on short dry windows) |

Keeping `ML-4` as an explicit negative result was deliberate: Safety Car triggers are dominated by rare crashes and retirements that macro lap features only weakly anticipate. Rejecting an overfit GBDT in favor of a shrinkage circuit baseline improved holdout calibration. Similarly, reporting `UM2` and 2026 `DM1` unclipped delay honestly shows where a 20-car Monte Carlo rollout adds value versus a simpler calibrated analytical baseline (`UM1_CausalPhysicsCalibrated`).

## 4. Four interactive case studies and first-principles learning

Featured races exported with causal 20-car `sim_grid` snapshots for live Rust/WASM simulation:

- **2025 Bahrain GP (`case_2025_sakhir.json`, `694.3 KB`):** Dry undercut battle for Piastri (`H=+5 MAE 0.380s`, `Cov80 0.971`), causal 5s Norris false-start penalty tracking, and joint 2-stop rankings (`best=L14`, `E[pts]=22.52`).
- **2025 British GP (`case_2025_silverstone.json`, `572.1 KB`):** Wet-to-dry crossover timing for Norris (`H=+5 MAE 1.059s`, `Cov80 0.684`) showing asymmetric ACI interval adaptation on intermediate tyres (`best=L41`, `E[pts]=24.81`).
- **2026 Madrid GP (`case_2026_madring.json`, `762.4 KB`):** Unseen circuit under 2026 rules for Antonelli (`H=+5 MAE 0.635s`, `Cov80 0.864`, `best=L18`, `E[pts]=15.87`).
- **2026 Mexico City GP (`case_2026_mexico_city.json`, `933.5 KB`):** High-altitude Verstappen strategy with late Safety Cars (`H=+5 MAE 0.192s`, `Cov80 1.000`, `best=L30`, `E[pts]=24.82`).

A dedicated 5-chapter **Learn: How it works** tab explains causality, Bayesian filtering, Online Conformal Inference, Common Random Numbers, and honest negative benchmark checks using live race data.
