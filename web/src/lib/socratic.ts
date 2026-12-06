export type EntryLens = "ds_ml" | "f1_strategy" | "mlops" | "simulation";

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
    topicSlug: "labs/orbital-mechanics",
    label: "Nonlinear Orbital EKF & Joseph Covariance Calibration",
    whyVisit:
      "Compare linear Bayesian Kalman pace filtering (M1-v2) against nonlinear gravity-gradient EKF tracking through rotating-Earth horizon blackouts.",
    url: "https://github.com/mattpjohnston/space-physics-lab/blob/main/exhibits/01-orbital-mechanics-lab.md",
  },
  {
    targetProject: "space-physics-lab",
    topicSlug: "curriculum-roadmap",
    label: "Principia Observatory Curriculum & Space ML Roadmap",
    whyVisit:
      "Follow planned Labs 2 to 8 covering JWST Bayesian spectra, lunar geospatial computer vision, and simulation-based inference.",
    url: "https://github.com/users/mattpjohnston/projects/1",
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
    title: "2025 Bahrain GP (Lap 11): Undercut into midfield traffic",
    frozenLap: 11,
    prompt:
      "Piastri leads Russell by +3.9s on aging Softs while Norris sits P14 after clearing his +5s penalty on Lap 10. Box Piastri immediately or hold for the Lap 14 window?",
    options: [
      {
        id: "box-l11",
        label: "Box now on Lap 11 (early cover)",
        summary: "Rejoins inside dense midfield DRS trains where traffic delays pile up.",
      },
      {
        id: "box-l14",
        label: "Extend to Lap 14 (Medium switch)",
        summary: "Absorbs three extra laps of wear to rejoin clear of the thickest midfield pack.",
      },
      {
        id: "stay-long",
        label: "Run long past Lap 18",
        summary: "Risks a rival undercut on fresh Mediums as Soft grip drops off.",
      },
    ],
    recommendedId: "box-l14",
    crnVerdict:
      "Coupled Sim20 counterfactuals (600 paired CRN rollouts) project Lap 14 optimal at 22.06 E[pts] in Python (21.92 E[pts] at Lap 15 in Rust+ML), beating early Lap 11 traffic.",
    actualOutcome:
      "McLaren boxed Piastri on Lap 14 from Softs to Mediums and controlled the race through the Lap 32 Safety Car to win.",
    socraticQuestion:
      "Why can pitting three laps later improve net finishing position even though your current Soft tyres are degrading every lap?",
  },
  {
    id: "silverstone-2025-l39",
    raceKey: "2025_silverstone",
    title: "2025 British GP (Lap 39): Drying crossover knife-edge",
    frozenLap: 39,
    prompt:
      "Silverstone is drying after rain. Piastri leads on the road with an unserved +10s penalty, making Norris virtual leader. When do you switch Norris from Intermediates to Medium slicks?",
    options: [
      {
        id: "slick-l39",
        label: "Pit Lap 40 early onto slicks",
        summary: "Gambles on a dry racing line before damp sectors finish clearing.",
      },
      {
        id: "slick-l41-l44",
        label: "Wait for the Lap 44 slick switch",
        summary: "Protects virtual lead while track pace crosses the wet-to-dry parity point.",
      },
      {
        id: "stay-inters",
        label: "Stay on Intermediates to Lap 48+",
        summary: "Gives away roughly 1.5 to 2.5 s/lap once the dry line warms up.",
      },
    ],
    recommendedId: "slick-l41-l44",
    crnVerdict:
      "With the completed early Safety Car cleared properly in timeline state, counterfactual rollouts peak at Lap 44 (24.96 E[pts]) on the wet-to-dry crossover window.",
    actualOutcome:
      "McLaren boxed Norris on Lap 44 while Piastri served his +10s penalty, emerging clean P1 to win the British GP.",
    socraticQuestion:
      "Why did mistaking an already-ended Safety Car or resetting tyre age blindly shift the optimal crossover lap by 3 laps?",
  },
  {
    id: "madring-2026-l11",
    raceKey: "2026_madring",
    title: "2026 Madrid GP (Lap 11): Unseen circuit under 2026 rules",
    frozenLap: 11,
    prompt:
      "New 2026 car regulations on an unseen Madrid street circuit. Antonelli runs P2 on Mediums. How do you handle model uncertainty between Lap 14 and Lap 18?",
    options: [
      {
        id: "box-l14",
        label: "Box Lap 14 from Medium to Hard",
        summary: "Locks in clean air track position with a forgiving +3.7s traffic gap.",
      },
      {
        id: "pure-gbdt",
        label: "Trust a black-box tree without priors",
        summary: "Ignores Friday practice priors and teammate pooling on unseen tarmac.",
      },
      {
        id: "wait-l22",
        label: "Delay past Lap 22",
        summary: "Exposes P2 to early Hard undercuts as 2026 energy deployment shifts stint pace.",
      },
    ],
    recommendedId: "box-l14",
    crnVerdict:
      "Hybrid M1-v2 plus residual GBDT and Online ACI adapted immediately from practice priors, backing the Lap 14 Hard switch under 2026 rules.",
    actualOutcome:
      "Mercedes switched Antonelli from Medium to Hard on Lap 14, holding clean air track position toward victory.",
    socraticQuestion:
      "Why does a hierarchical physics prior plus ML residual adapt cleanly to an unseen 2026 circuit where a standalone tree fails?",
  },
  {
    id: "mexico-2026-l24",
    raceKey: "2026_mexico_city",
    title: "2026 Mexico City GP (Lap 24): Altitude undercut and penalty math",
    frozenLap: 24,
    prompt:
      "At 2,285m elevation, Leclerc leads on track but holds an unserved +5s penalty. Verstappen trails on Mediums on the undercut edge. What is the play?",
    options: [
      {
        id: "soft-l27",
        label: "Execute Soft undercut (Lap 27)",
        summary: "Uses virtual P1 gap and fresh-tyre delta despite midfield traffic risk.",
      },
      {
        id: "ignore-penalty",
        label: "Race on raw track gap only",
        summary: "Ignores virtual order and lets Ferrari control the undercut window.",
      },
      {
        id: "one-stop-hold",
        label: "Hold Mediums past Lap 38",
        summary: "Depends on a late Safety Car despite thin-air brake and tyre wear.",
      },
    ],
    recommendedId: "soft-l27",
    crnVerdict:
      "Virtual-position accounting (+5s penalty) plus high-altitude pace forecasts supported the Lap 27 Soft undercut.",
    actualOutcome:
      "Red Bull switched Verstappen to Softs on Lap 27 before two late Safety Cars set up a 0.77s finish.",
    socraticQuestion:
      "How does pit-corrected virtual position change undercut strategy when the car ahead carries an unserved +5s or +10s penalty?",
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
