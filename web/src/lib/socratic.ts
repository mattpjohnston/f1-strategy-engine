export type EntryLens = "ds_ml" | "simulation" | "mlops";

export interface AuthoritativeSource {
  readonly title: string;
  readonly authorOrOrg: string;
  readonly url: string;
  readonly kind: "textbook" | "course" | "handbook" | "docs";
}

export interface CrossLabLink {
  readonly targetProject: "f1-strategy-lab" | "space-physics-lab";
  readonly topicSlug: string;
  readonly label: string;
  readonly whyVisit: string;
  readonly url: string;
}

export interface SubskillProgress {
  readonly subskillId: string;
  readonly label: string;
  readonly level: number;
  readonly lens: EntryLens;
  readonly misconceptions?: readonly string[];
}

export interface SocraticContextPacket {
  readonly labId: string;
  readonly missionId: string;
  readonly activeLens: EntryLens;
  readonly productiveFailureCommitted: boolean;
  readonly learnerPrediction: Readonly<Record<string, number | string>>;
  readonly simulationState: Readonly<Record<string, number | string>>;
  readonly groundTruth: Readonly<Record<string, number | string>>;
  readonly subskills: readonly SubskillProgress[];
  readonly sources: readonly AuthoritativeSource[];
  readonly crossLabLinks: readonly CrossLabLink[];
  readonly promptQuestion: string;
}

export interface PitWallOption {
  readonly id: string;
  readonly label: string;
  readonly summary: string;
}

export interface PitWallScenario {
  readonly id: string;
  readonly raceKey: string;
  readonly title: string;
  readonly frozenLap: number;
  readonly prompt: string;
  readonly options: readonly PitWallOption[];
  readonly recommendedId: string;
  readonly crnVerdict: string;
  readonly actualOutcome: string;
  readonly socraticQuestion: string;
}

export const F1_SOURCES: readonly AuthoritativeSource[] = [
  {
    title: "An Introduction to Statistical Learning with Applications in Python (ISLP)",
    authorOrOrg: "James, Witten, Hastie, Tibshirani & Taylor",
    url: "https://www.statlearning.com/",
    kind: "textbook",
  },
  {
    title: "Causal Inference: What If",
    authorOrOrg: "Miguel Hernan & James Robins",
    url: "https://www.hsph.harvard.edu/miguel-hernan/causal-inference-book/",
    kind: "textbook",
  },
  {
    title: "Statistical Rethinking",
    authorOrOrg: "Richard McElreath",
    url: "https://xcelab.net/rm/statistical-rethinking/",
    kind: "textbook",
  },
  {
    title: "Designing Machine Learning Systems",
    authorOrOrg: "Chip Huyen",
    url: "https://huyenchip.com/books/",
    kind: "textbook",
  },
  {
    title: "Kaggle Learn Micro-Courses (Data Leakage, Feature Engineering, Time Series)",
    authorOrOrg: "Kaggle",
    url: "https://www.kaggle.com/learn",
    kind: "course",
  },
  {
    title: "Databricks Unity Catalog, MLflow & Asset Bundles Documentation",
    authorOrOrg: "Databricks",
    url: "https://docs.databricks.com/",
    kind: "docs",
  },
];

export const F1_CROSS_LAB_LINKS: readonly CrossLabLink[] = [
  {
    targetProject: "space-physics-lab",
    topicSlug: "lab-01-orbits-ekf",
    label: "Nonlinear Orbital EKF & Joseph Covariance Calibration",
    whyVisit:
      "Compare F1's linear Bayesian Kalman pace filter (M1-v2) against nonlinear gravity-gradient EKF tracking on polar radar pings.",
    url: "https://github.com/mattpjohnston/space-physics-lab#lab-1",
  },
  {
    targetProject: "space-physics-lab",
    topicSlug: "lab-02-alien-sky-sbi",
    label: "JWST Simulation-Based Inference & SBC Rank Calibration",
    whyVisit:
      "Compare F1's Online ACI + OOF Platt calibration against Normalizing Flow Bayesian posteriors on real JWST spectra.",
    url: "https://github.com/mattpjohnston/space-physics-lab/blob/main/exhibits/02-alien-sky-lab.md",
  },
  {
    targetProject: "space-physics-lab",
    topicSlug: "lab-03-moon-mars-geology",
    label: "Lunar & Martian Geospatial Vision (NASA PDS / ESA PSA)",
    whyVisit:
      "F1 covers tabular/time-series ML; hop to Space Lab 3 for CNN/UNet terrain hazard segmentation and VLM hallucination checks.",
    url: "https://github.com/mattpjohnston/space-physics-lab/blob/main/exhibits/03-living-moon-mars-geology.md",
  },
];

export const KAGGLE_LEARN_BY_CHAPTER: Readonly<Record<string, { label: string; url: string }>> = {
  "ch1-causal": {
    label: "Kaggle Learn: Data Leakage (Intermediate ML)",
    url: "https://www.kaggle.com/code/alexisbcook/data-leakage",
  },
  "ch2-pace": {
    label: "Kaggle Learn: Feature Engineering",
    url: "https://www.kaggle.com/learn/feature-engineering",
  },
  "ch3-rivals": {
    label: "Kaggle Learn: Intermediate Machine Learning",
    url: "https://www.kaggle.com/learn/intermediate-machine-learning",
  },
  "ch4-negative": {
    label: "Kaggle Learn: Cross-Validation & Model Selection",
    url: "https://www.kaggle.com/code/alexisbcook/cross-validation",
  },
  "ch5-sim20": {
    label: "Kaggle Learn: Intro to Game AI and Reinforcement Learning",
    url: "https://www.kaggle.com/learn/intro-to-game-ai-and-reinforcement-learning",
  },
};

export const PIT_WALL_SCENARIOS: readonly PitWallScenario[] = [
  {
    id: "sakhir-2025-l11",
    raceKey: "2025_sakhir",
    title: "2025 Bahrain GP (Lap 11) — Undercut into Midfield Traffic",
    frozenLap: 11,
    prompt:
      "Piastri leads Russell by +3.9s on aging Softs while Norris sits P14 after clearing his +5s penalty on Lap 10. Box Piastri immediately or hold for the L14 window?",
    options: [
      {
        id: "box-l11",
        label: "Box now on L11 (early cover)",
        summary: "Rejoins directly inside dense midfield DRS trains (+traffic delay).",
      },
      {
        id: "box-l14",
        label: "Extend to L14 (Medium switch)",
        summary: "Absorbs 3 laps of mild deg to rejoin ahead of the thickest pack.",
      },
      {
        id: "stay-long",
        label: "Run long past L18",
        summary: "Risks rival undercut on fresh Mediums while Softs lose thermal grip.",
      },
    ],
    recommendedId: "box-l14",
    crnVerdict:
      "Coupled Sim20 (600 CRN rollouts) ranked Lap 14 optimal at 22.52 E[pts], beating L11 traffic rejoin and late undercut exposure.",
    actualOutcome:
      "McLaren boxed Piastri on Lap 14 from Softs to Mediums, controlling the race through the Lap 32 Safety Car to win.",
    socraticQuestion:
      "Why can pitting 3 laps *later* improve net finishing position even though your current Soft tyres are degrading every lap?",
  },
  {
    id: "silverstone-2025-l39",
    raceKey: "2025_silverstone",
    title: "2025 British GP (Lap 39) — Drying Crossover Knife-Edge",
    frozenLap: 39,
    prompt:
      "Silverstone is drying after rain. Piastri leads on the road with an unserved +10s penalty, making Norris P1 virtually. When do you switch Norris from Intermediates to Medium slicks?",
    options: [
      {
        id: "slick-l39",
        label: "Pit L39 early onto slicks",
        summary: "Gambles on dry racing line before damp corners clear.",
      },
      {
        id: "slick-l41-l44",
        label: "Wait for L41-L44 crossover",
        summary: "Protects virtual lead while track crosses the wet-to-dry parity point.",
      },
      {
        id: "stay-inters",
        label: "Stay on Intermediates to L48+",
        summary: "Cedes ~1.5-2.5 s/lap once dry line warms up.",
      },
    ],
    recommendedId: "slick-l41-l44",
    crnVerdict:
      "Wet-to-dry crossover anchoring produced an inverted-U regret curve peaking at 24.81 E[pts] across the late L41-L44 slick window.",
    actualOutcome:
      "McLaren boxed Norris on Lap 44 while Piastri served his +10s penalty, emerging clean P1 to win the British GP.",
    socraticQuestion:
      "Why did resetting tyre age blindly on a drying track mispredict the crossover lap compared with anchoring prior rainy seasons?",
  },
  {
    id: "madring-2026-l11",
    raceKey: "2026_madring",
    title: "2026 Madrid GP (Lap 11) — Zero-History Regulation Shift",
    frozenLap: 11,
    prompt:
      "Brand-new 2026 power/aero car on an unseen Madrid street circuit. Antonelli runs P2 on Mediums. How do you manage uncertainty when choosing between L14 and L18?",
    options: [
      {
        id: "box-l14",
        label: "Box L14 Medium -> Hard",
        summary: "Locks in clean air track position with forgiving +3.7s traffic window.",
      },
      {
        id: "pure-gbdt",
        label: "Trust a black-box GBDT without priors",
        summary: "Ignores Friday practice priors and teammate pooling on unseen tarmac.",
      },
      {
        id: "wait-l22",
        label: "Delay past L22",
        summary: "Exposes P2 to early Hard undercut as 2026 energy harvesting shifts pace.",
      },
    ],
    recommendedId: "box-l14",
    crnVerdict:
      "Hybrid M1-v2 + residual GBDT + Online ACI held 0.635 s H+5 MAE and 86.4% empirical coverage on unseen Madring, validating the L14 Hard switch.",
    actualOutcome:
      "Mercedes switched Antonelli from Medium to Hard on Lap 14, locking in track position toward victory.",
    socraticQuestion:
      "Why does Hybrid (Bayesian physics prior + ML residual) extrapolate cleanly to a brand-new 2026 circuit where a standalone tree model fails?",
  },
  {
    id: "mexico-2026-l24",
    raceKey: "2026_mexico_city",
    title: "2026 Mexico City GP (Lap 24) — Thin-Air Undercut & Penalty Math",
    frozenLap: 24,
    prompt:
      "At 2,285m altitude, Leclerc leads on road but carries a pending +5s penalty. Verstappen trails on Mediums right on the undercut threshold. What is the play?",
    options: [
      {
        id: "soft-l27",
        label: "Execute aggressive Soft undercut (L27)",
        summary: "Exploits virtual P1 gap and fresh-tyre delta despite midfield traffic.",
      },
      {
        id: "ignore-penalty",
        label: "Race strictly on road gap (ignore +5s)",
        summary: "Underestimates virtual position and lets Ferrari dictate pit timing.",
      },
      {
        id: "one-stop-hold",
        label: "Hold Mediums past L38",
        summary: "Relies on a guaranteed Safety Car despite thin-air brake/tyre sensitivity.",
      },
    ],
    recommendedId: "soft-l27",
    crnVerdict:
      "Virtual-position accounting (+5s penalty) plus high-altitude pace forecasts (0.192 s MAE, 100% 80% ACI coverage) backed the aggressive L27 undercut.",
    actualOutcome:
      "Red Bull switched Verstappen to Softs on L27 before two late Safety Cars compressed the field into a 0.77s sprint finish.",
    socraticQuestion:
      "How does Pit-Corrected Virtual Position change your undercut calculus when a rival ahead holds an unserved +5s or +10s FIA penalty?",
  },
];

function formatKv(values: Readonly<Record<string, number | string>>): string[] {
  const entries = Object.entries(values);
  if (entries.length === 0) return ["- _(none)_"];
  return entries.map(([k, v]) => `- \`${k}\`: \`${v}\``);
}

export function exportSocraticMarkdown(packet: SocraticContextPacket): string {
  const lines = [
    `### Socratic Context Packet - ${packet.labId} / ${packet.missionId}`,
    `- **Active lens:** \`${packet.activeLens}\``,
    `- **Productive failure committed:** \`${packet.productiveFailureCommitted}\``,
    "",
    "**Learner Prediction:**",
    ...formatKv(packet.learnerPrediction),
    "",
    "**Simulation State:**",
    ...formatKv(packet.simulationState),
    "",
  ];

  if (packet.productiveFailureCommitted) {
    lines.push("**Ground Truth:**", ...formatKv(packet.groundTruth), "");
  } else {
    lines.push(
      "**Ground Truth:**",
      "- _[LOCKED until learner commits a decision - Productive Failure gate]_",
      "",
    );
  }

  if (packet.subskills.length > 0) {
    lines.push("**Subskill Mastery (0-5):**");
    for (const s of packet.subskills) {
      const notes =
        s.misconceptions && s.misconceptions.length > 0
          ? ` | notes: ${s.misconceptions.join(", ")}`
          : "";
      lines.push(`- \`${s.subskillId}\` [${s.lens}] ${s.label}: **${s.level}/5**${notes}`);
    }
    lines.push("");
  }

  if (packet.sources.length > 0) {
    lines.push("**Authoritative Sources:**");
    for (const src of packet.sources) {
      lines.push(`- ${src.title} (${src.authorOrOrg}) - ${src.url}`);
    }
    lines.push("");
  }

  if (packet.crossLabLinks.length > 0) {
    lines.push("**Cross-Lab Bridges (Related First-Principles Topics):**");
    for (const link of packet.crossLabLinks) {
      lines.push(
        `- \`${link.targetProject}\` / \`${link.topicSlug}\` - ${link.label}: ${link.whyVisit} (${link.url})`,
      );
    }
    lines.push("");
  }

  lines.push("**Opening Socratic Prompt:**", packet.promptQuestion);
  return lines.join("\n");
}
