/* Plain-English race briefs, 3-step guided walkthroughs, inline glossary popovers, and first-principles ML guide. */

export const RACE_STORIES = {
  "2025_sakhir": {
    brief:
      "Oscar Piastri leads Bahrain cleanly on aging Soft tyres, while teammate Lando Norris has just served an expensive early pit stop after serving a +5s false-start penalty. The pit wall has to decide: box now into midfield traffic, or run longer before pitting?",
    verdict:
      "Our strictly causal Kalman filter caught Norris's L10 stop and penalty clearance before his out-lap even finished, tracked real traffic delays in midfield battles, and stayed within 0.37 s average error 5 laps ahead (97% of clean laps inside the 80% confidence band).",
    steps: [
      {
        title: "1. The setup (L11)",
        lap: 11,
        camMode: "3d",
        summary:
          "Piastri leads by +3.9s over Russell. Watch Norris (#4) in P14 after his L10 pit stop cleared his +5s penalty; the blue dashed ring shows where Piastri rejoins if he pits immediately.",
      },
      {
        title: "2. The undercut squeeze (L14)",
        lap: 14,
        camMode: "chase",
        summary:
          "Piastri boxes on Lap 14 from Softs to Mediums right ahead of midfield traffic. Switch to Chase Target camera to ride behind his rejoin through clean vs blocked air.",
      },
      {
        title: "3. Safety Car reshuffle (L32)",
        lap: 32,
        camMode: "3d",
        summary:
          "A full Safety Car freezes the pack and discounts pit-stop time loss by ~42%. Notice the amber race-control rail and compacted car spacing around Sakhir.",
      },
    ],
  },
  "2025_silverstone": {
    brief:
      "Silverstone is drying out after early rain. Norris sits P2 on the road right behind Piastri — but Piastri is carrying an unserved +10s penalty, making Norris the virtual race leader. Box onto slicks one lap too early and you slide off on damp asphalt; box too late and slick runners fly past.",
    verdict:
      "By anchoring wet-to-dry crossover pace from prior rainy seasons instead of blindly resetting tyre age, the simulator formed an inverted-U curve peaking on Lap 44 — the exact lap McLaren boxed Norris to win.",
    steps: [
      {
        title: "1. Rain and early stops (L18)",
        lap: 18,
        camMode: "3d",
        summary:
          "A second Safety Car bunches the wet field under drizzle. Notice the adaptive 80% uncertainty band widening automatically under wet-regime rules.",
      },
      {
        title: "2. The crossover knife-edge (L39)",
        lap: 39,
        camMode: "chase",
        summary:
          "Look at Pit-corrected rank: Piastri (#81) holds P1 on road, but with +10s penalty Norris (#4) leads virtually! Our simulator calls L44 optimal (~21.7 E[pts]).",
      },
      {
        title: "3. Slick switch execution (L44)",
        lap: 44,
        camMode: "3d",
        summary:
          "McLaren calls Norris into the pits on Lap 44 for Medium slicks while Piastri serves his penalty. Norris emerges P1 with a clean dry run to the flag.",
      },
    ],
  },
  "2026_madring": {
    brief:
      "Welcome to a brand-new 2026 regulation car on a brand-new street circuit in Madrid (Madring) with zero prior race history. The engine starts strictly from Friday practice priors and adapts online as Kimi Antonelli charges toward victory.",
    verdict:
      "Even without any historical 2023-2024 Madring data and under completely new 2026 aero/power rules, online residual GBDT + ACI adapted cleanly to 0.59 s MAE and 86% coverage across 43 clean scored laps.",
    steps: [
      {
        title: "1. Cold start on unseen tarmac (L5)",
        lap: 5,
        camMode: "3d",
        summary:
          "With only 5 laps of race data, hierarchical team pooling shares tyre-wear evidence between teammates while widening uncertainty bands honestly.",
      },
      {
        title: "2. Pit window opens (L11)",
        lap: 11,
        camMode: "chase",
        summary:
          "Antonelli runs P2 chasing Stint 1 Hard timing. Click L14 vs L18 in the Pit-Window Rejoin strip to see why the traffic window is relatively forgiving (+3.7s delay).",
      },
      {
        title: "3. Actual pit execution (L14)",
        lap: 14,
        camMode: "3d",
        summary:
          "Mercedes switches Antonelli from Medium to Hard on Lap 14, locking in track position for the long middle stint toward P1.",
      },
    ],
  },
  "2026_mexico_city": {
    brief:
      "At 2,285m thin air in Mexico City, Ferrari and Red Bull split compounds before two late Safety Cars turn the race into a 0.77s sprint through Foro Sol Stadium.",
    verdict:
      "Verstappen's scored 5-lap pace forecasts nailed high-altitude thin-air lap times to 0.18 s MAE with 100% of clean laps inside the 80% ACI band.",
    steps: [
      {
        title: "1. Decision window before Stop 1 (L24)",
        lap: 24,
        camMode: "chase",
        summary:
          "Leclerc holds P1 (+5s penalty pending!), putting Verstappen right in virtual contention on Mediums. Watch the pit rejoin ghost right into midfield traffic.",
      },
      {
        title: "2. Aggressive Soft undercut (L27)",
        lap: 27,
        camMode: "3d",
        summary:
          "Red Bull switches Verstappen onto Softs on L27 to offset Ferrari's strategy as penalties begin shaking up the pit-corrected order.",
      },
      {
        title: "3. First Safety Car trigger (L44)",
        lap: 44,
        camMode: "3d",
        summary:
          "Late Safety Car deployment wipes out the 18s spread and triggers double-stacked Soft stops on L45 setting up the 0.77s finish.",
      },
    ],
  },
};

export const GLOSSARY = [
  {
    id: "strictly-causal",
    term: "Strictly causal",
    body: "Zero future peeking. Every prediction shown at lap L uses only timestamps that had already happened on or before lap L — just like a live pit wall.",
  },
  {
    id: "pit-corrected",
    term: "Pit-corrected (Virtual Pos)",
    body: "Estimates true race order by adding one pit-stop (~22s) to drivers who have not boxed yet, plus any unserved FIA time penalties.",
  },
  {
    id: "deg-slope",
    term: "Tyre wear slope (Deg)",
    body: "Estimated seconds lost per extra lap on the current tyre set (for example +0.18 s/lap), after subtracting fuel weight burn (~0.06 s/lap faster).",
  },
  {
    id: "aci-band",
    term: "H=+5 Pred (±80% ACI)",
    body: "Predicted clean-air lap time 5 laps from now, paired with an online Adaptive Conformal interval tuned to cover ~80% of real outcomes even during rain.",
  },
  {
    id: "pit-prob",
    term: "Box risk (Next-lap pit prob)",
    body: "Out-of-sample calibrated probability that each rival pits at the end of this lap, trained from tyre age, traffic gaps, and field undercut triggers.",
  },
  {
    id: "regret-pts",
    term: "Counterfactual regret",
    body: "Simulated championship points lost compared to the best candidate pit lap under Common Random Numbers. Always counterfactual — never observed reality.",
  },
  {
    id: "sc-rejected",
    term: "Why ML-4 was rejected",
    body: "On unseen 2025/2026 races, a complex GBDT scored worse LogLoss (0.278 vs 0.261) on random Safety Car incidents than our regularized prior, so the gate rejected it.",
  },
];

export const LEARN_CHAPTERS = [
  {
    id: "ch1-causal",
    title: "1. What \"strictly causal\" actually means — and how sports ML cheats without it",
    lead: "If your training script knows when a stint ends on lap 14, a lap-10 forecast can secretly see the future.",
    intuition:
      "In causal inference and real-time engineering, strictly causal means every number computed at timestamp t depends ONLY on events with timestamp <= t. Think of sitting on the McLaren pit wall in Bahrain on Lap 11: you know how long Pit-in took for Lando Norris on Lap 10, you know stewards issued a +5s penalty on Lap 7, and you know Russell's last lap. You do NOT know how long Piastri's current stint will eventually last (stints.lap_end in F1 APIs is only known after the stop!).",
    f1Moment:
      "Early in OpenF1 data inspection we caught a real leakage trap: raw stints.json records carry `lap_end` retroactively once the race finishes. Our Pydantic edge schema literally drops `lap_end` at the file-loader boundary so no model can touch it.",
    simpleMath:
      "At decision cutoff T_cutoff, every LapEvent, PitEvent, RaceControlEvent, and WeatherEvent satisfies event_ts <= T_cutoff. Any lap feature mutated with future laps must leave lap <= L predictions identical down to floating-point epsilon.",
    naiveFailure:
      "Most public Kaggle/F1 notebooks group by `stint_number` and normalize features across the whole race, or filter out drivers who retire later — inflating backtest accuracy by +0.3s to +0.8s while failing live.",
    proof86:
      "We verify causality dynamically in CI: mutating future laps after cutoff L must produce zero change in snapshot predictions (`tests/test_causality.py`, `tests/test_sim20.py`).",
  },
  {
    id: "ch2-pace",
    title: "2. Separating tyre wear from fuel burn and traffic (Bayes + ML residuals + ACI)",
    lead: "Every F1 car naturally gets ~0.06 s/lap faster as fuel burns off — hiding true rubber degradation underneath.",
    intuition:
      "If lap times stay flat over 15 laps, the tyres are NOT zero-wear: they are losing roughly 0.06 s/lap just to break even against lighter fuel! Our baseline model (M1-v2) strips out fuel burn, track temperature shifts, and dirty-air wake (< 1.6s behind a car) inside an online Kalman filter, sharing slope evidence between teammates.",
    f1Moment:
      "In 2025 Bahrain, Piastri runs in clean air while Norris runs in midfield dirty air. Without dirty-air separation, the filter would mistake Norris's turbulent wake for high tyre degradation and call his stop way too early.",
    simpleMath:
      "clean_lap(t) = base_alpha + wear_slope * tyre_age - fuel_burn * lap_t + dirty_air(gap) + noise. Next, ML-1 (a Gradient Boosted Tree) learns small non-linear residual corrections (e.g. cold track grain) on top of the Kalman prediction, and Online Conformal Inference (ACI) scales uncertainty width after every real lap error.",
    naiveFailure:
      "Using pure black-box GBDT without Bayesian physics fails on brand-new circuits like Madring 2026 because trees cannot extrapolate cleanly to unseen baseline lap durations (90s vs 78s tracks). Hybrid `Bayes prior + ML residual` handles 2026 track shifts gracefully.",
    proof86:
      "Across all 24 unseen 2025 races and 22 unseen 2026 reg-shift races, Hybrid ML-1 cut H=+5 CRPS error vs M1 by -0.064 (2025) and -0.104 (2026), achieving 86.9% and 82.8% empirical 80% coverage.",
  },
  {
    id: "ch3-rivals",
    title: "3. Predicting what 19 rival pit walls will do next lap (and why raw tree probs lie)",
    lead: "Pit timing is a game-theory problem: if Ferrari pits P3 on Lap 13, McLaren in P2 may be forced to cover on Lap 14.",
    intuition:
      "Knowing your own car speed isn't enough if a slower car behind undercuts you into clean air and blocks you for 10 laps. ML-2A predicts next-lap pit probability across all 20 cars using tyre age, remaining mandatory-compound rules, gap to rival behind, and whether a direct neighbor boxed in the last 2 laps.",
    f1Moment:
      "Out-of-the-box tree classifiers (GBDT) were slightly overconfident on rare ~3% events like pit stops (`Pred/Act = 1.25x`). We calibrated raw logits using 5-fold grouped out-of-fold Platt scaling (`PM2`) so a predicted 18% pit alert actually pits ~18% of the time.",
    simpleMath:
      "p_calibrated = sigmoid(a * logit(p_gbdt) + b), fit strictly out-of-fold by race group on 2023-2024 training data before evaluating 2025 and 2026 unseen seasons.",
    naiveFailure:
      "Uncalibrated pit probabilities make a 20-car Monte Carlo simulator trigger too many rival early stops, hallucinating phantom undercut threats across the whole midfield.",
    proof86:
      "OOF Platt calibration cut PM2 calibration ratio from 1.248x -> 1.100x on unseen 2025 and 1.156x -> 1.015x on unseen 2026 (`ECE_q10 0.0030`), beating both single-car ML and logistic baselines (`p < 0.05` clustered bootstrap).",
  },
  {
    id: "ch4-negative",
    title: "4. Why we rejected our own Safety Car ML model (honest negative results matter)",
    lead: "More features and a Gradient Boosted Tree do NOT always beat a simple historical prior.",
    intuition:
      "Safety Cars and Virtual Safety Cars come from sudden crashes, debris, or mechanical failures. We engineered 10 domain features (wall proximity, pack compression, rain, lap-1 bunching, slow laps) to predict SC deployment in the next 5 laps.",
    f1Moment:
      "When evaluated strictly on 24 unseen 2025 races and 22 unseen 2026 races, the GBDT scored WORSE LogLoss (0.2783 vs 0.2605 in 2025; +0.0067 worse Brier in 2026) than a simple regularized 3-feature baseline (`SCB1`).",
    simpleMath:
      "Whenever cross-season variance dominates weak in-race predictors, higher-capacity non-linear models memorize noise in the 40 training races and widen out-of-sample LogLoss.",
    naiveFailure:
      "Tweaking hyperparameters on 2025/2026 holdout races until ML-4 turned green would secretly leak the test set. Keeping the negative gate visible proves our holdout benchmark actually bites.",
    proof86:
      "Sim20 deliberately wires regularized `SCB1` for SC/VSC sampling and marks `ML-4 GBDT` as `NEGATIVE REJECTED` on the live scorecard.",
  },
  {
    id: "ch5-sim20",
    title: "5. Counterfactuals, Common Random Numbers, and the Hard Epistemic Wall",
    lead: "Asking \"What if we boxed on L12 instead of L14?\" requires keeping random luck identical across both worlds.",
    intuition:
      "You only observe one real race — never what would have happened on an alternate pit lap. To compare Candidate L12 vs L14 vs L17 fairly without Monte Carlo noise drowning out a 0.3s strategy edge, we pre-sample one shared bank of Common Random Numbers (noise, Safety Cars, pit crew execution variance, passing luck) and replay all candidate pit laps through the EXACT same 600 alternate races.",
    f1Moment:
      "Notice the blue dashed boundary in the Replay Inspector: anything inside `Simulated Counterfactual` can NEVER be directly observed against reality, so we pair every bar chart with a 5-way sensitivity test (what if the new tyre is 0.25s slower, or Safety Cars vanish?).",
    simpleMath:
      "Var(Points(L14) - Points(L12)) drops by 3x-5x when random shocks correlate identically (`seed=42` CRN workspace), isolating pure strategic regret while keeping 1,000 full 20-car x 46-lap ML rollouts at ~1,157 ms on CPU.",
    naiveFailure:
      "Mixing scored predictions (`SCORED_EX_ANTE_VS_ACTUAL`) alongside unobservable simulations (`SIMULATED_COUNTERFACTUAL`) misleads readers into confusing hindsight truth with simulation.",
    proof86:
      "On 314 real unseen undercut battles across 46 races, coupled `Sim20 (UM2)` achieved 0.1819 combined Brier (beating both `UB0` 0.1904 and single-car `UM1` 0.1867), reaching 0.1538 Brier and 79.1% accuracy on 2026 regulation-shift races.",
  },
];
