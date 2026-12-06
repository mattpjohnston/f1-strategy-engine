# Building a Strictly Causal Formula 1 Race Strategy Engine

Most public F1 analytics notebooks look sharp in hindsight because they leak future race information into past laps. A pit-wall strategy engine cannot peek at `stints.json` end laps, post-race Safety Car durations, or season averages computed over future Grands Prix.

`f1strat` is an I/O-agnostic, strictly causal Formula 1 strategy engine, out-of-sample benchmark suite, and interactive pit-wall replay studio tested across 86 cached races from 2023 to 2026, including the 2026 aerodynamic and power-unit regulation reset.

## 1. What "strictly causal" means here

Strictly causal means every prediction, feature vector, interval bound, and pit simulation at race timestamp $t$ may only depend on events emitted at or before $t$.

In Formula 1 telemetry, naive pipelines leak future state in three common ways:

1. **Stint-table hindsight leakage:** OpenF1 `stints.json` includes `lap_end` once the stint finishes. Reading `lap_end` during Lap 10 reveals how long a driver will stay out. `f1strat` drops `lap_end` inside the Pydantic edge validator (`RawStintPayload`) before modeling code ever sees a stint record.
2. **Same-lap pit timing glitches:** When a car enters the pit lane, `stints.json` sometimes logs the new tyre compound one event after `pit.json`. The engine resolves active pit stops causally and avoids feeding raw future in-lap/out-lap flags ahead of timestamps.
3. **Evaluation and cross-season leakage:** Global priors, degradation baselines, and ML residual models fit strictly on 40 cached 2023 to 2024 races, then evaluate cold out of sample on 24 unseen 2025 races and 22 unseen 2026 regulation-shift races. Every feature builder carries automated future-mutation unit tests that corrupt future laps after lap $L$ and assert bit-identical features up through lap $L$.

## 2. Core architecture

The runtime contract stays unified across offline replay, batch benchmarking, and live HTTP/WebSocket streaming:

```
OpenF1 JSON / live feed -> Pydantic v2 edge validation -> StrategyEngine(RaceEvent) -> RaceSnapshot
```

Key layers inside `src/f1strat/`:

- **Team-clustered Bayesian state-space filter (`M1-v2`, `pace_bayes.py`):** Tracks per-driver baseline pace and tyre degradation slope online with forgetting weights, traffic observation noise down-weighting, and exponential teammate shrinkage.
- **Hybrid residual ML + Delayed-Feedback Online ACI (`ML-1`, `pace_hybrid.py`):** Learns structured out-of-sample pace residuals (dirty-air wake, thermal deltas, traffic penalties) and adapts 80% conformal prediction intervals symmetrically online so intervals widen under 2026 rule shifts and wet tracks.
- **Coupled 20-car Monte Carlo simulator (`sim20.py`, `grid.py`):** Evolves all 20 cars simultaneously lap by lap under **Common Random Numbers (CRN)**. Combines:
  - `ML-2A / ML-2B`: out-of-sample calibrated rival pit-trigger hazard and conditional next dry compound policies enforcing the FIA two-dry-compound regulation.
  - `ML-3`: green-flag passing probabilities, DRS trains, and rejoin blocking penalties.
  - `ML-4`: dynamic Safety Car and VSC deployment sampling (`SCB1` regularized hazard).
  - **Joint 1-stop vs 2-stop grid sweep (`sweep_joint_strategy_grid`):** Evaluates legal single-stop and multi-stop pit plans on shared random rollouts (`1,280.2 ms` median for `1,000` full-field 46-lap rollouts on CPU).
- **Live HTTP & WebSocket Replay Server (`server/app.py`):** Streams strictly causal `RaceSnapshot` frames over `/api/replay/{session_key}/lap/{lap}` and `/ws/replay/{session_key}`.

## 3. Out-of-sample 86-race benchmark results

Measured across 40 training races (2023 to 2024), 24 unseen 2025 holdout races, and 22 unseen 2026 regulation-shift races:

| Component | Task | Unseen 2025 (24 races) | Reg-shift 2026 (22 races) | Outcome |
| --- | --- | --- | --- | --- |
| `ML-1` Pace + ACI | H=+5 pace CRPS & 80% coverage vs `M1` | CRPS `0.417` (`-0.064`), Cov80 `0.869` | CRPS `0.599` (`-0.104`), Cov80 `0.828` | Passed |
| `ML-2A` Pit Trigger (`PM2`) | Next-lap rival pit hazard (OOF Platt) | LL `0.1136`, PR-AUC `0.134`, Ratio `1.10x` | LL `0.1316`, PR-AUC `0.114`, Ratio `1.02x` | Passed |
| `ML-2B` Compound (`CM1`) | Conditional dry compound (OOF Temp) | LL `0.7366` (`-0.272`), Top-1 `69.2%` | LL `0.8235` (`-0.159`), Top-1 `64.4%` | Passed |
| `ML-3` Overtake + Delay | Pass prob ROC-AUC & blocked delay MAE | ROC `0.925`, Delay MAE `0.445s` (`-0.022s`) | ROC `0.877`, Delay MAE `0.623s` (`-0.020s`) | Passed |
| `ML-4` SC/VSC Hazard | Next-5-lap SC/VSC (`GBDT` vs `SCB1`) | `SCB1` LL `0.2605` (`GBDT` `0.2783` rejected) | `SCB1` LL `0.1989` (`GBDT` Brier `+0.0067`) | Negative (GBDT rejected) |
| `Sim20` Undercut (`UM2`) | Coupled 20-car undercut win probability | Wet Brier `-0.080` vs `UB0`; Comb Brier `0.1819` | Best overall Brier `0.1538`, Acc `79.1%` | Conditional |

Keeping `ML-4` as an explicit negative result was deliberate: Safety Car triggers in open-wheel racing are dominated by rare crashes and retirements that macro lap features only weakly anticipate. Rejecting an overfit GBDT in favor of a shrinkage circuit baseline improved holdout calibration.

## 4. Four interactive case studies and first-principles learning

The browser Replay Inspector (`web/`) exposes both a **Broadcast view** (Top 10, Pit-Wall Strategy Brief, 3-step guided walkthrough, and plain-English What-If rejoin checks) and a **Race engineer** view (full 20-car matrix, causal H=+5 vs actuals audit charts separated by an epistemic wall from counterfactual Monte Carlo curves, joint 1-stop vs 2-stop plans, and the 86-race benchmark ledger).

Featured races exported in `web/bundles/`:

- **2025 Bahrain GP (`case_2025_sakhir.json`, `677.5 KB`):** Dry undercut battle for Piastri (`H=+5 MAE 0.367s`, `Cov80 0.971`), causal 5-second Norris false-start penalty tracking, and 2-stop counterfactual ranking.
- **2025 British GP (`case_2025_silverstone.json`, `558.8 KB`):** Wet-to-dry crossover timing for Norris (`H=+5 MAE 1.096s`, `Cov80 0.588`) showing how ACI widens conformal intervals as intermediate tyres meet slick pace.
- **2026 Madrid GP (`case_2026_madring.json`, `743.7 KB`):** Brand-new circuit under 2026 regulations for Antonelli (`H=+5 MAE 0.594s`, `Cov80 0.860`), testing cold adaptation with zero historical Madrid laps in training priors.
- **2026 Mexico City GP (`case_2026_mexico_city.json`, `916.3 KB`):** High-altitude Verstappen strategy with late Safety Cars (`H=+5 MAE 0.177s`, `Cov80 1.000`).

A dedicated 5-chapter **Learn: How it works** tab explains causality, Bayesian state-space filtering, Online Conformal Inference, Common Random Numbers, and honest negative benchmark checks using the live race data.
