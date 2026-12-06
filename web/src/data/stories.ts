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
  plainLead: string;
  plainBody: string;
  f1Moment: string;
  engineerMath: string;
  naiveFailure: string;
  proof86: string;
}

export const RACE_STORIES: Record<string, RaceStory> = {
  "2025_sakhir": {
    brief:
      "Oscar Piastri leads Bahrain cleanly on aging Soft tyres while Lando Norris sits P14 after serving a +5s false-start penalty. The strategy decision: box early into midfield traffic or run longer toward Lap 14?",
    verdict:
      "The causal Kalman filter detected Norris's Lap 10 stop and penalty clearance before his out-lap completed, while Sim20 ranked Lap 14 best in Python (22.06 E[pts]) with Rust+ML close behind at Lap 15 (21.92 E[pts]).",
    steps: [
      {
        title: "1. Pre-window setup (Lap 11)",
        lap: 11,
        camMode: "3d",
        summary:
          "Piastri leads Russell by +3.9s. Norris (#4) runs P14 after clearing his +5s penalty; the blue rejoin ghost shows where Piastri emerges if pitted now.",
      },
      {
        title: "2. Undercut squeeze (Lap 14)",
        lap: 14,
        camMode: "chase",
        summary:
          "Piastri boxes on Lap 14 from Softs to Mediums ahead of midfield DRS trains. Switch to Chase Target camera to inspect rejoin traffic gaps.",
      },
      {
        title: "3. Safety Car compression (Lap 32)",
        lap: 32,
        camMode: "3d",
        summary:
          "A full Safety Car compresses gaps and cuts pit-stop net loss roughly 42%, altering second-stint windows across the field.",
      },
    ],
  },
  "2025_silverstone": {
    brief:
      "Silverstone dries out after early rain. Norris holds P2 on track behind Piastri, who carries an unserved +10s penalty, making Norris the virtual race leader on the drying Intermediate-to-slick crossover.",
    verdict:
      "Once early race-control Safety Car transitions clear properly at Lap 39, counterfactual rollouts peak at Lap 44 (24.96 E[pts]), matching McLaren's race-winning switch onto Medium slicks.",
    steps: [
      {
        title: "1. Wet neutralisation (Lap 18)",
        lap: 18,
        camMode: "3d",
        summary:
          "A wet-weather Safety Car bunches the pack. Adaptive Conformal intervals widen automatically under wet-regime variance rules.",
      },
      {
        title: "2. Drying crossover (Lap 39)",
        lap: 39,
        camMode: "chase",
        summary:
          "Pit-corrected order puts Norris virtual P1 despite trailing Piastri on track before Piastri serves his +10s penalty.",
      },
      {
        title: "3. Slick switch execution (Lap 44)",
        lap: 44,
        camMode: "3d",
        summary:
          "McLaren boxes Norris on Lap 44 onto Medium slicks while Piastri serves his penalty, locking in clean air to the flag.",
      },
    ],
  },
  "2026_madring": {
    brief:
      "A 2026 regulation car runs on an unseen Madrid street circuit (Madring) with zero prior race history. Forecasts start strictly from Friday practice priors and adapt online.",
    verdict:
      "Even with zero 2023 to 2024 historical laps on Madring tarmac, residual GBDT + Online ACI adapted cleanly across clean scored laps to support the Lap 14 Hard switch.",
    steps: [
      {
        title: "1. Cold start from practice priors (Lap 5)",
        lap: 5,
        camMode: "3d",
        summary:
          "Teammate hierarchical pooling borrows tyre-wear slopes early in Stint 1 while 80% uncertainty bands remain wide.",
      },
      {
        title: "2. Pit window open (Lap 11)",
        lap: 11,
        camMode: "chase",
        summary:
          "Antonelli runs P2 chasing Stint 1 pace. Preview Lap 14 vs Lap 18 rejoin spacing in the pit-window controls.",
      },
      {
        title: "3. Actual pit stop (Lap 14)",
        lap: 14,
        camMode: "3d",
        summary:
          "Mercedes fits Hard tyres on Lap 14, securing track position for the middle stint toward the win.",
      },
    ],
  },
  "2026_mexico_city": {
    brief:
      "At 2,285m elevation in Mexico City, Ferrari and Red Bull split compounds before two late Safety Cars create a 0.77s sprint to the checkered flag.",
    verdict:
      "Virtual-position tracking accounting for Leclerc's unserved +5s penalty alongside high-altitude Online ACI intervals backed Verstappen's Lap 27 Soft undercut.",
    steps: [
      {
        title: "1. Pre-stop virtual lead (Lap 24)",
        lap: 24,
        camMode: "chase",
        summary:
          "Leclerc holds track P1 with a pending +5s penalty, placing Verstappen in virtual contention right inside undercut range.",
      },
      {
        title: "2. Soft undercut execution (Lap 27)",
        lap: 27,
        camMode: "3d",
        summary:
          "Red Bull boxes Verstappen for Soft tyres on Lap 27 to seize net position as pit stops and penalties cycle.",
      },
      {
        title: "3. Late Safety Car sprint (Lap 44)",
        lap: 44,
        camMode: "3d",
        summary:
          "Late Safety Car deployment erases an 18s spread and triggers double-stacked stops before a 0.77s finish.",
      },
    ],
  },
};

export const GLOSSARY: GlossaryEntry[] = [
  {
    id: "gloss-strictly-causal",
    term: "Strictly causal",
    body: "Every forecast made at lap L uses only timestamps on or before lap L, with post-race stint lengths stripped at ingestion.",
  },
  {
    id: "gloss-pit-corrected",
    term: "Pit-corrected (Virtual Pos)",
    body: "Adds roughly one pit-lane loss (~22s) for cars that have not stopped yet plus any unserved FIA time penalties.",
  },
  {
    id: "gloss-deg-slope",
    term: "Tyre wear slope (Deg)",
    body: "Seconds lost per additional lap on current rubber after separating out the roughly 0.06 s/lap fuel-burn weight gain.",
  },
  {
    id: "gloss-aci-band",
    term: "H=+5 Pred (+-80% ACI)",
    body: "Clean-air lap time forecast five laps ahead paired with an Adaptive Conformal interval calibrated for ~80% coverage.",
  },
  {
    id: "gloss-pit-prob",
    term: "Box risk (Next-lap pit prob)",
    body: "Out-of-sample Platt-calibrated probability that a rival boxes on the next lap given tyre age, gaps, and field triggers.",
  },
  {
    id: "gloss-regret-pts",
    term: "Counterfactual regret",
    body: "Expected points lost compared to the best candidate pit lap under paired Common Random Numbers. Always simulated, never observed history.",
  },
  {
    id: "gloss-sc-rejected",
    term: "Rejected gates (DM1 and ML-4)",
    body: "Both traffic-delay GBDT (DM1, 2026 RMSE worse than DB0) and SC GBDT (ML-4, 2025/2026 LogLoss worse than SCB1) failed unseen holdouts so the promotion gate keeps simpler linear baselines.",
  },
];

export const LEARN_CHAPTERS: LearnChapter[] = [
  {
    id: "ch1-causal",
    title: "1. What strictly causal means (and how sports ML cheats)",
    plainLead:
      "If training rows include when a driver's stint eventually ends, a lap-10 model quietly peaks into the future.",
    plainBody:
      "A real pit wall at Lap 11 sees completed laps, pit-in/out crossings, and steward messages issued up to that second. It never sees how long a current stint will last.",
    f1Moment:
      "Raw OpenF1 stints files store lap_end only after the race finishes. Our Pydantic schema drops lap_end on read before any model runs.",
    engineerMath:
      "Cutoff invariant: every LapEvent, PitEvent, RaceControlEvent, and WeatherEvent satisfies ts <= T_cutoff(L). Regression tests mutate laps > L and assert bit-identical lap <= L forecasts.",
    naiveFailure:
      "Grouping by post-race stint IDs or filtering out late DNFs leaks future survival outcomes and fakes +0.3s to +0.8s of nonexistent edge.",
    proof86:
      "Enforced continuously in tests/test_causality.py and Databricks silver medallion transformations.",
  },
  {
    id: "ch2-pace",
    title: "2. Separating tyre wear from fuel burn and traffic (ML-1 + Online ACI)",
    plainLead:
      "Burning fuel makes every car roughly 0.06 s/lap faster, hiding rubber degradation underneath flat lap times.",
    plainBody:
      "When observed lap times stay flat over 15 laps, the tyres are actually wearing by +0.06 s/lap just to cancel lighter fuel weight. Our Kalman filter also isolates dirty air within 1.6s behind another car so traffic turbulence is not mistaken for bald tyres.",
    f1Moment:
      "In Bahrain 2025, Piastri cruises in clean air while Norris slices through midfield wakes. Separate pace and traffic states stop the filter from boxing Norris prematurely.",
    engineerMath:
      "y_t = alpha + beta*tyre_age - f_burn*lap_t + wake(gap) + eps_t; Hybrid ML-1 adds residual GBDT with horizon-scaled Online ACI intervals (0.439 CRPS in 2025, 0.723 in 2026 vs M1-v2).",
    naiveFailure:
      "Standalone tree models struggle when regulations or circuits change (e.g. unseen 2026 Madring lap times), whereas Bayesian priors extrapolate immediately.",
    proof86:
      "Evaluated across 46 unseen 2025 to 2026 races: ML-1 cuts CRPS by -0.036 (2025) and -0.028 (2026) with 87.3% and 81.0% 80% coverage.",
  },
  {
    id: "ch3-rivals",
    title: "3. Predicting 19 rival pit walls with calibrated probabilities (PM2)",
    plainLead:
      "Strategy is a multiplayer game: an uncalibrated tree model panics and predicts too many rivals pitting on the same lap.",
    plainBody:
      "Raw boosted trees often become overconfident on rare 3% pit-stop events. Out-of-fold Platt scaling shrinks those logits back into true calibrated odds before 20-car Monte Carlo rollouts begin.",
    f1Moment:
      "When rival box probabilities run 1.25x too hot, simulated midfield cars pit prematurely and warp the rejoin traffic window.",
    engineerMath:
      "p_cal = sigmoid(a * logit(p_gbdt) + b) fit strictly out-of-fold across grouped races; pure Rust evaluates exported PM2/CM1/OM1/DB0/SCB1 trees directly inside WASM.",
    naiveFailure:
      "Evaluating calibration on the same races used to fit tree splits produces inflated reliability curves that fail on unseen seasons.",
    proof86:
      "PM2 holds out-of-sample PR-AUC at 0.129 (4.35x base in 2025) and 0.113 (3.37x base in 2026).",
  },
  {
    id: "ch4-negative",
    title: "4. Keeping honest negative gates (why DM1 and ML-4 stay rejected)",
    plainLead:
      "Shipping a simpler model when a complex GBDT loses out-of-sample is real engineering discipline.",
    plainBody:
      "We tested higher-capacity gradient boosted trees for both traffic-delay seconds (DM1) and 5-lap Safety Car probability (ML-4). Both looked better on 2023-2024 training folds and lost on unseen 2025/2026 metrics, so the Databricks promotion gate rejects them automatically.",
    f1Moment:
      "Keeping DB0 linear traffic delay and SCB1 regularized Safety Car priors protects live 20-car strategy rollouts from overfit incident noise.",
    engineerMath:
      "2026 DM1 RMSE (+0.1184s worse than DB0, despite lower MAE 1.012s vs 1.040s) and ML-4 LogLoss (0.303 vs 0.268 in 2025; 0.235 vs 0.203 in 2026) trigger automatic rejection in promotion_gate.py.",
    naiveFailure:
      "Tweaking hyperparameters until holdout tables look good contaminates the unseen split and creates brittle race-day recommendations.",
    proof86: "Verified locally and in CI via pytest and mlops/databricks/src/promotion_gate.py.",
  },
  {
    id: "ch5-sim20",
    title: "5. Counterfactual CRN rollouts in Rust and WebAssembly",
    plainLead:
      "To compare boxing Lap 12 vs Lap 14 fairly, both futures must face the exact same random Safety Cars and lap shocks.",
    plainBody:
      "Independent simulations drown subtle 2-point strategy edges inside random Safety Car noise. Common Random Numbers (CRN) share identical synthetic futures across candidate laps, compiled to Rust/WASM so your browser sweeps hundreds of rollouts locally.",
    f1Moment:
      "A hard visual boundary separates scored ex-ante historical predictions (red border) from simulated what-if rollouts (blue dashed border).",
    engineerMath:
      "Var(Pts(L14) - Pts(L12) | shared seedbank) drops 3x to 5x vs independent runs; pure Rust PyO3 and wasm-bindgen share ChaCha8 RNG and enforce FIA dry 2-compound +30s rules.",
    naiveFailure:
      "Blending counterfactual curves with observed telemetry misleads viewers into treating simulated outcomes as ground truth.",
    proof86:
      "Python-Rust distributional and trained-tree parity verified within 1e-6 tree prediction tolerance in tests/test_rust_parity.py.",
  },
];
