import type { CameraMode } from "../types";

export interface StoryStep {
  title: string;
  lap: number;
  camMode: CameraMode;
  summary: string;
}

export interface RaceStory {
  brief: string;
  verdict: string;
  steps: StoryStep[];
}

export interface GlossaryEntry {
  id: string;
  term: string;
  body: string;
}

export interface LearnChapter {
  id: string;
  title: string;
  lead: string;
  intuition: string;
  f1Moment: string;
  simpleMath: string;
  naiveFailure: string;
  proof86: string;
}

export const RACE_STORIES: Record<string, RaceStory> = {
  "2025_sakhir": {
    brief:
      "Oscar Piastri leads Bahrain cleanly on aging Soft tyres, while teammate Lando Norris has just served an expensive early pit stop after a +5s false-start penalty. The pit wall has to decide: box now into midfield traffic, or run longer before pitting?",
    verdict:
      "Our strictly causal Kalman filter caught Norris's L10 stop and penalty clearance before his out-lap finished, tracked real traffic delays in midfield battles, and stayed within 0.380 s average error 5 laps ahead (97.1% of clean laps inside the 80% confidence band; Sim20 best L14 at 22.52 E[pts]).",
    steps: [
      {
        title: "1. The setup (L11)",
        lap: 11,
        camMode: "3d",
        summary:
          "Piastri leads by +3.9s over Russell. Watch Norris (#4) in P14 after his L10 pit stop cleared his +5s penalty; the blue ghost car shows where Piastri rejoins if he pits immediately.",
      },
      {
        title: "2. The undercut squeeze (L14)",
        lap: 14,
        camMode: "chase",
        summary:
          "Piastri boxes on Lap 14 from Softs to Mediums ahead of midfield traffic. Switch to Chase Target camera to ride behind his rejoin through clean vs blocked air.",
      },
      {
        title: "3. Safety Car reshuffle (L32)",
        lap: 32,
        camMode: "3d",
        summary:
          "A full Safety Car freezes the pack and discounts pit-stop time loss by ~42%. Notice the amber race-control status and compressed spacing around Sakhir.",
      },
    ],
  },
  "2025_silverstone": {
    brief:
      "Silverstone is drying out after early rain. Norris sits P2 on the road right behind Piastri, who carries an unserved +10s penalty, making Norris the virtual race leader. Box onto slicks one lap too early and you slide on damp asphalt; box too late and slick runners fly past.",
    verdict:
      "By anchoring wet-to-dry crossover pace from prior rainy seasons instead of resetting tyre age blindly, the simulator held 1.059 s H+5 MAE and 68.4% 80% coverage across drying intermediates, projecting peak E[pts]=24.81 inside the late L41-L44 slick window where Norris pitted to win.",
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
          "Look at Pit-corrected rank: Piastri (#81) holds P1 on road, but with +10s penalty Norris (#4) leads virtually. The simulator evaluates the L39-L44 crossover window near ~24.8 E[pts].",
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
      "Brand-new 2026 regulation car on a brand-new street circuit in Madrid (Madring) with zero prior race history. The engine starts strictly from Friday practice priors and adapts online as Kimi Antonelli charges toward victory.",
    verdict:
      "Without historical 2023-2024 Madring laps and under new 2026 aero/power rules, online residual GBDT + ACI adapted cleanly to 0.635 s H+5 MAE and 86.4% coverage across clean scored laps.",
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
          "Antonelli runs P2 chasing Stint 1 Hard timing. Click L14 vs L18 in the What-If pit rejoin strip to compare traffic windows around Madring.",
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
      "Verstappen's scored 5-lap pace forecasts nailed high-altitude lap times to 0.192 s MAE with 100% of clean laps inside the asymmetric 80% ACI band.",
    steps: [
      {
        title: "1. Decision window before Stop 1 (L24)",
        lap: 24,
        camMode: "chase",
        summary:
          "Leclerc holds P1 (+5s penalty pending), putting Verstappen right in virtual contention on Mediums. Watch the pit rejoin ghost drop into midfield traffic.",
      },
      {
        title: "2. Aggressive Soft undercut (L27)",
        lap: 27,
        camMode: "3d",
        summary:
          "Red Bull switches Verstappen onto Softs on L27 to offset Ferrari's strategy as penalties reshuffle the virtual order.",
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

export const GLOSSARY: GlossaryEntry[] = [
  {
    id: "gloss-strictly-causal",
    term: "Strictly causal",
    body: "Zero future peeking. Every prediction shown at lap L uses only timestamps that had already happened on or before lap L, just like a live pit wall.",
  },
  {
    id: "gloss-pit-corrected",
    term: "Pit-corrected (Virtual Pos)",
    body: "Estimates true race order by adding one pit-stop (~22s) to drivers who have not boxed yet, plus any unserved FIA time penalties.",
  },
  {
    id: "gloss-deg-slope",
    term: "Tyre wear slope (Deg)",
    body: "Estimated seconds lost per extra lap on the current tyre set (for example +0.18 s/lap), after subtracting fuel weight burn (~0.06 s/lap faster).",
  },
  {
    id: "gloss-aci-band",
    term: "H=+5 Pred (+-80% ACI)",
    body: "Predicted clean-air lap time 5 laps from now, paired with an online Adaptive Conformal interval tuned to cover ~80% of real outcomes even during rain.",
  },
  {
    id: "gloss-pit-prob",
    term: "Box risk (Next-lap pit prob)",
    body: "Out-of-sample calibrated probability that each rival pits at the end of this lap, trained from tyre age, traffic gaps, and field undercut triggers.",
  },
  {
    id: "gloss-regret-pts",
    term: "Counterfactual regret",
    body: "Simulated championship points lost compared to the best candidate pit lap under Common Random Numbers. Always counterfactual, never observed reality.",
  },
  {
    id: "gloss-sc-rejected",
    term: "Why ML-4 was rejected",
    body: "On unseen 2025/2026 races, a complex GBDT scored worse LogLoss (0.303 vs 0.268 in 2025; 0.235 vs 0.203 in 2026) on random Safety Car incidents than our regularized prior, so the gate rejected it.",
  },
];

export const LEARN_CHAPTERS: LearnChapter[] = [
  {
    id: "ch1-causal",
    title: '1. What "strictly causal" means and how sports ML cheats without it',
    lead: "If your training script knows when a stint ends on lap 14, a lap-10 forecast can secretly see the future.",
    intuition:
      "Strictly causal means every number computed at timestamp t depends ONLY on events with timestamp <= t. On the Bahrain pit wall on Lap 11, you know Norris boxed on Lap 10 and served his +5s penalty, and you know Russell's last lap. You do NOT know how long Piastri's current stint will eventually last.",
    f1Moment:
      "Raw OpenF1 stint files include lap_end retroactively once the race finishes. Our Pydantic edge schema drops lap_end at the file-loader boundary so no model can touch it.",
    simpleMath:
      "At decision cutoff T_cutoff, every LapEvent, PitEvent, RaceControlEvent, and WeatherEvent satisfies event_ts <= T_cutoff. Future-mutation CI tests corrupt laps > L and assert bit-identical lap <= L predictions.",
    naiveFailure:
      "Most public notebooks group by stint_number across the full race or drop late DNFs, inflating backtest accuracy by +0.3s to +0.8s while failing live.",
    proof86:
      "Verified continuously in pytest: mutating future laps after cutoff L leaves snapshot predictions completely unchanged.",
  },
  {
    id: "ch2-pace",
    title: "2. Separating tyre wear from fuel burn and traffic (Bayes + ML + ACI)",
    lead: "Every F1 car naturally gets ~0.06 s/lap faster as fuel burns off, hiding real rubber degradation underneath.",
    intuition:
      "When lap times stay flat over 15 laps, tyres are losing ~0.06 s/lap just to offset lighter fuel. Our baseline M1-v2 filter strips fuel burn, track temperature shifts, and dirty-air wake (< 1.6s behind a car) inside an online Kalman filter that shares slope evidence between teammates.",
    f1Moment:
      "In 2025 Bahrain, Piastri runs in clean air while Norris runs in midfield dirty air. Without wake filtering, the model would mistake traffic turbulence for fast rubber wear and pit Norris early.",
    simpleMath:
      "clean_lap(t) = base_alpha + wear_slope * tyre_age - fuel_burn * lap_t + dirty_air(gap) + noise. ML-1 learns residual corrections on top, and asymmetric (q_lo, q_hi) Online ACI adapts lower and upper 80% bounds after every realized lap error.",
    naiveFailure:
      "Pure black-box trees fail on brand-new circuits like Madring 2026 because trees cannot extrapolate to unseen circuit lap durations (90s vs 78s tracks). Hybrid Bayes + ML residual adapts immediately.",
    proof86:
      "Across 24 unseen 2025 and 22 unseen 2026 races, Hybrid ML-1 cut H=+5 CRPS error vs M1-v2 by -0.032 (2025) and -0.027 (2026), reaching 87.3% and 81.0% empirical 80% coverage.",
  },
  {
    id: "ch3-rivals",
    title: "3. Predicting what 19 rival pit walls will do next lap",
    lead: "Pit timing is game theory: if P3 boxes early for clean air, P2 may be forced to cover on the very next lap.",
    intuition:
      "Your own car pace is not enough if a slower rival undercuts into clean air and traps you in a DRS train. ML-2A predicts next-lap pit hazard across all 20 cars from tyre age, mandatory compound status, gap behind, and neighbor pit triggers.",
    f1Moment:
      "Un-calibrated gradient boosted trees were ~1.25x overconfident on rare (~3%) pit-in events. Out-of-fold Platt scaling (PM2) calibrated predicted box risk so an 18% warning pits ~18% of the time.",
    simpleMath:
      "p_calibrated = sigmoid(a * logit(p_gbdt) + b), fit strictly out-of-fold by race group on 2023-2024 training races before scoring 2025 and 2026 cold.",
    naiveFailure:
      "Overconfident pit probabilities cause Monte Carlo simulators to hallucinate early undercut stamps across the whole midfield.",
    proof86:
      "OOF Platt calibration held PM2 out-of-sample ECE to 0.0043 (2025, 4.35x base PR-AUC) and 0.0030 (2026, 3.37x base PR-AUC), beating single-car baselines cleanly.",
  },
  {
    id: "ch4-negative",
    title: "4. Why we rejected our own Safety Car ML model",
    lead: "Adding more features and a GBDT does NOT always beat a simple historical prior.",
    intuition:
      "Safety Cars come from sudden crashes, debris, or mechanical failures. We engineered 10 domain features (wall proximity, pack compression, rain, lap-1 bunching) to predict SC deployment over the next 5 laps.",
    f1Moment:
      "On unseen 2025 and 2026 holdouts, the GBDT scored WORSE LogLoss (0.3029 vs 0.2677 in 2025; 0.2349 vs 0.2030 in 2026) than a simple regularized 3-feature logistic prior (SCB1).",
    simpleMath:
      "When cross-race incident variance outweighs weak pre-crash predictors, high-capacity trees memorize 40 training races and worsen out-of-sample probability scoring.",
    naiveFailure:
      "Tuning trees until holdout numbers turn green leaks the test set. Keeping an explicit negative result proves the holdout gate is honest.",
    proof86:
      "Sim20 deliberately uses regularized SCB1 and labels ML-4 GBDT as NEGATIVE REJECTED on the scorecard.",
  },
  {
    id: "ch5-sim20",
    title: "5. Counterfactuals, Common Random Numbers, and Rust/WASM live sweeps",
    lead: "Asking 'What if we boxed on L12 instead of L14?' requires holding random luck identical across both worlds.",
    intuition:
      "We pre-sample one shared bank of random shocks (noise, Safety Cars, pit stop execution, overtaking luck) and replay L12, L14, and 2-stop plans across the exact same 600 to 1,000 simulated futures. Compiling the simulator core to Rust/WebAssembly lets your browser run live 1,000-rollout sweeps right on the pit wall.",
    f1Moment:
      "The blue dashed epistemic wall separates observed ex-ante forecasts from counterfactual simulations that can never be checked directly against history, paired with a 5-way sensitivity sweep and joint 1-stop vs 2-stop rankings.",
    simpleMath:
      "Var(Points(L14) - Points(L12)) drops by 3x-5x under Common Random Numbers, isolating true strategic edge at 62.4 ms per 1,000 coupled 20-car rollouts in Rust PyO3.",
    naiveFailure:
      "Mixing scored forecasts alongside simulated curves tricks readers into confusing hindsight truth with counterfactual assumptions.",
    proof86:
      "Across 315 unseen undercut battles in 46 races, calibrated causal physics (UM1_Cal) beat logistic pre-gap baselines on wet/mixed races (-0.119 LL in 2025, -0.056 in 2026), while 20-car Sim20 explores traffic and 2-stop alternatives (reported honestly as conditional where short dry windows favor UM1_Cal).",
  },
];
