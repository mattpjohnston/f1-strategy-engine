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

export const RACE_STORIES: Record<string, RaceStory> = {
  "2025_sakhir": {
    brief:
      "Oscar Piastri leads Bahrain cleanly on aging Soft tyres while Lando Norris sits P14 after serving a +5s false-start penalty. The strategy decision: box early into midfield traffic or run longer toward Lap 14?",
    verdict:
      "Real-time pace tracking caught Norris's Lap 10 stop and penalty clearance before his out-lap ended, while 20-car strategy rollouts ranked Lap 14 top (22.06 expected points) ahead of Lap 15 (21.92 expected points).",
    steps: [
      {
        title: "1. Pre-window setup (Lap 11)",
        lap: 11,
        camMode: "3d",
        summary:
          "Piastri leads Russell by +3.9s. Norris (#4) runs P14 after clearing his +5s penalty; the blue ghost shows where Piastri emerges if pitted now.",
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
      "Counterfactual rollouts peak at Lap 44 (24.96 expected points), matching McLaren's race-winning switch onto Medium slicks as Piastri serves his penalty.",
    steps: [
      {
        title: "1. Wet neutralisation (Lap 18)",
        lap: 18,
        camMode: "3d",
        summary:
          "A wet-weather Safety Car bunches the pack and widens lap-time uncertainty intervals automatically for changing grip.",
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
      "A 2026 regulation car runs on an unseen Madrid street circuit (Madring) with zero prior race history. Forecasts start from Friday practice priors and adapt lap by lap.",
    verdict:
      "Even with zero prior race laps on Madring tarmac, Bayesian pace adaptation calibrated uncertainty bands across clean laps to back a Lap 14 switch to Hard tyres.",
    steps: [
      {
        title: "1. Cold start from practice priors (Lap 5)",
        lap: 5,
        camMode: "3d",
        summary:
          "Teammate pooling borrows early tyre-wear slopes during Stint 1 while 80% uncertainty bands remain appropriately wide.",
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
      "Virtual-position tracking accounting for Leclerc's unserved +5s penalty alongside high-altitude uncertainty bands backed Verstappen's Lap 27 Soft undercut.",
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
    id: "gloss-no-leakage",
    term: "Time-cutoff rule",
    body: "A forecast made on Lap L only ever sees lap times, stops, and stewards messages recorded up to that exact moment, never future stint lengths.",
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
    term: "H+5 forecast interval",
    body: "Expected clean-air lap time five laps ahead paired with an 80% uncertainty range calibrated dynamically to recent errors.",
  },
  {
    id: "gloss-pit-prob",
    term: "Pit Risk (Next-lap prob)",
    body: "Calibrated probability that a rival pits on the next lap based on tyre age, track gaps, and strategic pressure.",
  },
  {
    id: "gloss-regret-pts",
    term: "Counterfactual edge",
    body: "Simulated expected points difference between candidate pit laps tested under identical Safety Car draws.",
  },
  {
    id: "gloss-sc-rejected",
    term: "Out-of-sample rejections",
    body: "Complex tree models for traffic delay and Safety Car risk improved training fit but lost on unseen 2025/2026 races, so simpler linear baselines remain active.",
  },
];
