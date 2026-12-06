import * as stylex from "@stylexjs/stylex";
import { Link } from "@tanstack/solid-router";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { LEARN_CHAPTERS } from "../data/stories";
import { createLocalProgressStore, type ProgressSnapshotV1 } from "../lib/progressStore";
import {
  F1_CROSS_LAB_LINKS,
  F1_SOURCES,
  KAGGLE_LEARN_BY_CHAPTER,
  PIT_WALL_SCENARIOS,
  exportSocraticMarkdown,
} from "../lib/socratic";
import { tokens } from "../styles/tokens.stylex";
import type {
  BenchmarkManifestBundle,
  CaseStudyAuditBundle,
  DryCompound,
  PitWindowRegretCurve,
} from "../types";
import type { WasmSweepError, WasmSweepRequest, WasmSweepResponse } from "../workers/sim.worker";

export interface PitStrategyLabProps {
  activeBundle?: CaseStudyAuditBundle | null;
  manifest?: BenchmarkManifestBundle | null;
  onSelectRaceSlug?: (slug: string) => void;
}

const progressStore = createLocalProgressStore();

const GLOSSARY_TERMS = [
  {
    id: "pop-causal",
    term: "Strictly causal",
    summary:
      "Every prediction at lap L only reads timestamps on or before lap L. Future stint end laps are stripped at file load.",
  },
  {
    id: "pop-undercut",
    term: "Undercut",
    summary:
      "Pitting earlier than a rival onto faster fresh tyres so one rapid out-lap overturns the track gap while they stay on worn rubber.",
  },
  {
    id: "pop-crps",
    term: "CRPS",
    summary:
      "Continuous Ranked Probability Score evaluates both the center prediction and spread calibration of a full distribution.",
  },
  {
    id: "pop-aci",
    term: "Online ACI",
    summary:
      "Adaptive Conformal Inference adjusts lower and upper error quantile margins lap by lap to target 80% coverage.",
  },
  {
    id: "pop-crn",
    term: "Common Random Numbers",
    summary:
      "Replaying candidate pit strategies against the exact same synthetic future shocks cuts comparison noise by 3x to 5x.",
  },
  {
    id: "pop-gate",
    term: "Promotion gate",
    summary:
      "An automated out-of-sample check in Databricks MLflow that blocks any model failing unseen 2025 or 2026 benchmarks.",
  },
] as const;

const CHAPTER_CHECKS: Record<
  string,
  {
    prompt: string;
    options: { id: string; label: string; correct: boolean }[];
    why: string;
  }
> = {
  "ch1-causal": {
    prompt: "Checkpoint: Why does stints.lap_end ruin live pit-wall deployment?",
    options: [
      {
        id: "future",
        label: "It reveals how long the driver will stay out before that lap happens.",
        correct: true,
      },
      {
        id: "units",
        label: "It mixes milliseconds with seconds during tyre encoding.",
        correct: false,
      },
    ],
    why: "A Lap 11 decision engine cannot see whether the driver later pits on Lap 14 or Lap 26.",
  },
  "ch2-pace": {
    prompt:
      "Checkpoint: Lap times sit flat (0.00 s/lap) over 15 laps while fuel burn speeds the car by 0.06 s/lap. What is rubber wear doing?",
    options: [
      {
        id: "offsetting",
        label: "Tyres are losing +0.06 s/lap, masked lap-for-lap by lighter fuel.",
        correct: true,
      },
      {
        id: "zero",
        label: "Rubber wear is zero because raw lap time stayed flat.",
        correct: false,
      },
    ],
    why: "Net lap slope equals true tyre degradation minus fuel-burn weight improvement.",
  },
  "ch3-rivals": {
    prompt: "Checkpoint: What happens in Sim20 when uncalibrated GBDT pit odds run 1.25x too high?",
    options: [
      {
        id: "stampede",
        label: "Simulated midfield rivals pit prematurely, distorting rejoin traffic.",
        correct: true,
      },
      {
        id: "laptime",
        label: "Fuel burn coefficients reverse direction during Safety Cars.",
        correct: false,
      },
    ],
    why: "Overconfident rival box hazards trigger false midfield pit waves that warp traffic calculations.",
  },
  "ch4-negative": {
    prompt: "Checkpoint: Why keep DM1 and ML-4 rejected instead of tuning depth on 2026 holdouts?",
    options: [
      {
        id: "leaktest",
        label: "Tuning against the holdout leaks evaluation data into model selection.",
        correct: true,
      },
      {
        id: "speed",
        label: "Trees cannot be serialized to Rust WebAssembly.",
        correct: false,
      },
    ],
    why: "True generalization requires trusting a strict promotion gate even when it rejects a flagship model.",
  },
  "ch5-sim20": {
    prompt: "Checkpoint: Why evaluate Lap 12 vs Lap 14 under Common Random Numbers (CRN)?",
    options: [
      {
        id: "variance",
        label: "Paired Safety Car and noise shocks cancel out, exposing net strategic delta.",
        correct: true,
      },
      {
        id: "deterministic",
        label: "Formula 1 race outcomes contain zero random variance.",
        correct: false,
      },
    ],
    why: "Subtracting paired synthetic futures focuses the Monte Carlo budget purely on decision differences.",
  },
};

const s = stylex.create({
  section: {
    maxWidth: "1220px",
    margin: "0 auto",
    padding: "36px 28px 84px",
    display: "flex",
    flexDirection: "column",
    gap: "36px",
    "@media (max-width: 720px)": {
      padding: "24px 16px 60px",
      gap: "24px",
    },
  },
  header: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "flex-end",
    gap: "16px",
    paddingBottom: "20px",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
  },
  h1: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "clamp(2.1rem, 3.8vw, 3.1rem)",
    fontWeight: 700,
    letterSpacing: "-0.02em",
    lineHeight: 1.0,
    color: tokens.textPrimary,
  },
  sub: {
    margin: "8px 0 0",
    fontSize: "15.5px",
    lineHeight: 1.6,
    maxWidth: "60ch",
    color: tokens.textMuted,
  },
  actionsRow: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
  },
  depthSwitch: {
    display: "inline-flex",
    padding: "2px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgElevated,
    gap: "2px",
  },
  depthBtn: {
    borderWidth: 0,
    borderRadius: "999px",
    padding: "5px 11px",
    fontSize: "12px",
    fontWeight: 600,
    backgroundColor: "transparent",
    color: tokens.textMuted,
    cursor: "pointer",
  },
  depthBtnActive: {
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
  },
  toggleBtn: {
    padding: "7px 14px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
    fontSize: "12.5px",
    fontWeight: 600,
    cursor: "pointer",
    textDecoration: "none",
  },
  accentBtn: {
    padding: "7px 14px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.accentBlue,
    backgroundColor: tokens.wallSimBg,
    color: tokens.textPrimary,
    fontSize: "12.5px",
    fontWeight: 600,
    cursor: "pointer",
  },
  glossaryBar: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
  },
  glossaryBtn: {
    padding: "4px 10px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "dashed",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    color: tokens.accentCyan,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  popoverBox: {
    maxWidth: "340px",
    padding: "14px 16px",
    borderRadius: "10px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.accentBlue,
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
    boxShadow: "0 12px 32px rgba(0, 0, 0, 0.22)",
    fontSize: "13.5px",
    lineHeight: 1.55,
  },
  cardPanel: {
    padding: "20px",
    borderRadius: "10px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexDirection: "column",
    gap: "14px",
  },
  scenarioHead: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: "12px",
  },
  pillRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "6px",
  },
  pillBtn: {
    padding: "5px 11px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    color: tokens.textMuted,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  pillBtnActive: {
    borderColor: tokens.accentBlue,
    backgroundColor: tokens.wallSimBg,
    color: tokens.textPrimary,
  },
  optionsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
    gap: "10px",
  },
  optionCard: {
    textAlign: "left",
    padding: "13px 15px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    color: tokens.textPrimary,
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    gap: "5px",
  },
  optionCardSelected: {
    borderColor: tokens.accentCyan,
    backgroundColor: tokens.bgElevated,
  },
  verdictStrip: {
    padding: "14px 16px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgPanel,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    fontSize: "14px",
    lineHeight: 1.55,
  },
  wasmStrip: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))",
    gap: "8px",
    marginTop: "6px",
  },
  wasmCell: {
    padding: "7px 10px",
    borderRadius: "6px",
    backgroundColor: tokens.bgSurface,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    fontFamily: "var(--font-mono)",
    fontVariantNumeric: "tabular-nums",
    fontSize: "12.5px",
  },
  chapterRow: {
    padding: "24px 0",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    display: "grid",
    gridTemplateColumns: "1.15fr 0.85fr",
    gap: "28px",
    alignItems: "start",
    "@media (max-width: 900px)": {
      gridTemplateColumns: "1fr",
    },
  },
  proseCol: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  visualCol: {
    padding: "16px",
    borderRadius: "10px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  chapterTitle: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "clamp(1.45rem, 2.3vw, 1.9rem)",
    fontWeight: 700,
    lineHeight: 1.15,
    color: tokens.textPrimary,
  },
  leadText: {
    margin: 0,
    fontSize: "15.5px",
    lineHeight: 1.58,
    color: tokens.textPrimary,
  },
  mutedText: {
    margin: 0,
    fontSize: "13.5px",
    lineHeight: 1.55,
    color: tokens.textMuted,
  },
  formulaBox: {
    margin: 0,
    padding: "10px 12px",
    borderLeftWidth: "3px",
    borderLeftStyle: "solid",
    borderLeftColor: tokens.accentBlue,
    backgroundColor: tokens.bgElevated,
    fontFamily: "var(--font-mono)",
    fontSize: "12px",
    lineHeight: 1.5,
    color: tokens.textPrimary,
    whiteSpace: "pre-wrap",
  },
  checkBox: {
    padding: "12px 14px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  choiceBtn: {
    textAlign: "left",
    padding: "9px 12px",
    borderRadius: "6px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgPanel,
    color: tokens.textPrimary,
    fontSize: "13px",
    cursor: "pointer",
  },
  choiceCorrect: {
    borderColor: tokens.accentGreen,
    color: tokens.accentGreen,
  },
  choiceWrong: {
    borderColor: tokens.accentRed,
    color: tokens.accentRed,
  },
  linkRow: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
    fontSize: "13px",
  },
  extLink: {
    color: tokens.accentBlue,
    textDecoration: "none",
    fontWeight: 600,
  },
  bridgesRow: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
    gap: "20px",
  },
  dialogDrawer: {
    margin: "0 0 0 auto",
    width: "min(440px, 92vw)",
    maxWidth: "none",
    height: "100dvh",
    maxHeight: "none",
    padding: "22px",
    borderWidth: "0 0 0 1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgCanvas,
    color: tokens.textPrimary,
  },
  barTrack: {
    height: "5px",
    borderRadius: "999px",
    backgroundColor: tokens.borderStrong,
    overflow: "hidden",
    marginTop: "6px",
  },
  barFill: {
    height: "100%",
    backgroundColor: tokens.accentCyan,
  },
});

export function PitStrategyLab(props: PitStrategyLabProps) {
  let drawerEl: HTMLDialogElement | undefined;
  let workerRef: Worker | null = null;
  let workerSeq = 0;

  const [depthMode, setDepthMode] = createSignal<"plain" | "engineer">("plain");
  const [activeScenarioId, setActiveScenarioId] = createSignal(PIT_WALL_SCENARIOS[0].id);
  const [decisions, setDecisions] = createSignal<Record<string, string>>({});
  const [copiedMsg, setCopiedMsg] = createSignal(false);

  // Interactive chapter experiment signals
  const [leakageOn, setLeakageOn] = createSignal(false);
  const [fuelBurnSPerLap, setFuelBurnSPerLap] = createSignal(0.06);
  const [observedSlopeSPerLap, setObservedSlopeSPerLap] = createSignal(0.0);
  const [plattCalibrated, setPlattCalibrated] = createSignal(true);
  const [scSplitView, setScSplitView] = createSignal<"unseen" | "train">("unseen");
  const [crnPaired, setCrnPaired] = createSignal(true);

  // Live Rust/WASM sweep state
  const [wasmRunning, setWasmRunning] = createSignal(false);
  const [wasmModeTag, setWasmModeTag] = createSignal<string>("");
  const [wasmCurve, setWasmCurve] = createSignal<PitWindowRegretCurve | null>(null);
  const [wasmElapsed, setWasmElapsed] = createSignal<number | null>(null);
  const [wasmError, setWasmError] = createSignal<string | null>(null);

  const decisionsFromSnapshot = (snap: ProgressSnapshotV1): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [id, entry] of Object.entries(snap.decisions)) {
      if (entry.chosenOption) out[id] = entry.chosenOption;
    }
    return out;
  };

  onSettled(() => {
    void progressStore.load().then((snap) => {
      setDecisions(decisionsFromSnapshot(snap));
      if (snap.preferences?.["depthMode"] === "engineer") {
        setDepthMode("engineer");
      }
    });

    const worker = new Worker(new URL("../workers/sim.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (ev: MessageEvent<WasmSweepResponse | WasmSweepError>) => {
      const msg = ev.data;
      if (msg.requestId !== workerSeq) return;
      setWasmRunning(false);
      if (msg.ok) {
        setWasmError(null);
        setWasmCurve(msg.curve);
        setWasmElapsed(msg.elapsedMs);
      } else {
        setWasmError(msg.error);
      }
    };
    worker.onerror = (err) => {
      setWasmRunning(false);
      setWasmError(err.message || "WASM worker failed.");
    };
    workerRef = worker;

    return () => {
      worker.terminate();
      workerRef = null;
    };
  });

  createEffect(
    () => props.activeBundle?.slug,
    (slug) => {
      if (!slug) return;
      const matching = PIT_WALL_SCENARIOS.find((sc) => sc.raceKey === slug);
      if (matching) setActiveScenarioId(matching.id);
      setWasmCurve(null);
      setWasmElapsed(null);
    },
  );

  const activeScenario = createMemo(
    () => PIT_WALL_SCENARIOS.find((sc) => sc.id === activeScenarioId()) ?? PIT_WALL_SCENARIOS[0],
  );
  const chosenOptionId = createMemo(() => decisions()[activeScenario().id] ?? null);
  const completedCount = createMemo(
    () => PIT_WALL_SCENARIOS.filter((sc) => Boolean(decisions()[sc.id])).length,
  );
  const trueRubberDeg = createMemo(() => observedSlopeSPerLap() + fuelBurnSPerLap());

  const setAndSaveDepth = (next: "plain" | "engineer") => {
    setDepthMode(next);
    void progressStore.setPreference("depthMode", next);
  };

  const runLearnWasmSweep = (rivalMult: number, tag: string) => {
    const bundle = props.activeBundle;
    const grid = bundle?.sim_grid;
    if (!grid || !workerRef) return;
    setWasmRunning(true);
    setWasmError(null);
    setWasmModeTag(tag);
    workerSeq += 1;

    // Pass exact bundle candidate laps and target nextCompound so Lab 1 agrees with Pit Wall
    const bundleLaps = bundle.regret_curve.options
      .map((o) => o.candidate_pit_lap)
      .filter((lap): lap is number => lap !== null);
    const nextCompound: DryCompound = bundle.regret_curve.options[0]?.next_compound ?? "MEDIUM";

    const req: WasmSweepRequest = {
      requestId: workerSeq,
      grid,
      driverNumber: bundle.target_driver_number ?? grid.cars[0]?.driver_number ?? 81,
      candidatePitLaps:
        bundleLaps.length > 0 ? bundleLaps : [grid.decision_lap + 2, grid.decision_lap + 4],
      nextCompound,
      actualPitLap: bundle.actual_pit_lap ?? null,
      stop2Laps: null,
      stop2Compounds: null,
      includeJoint: false,
      includeSensitivity: false,
      perturbation: {
        compound_offset_shift_s: 0.0,
        sc_hazard_multiplier: 1.0,
        rival_pit_multiplier: rivalMult,
        stop_std_multiplier: 1.0,
      },
      nRollouts: 200,
      seed: 42,
    };
    workerRef.postMessage(req);
  };

  const commitDecision = (optionId: string) => {
    const scenarioId = activeScenario().id;
    setDecisions((prev) => ({ ...prev, [scenarioId]: optionId }));
    void progressStore.recordDecision(scenarioId, optionId).then((snap) => {
      setDecisions(decisionsFromSnapshot(snap));
    });
  };

  const commitCheck = (chId: string, optId: string) => {
    const key = `f1-check-${chId}`;
    setDecisions((prev) => ({ ...prev, [key]: optId }));
    void progressStore.recordDecision(key, optId).then((snap) => {
      setDecisions(decisionsFromSnapshot(snap));
    });
  };

  const copySocraticPacket = async () => {
    const sc = activeScenario();
    const chosen = chosenOptionId();
    const markdown = exportSocraticMarkdown({
      labId: "f1-strategy-lab",
      missionId: sc.id,
      activeLens: "ds_ml",
      productiveFailureCommitted: Boolean(chosen),
      learnerPrediction: chosen ? { chosen_option: chosen } : {},
      simulationState: {
        race_key: sc.raceKey,
        frozen_lap: sc.frozenLap,
        leakage_sabotage_enabled: String(leakageOn()),
        platt_calibration_enabled: String(plattCalibrated()),
      },
      groundTruth: {
        recommended_option: sc.recommendedId,
        crn_verdict: sc.crnVerdict,
        actual_outcome: sc.actualOutcome,
      },
      subskills: [
        {
          subskillId: "F1.1",
          label: "Causal boundaries and lap_end leakage prevention",
          level: leakageOn() ? 2 : 3,
          lens: "ds_ml",
        },
        {
          subskillId: "F1.6",
          label: "Counterfactual CRN pit-window evaluation",
          level: chosen === sc.recommendedId ? 4 : chosen ? 2 : 1,
          lens: "simulation",
        },
      ],
      sources: F1_SOURCES,
      crossLabLinks: F1_CROSS_LAB_LINKS,
      promptQuestion: sc.socraticQuestion,
    });

    try {
      await navigator.clipboard.writeText(markdown);
      setCopiedMsg(true);
      window.setTimeout(() => setCopiedMsg(false), 2600);
    } catch {
      setCopiedMsg(false);
    }
  };

  const checkSolvedCount = createMemo(
    () =>
      LEARN_CHAPTERS.filter((ch) => {
        const picked = decisions()[`f1-check-${ch.id}`];
        return CHAPTER_CHECKS[ch.id]?.options.some((o) => o.id === picked && o.correct);
      }).length,
  );

  const ch2ChartData = createMemo(() => {
    const laps = [1, 5, 10, 15, 20];
    const mapY = (deltaS: number) => 66 - deltaS * 12;
    const obsPts = laps
      .map((l, i) => `${20 + i * 62},${mapY(observedSlopeSPerLap() * (l - 1)).toFixed(1)}`)
      .join(" ");
    const fuelPts = laps
      .map((l, i) => `${20 + i * 62},${mapY(-fuelBurnSPerLap() * (l - 1)).toFixed(1)}`)
      .join(" ");
    const wearPts = laps
      .map((l, i) => `${20 + i * 62},${mapY(trueRubberDeg() * (l - 1)).toFixed(1)}`)
      .join(" ");
    return { obsPts, fuelPts, wearPts };
  });

  const activeVerdictSummary = createMemo(() => {
    const bundle = props.activeBundle;
    const sc = activeScenario();
    if (bundle && bundle.slug === sc.raceKey) {
      const bestLap = bundle.regret_curve.best_pit_lap;
      const bestPts = bundle.regret_curve.best_expected_points;
      return `Active bundle (${bundle.circuit} ${bundle.year}) sweeps laps ${bundle.regret_curve.options.map((o) => `L${o.candidate_pit_lap}`).join(", ")} (best exported Python rollout: L${bestLap ?? "-"} at ${bestPts.toFixed(2)} E[pts]).`;
    }
    return sc.crnVerdict;
  });

  return (
    <section
      id="learn-section"
      {...stylex.attrs(s.section)}
      aria-label="Lab 1 Causal Pit Strategy Studio"
    >
      <div {...stylex.attrs(s.header)}>
        <div>
          <h1 {...stylex.attrs(s.h1)}>Lab 1 | Causal Pit Strategy and Machine Learning</h1>
          <p {...stylex.attrs(s.sub)}>
            Make a pit-wall decision before seeing the simulator verdict, then inspect how causal
            boundaries, Kalman pace filtering, calibration, honest negative gates, and Rust/WASM
            rollouts fit together.
          </p>
        </div>

        <div {...stylex.attrs(s.actionsRow)}>
          <div {...stylex.attrs(s.depthSwitch)} role="group" aria-label="Explanation depth">
            <button
              type="button"
              {...stylex.attrs(s.depthBtn, depthMode() === "plain" && s.depthBtnActive)}
              aria-pressed={depthMode() === "plain" ? "true" : "false"}
              onClick={() => setAndSaveDepth("plain")}
            >
              Plain English
            </button>
            <button
              type="button"
              {...stylex.attrs(s.depthBtn, depthMode() === "engineer" && s.depthBtnActive)}
              aria-pressed={depthMode() === "engineer" ? "true" : "false"}
              onClick={() => setAndSaveDepth("engineer")}
            >
              Engineer
            </button>
          </div>
          <button
            type="button"
            class="btn-copy-socratic"
            {...stylex.attrs(s.toggleBtn)}
            onClick={() => void copySocraticPacket()}
          >
            {copiedMsg() ? "Copied Socratic Packet" : "Copy Socratic Packet"}
          </button>
          <button
            type="button"
            {...stylex.attrs(s.accentBtn)}
            onClick={() => drawerEl?.showModal()}
          >
            Mastery ({completedCount() + checkSolvedCount()}/9)
          </button>
          <Link to="/pit-wall" {...stylex.attrs(s.toggleBtn)}>
            Open Pit Wall
          </Link>
        </div>
      </div>

      {/* Inline Plain-English Glossary using native popover="auto" */}
      <div {...stylex.attrs(s.glossaryBar)} aria-label="Key terms glossary">
        <span {...stylex.attrs(s.mutedText)}>Quick glossary:</span>
        <For each={GLOSSARY_TERMS}>
          {(item) => (
            <>
              <button type="button" popovertarget={item.id} {...stylex.attrs(s.glossaryBtn)}>
                {item.term}
              </button>
              <div id={item.id} popover="auto" {...stylex.attrs(s.popoverBox)}>
                <strong>{item.term}:</strong> {item.summary}
              </div>
            </>
          )}
        </For>
      </div>

      {/* Act I: Blind Decision + Live Rust/WASM Verification */}
      <section
        id="pit-wall-scenarios"
        {...stylex.attrs(s.cardPanel)}
        aria-label="Predict before seeing"
      >
        <div {...stylex.attrs(s.scenarioHead)}>
          <div>
            <p {...stylex.attrs(s.leadText)}>
              <strong>
                {activeScenario().title} ({completedCount()}/{PIT_WALL_SCENARIOS.length} logged)
              </strong>
            </p>
            <p {...stylex.attrs(s.mutedText)}>{activeScenario().prompt}</p>
          </div>
          <div {...stylex.attrs(s.pillRow)}>
            <For each={PIT_WALL_SCENARIOS}>
              {(sc) => (
                <button
                  type="button"
                  {...stylex.attrs(s.pillBtn, sc.id === activeScenarioId() && s.pillBtnActive)}
                  onClick={() => {
                    setActiveScenarioId(sc.id);
                    props.onSelectRaceSlug?.(sc.raceKey);
                  }}
                >
                  {sc.raceKey} (L{sc.frozenLap})
                </button>
              )}
            </For>
          </div>
        </div>

        <div {...stylex.attrs(s.optionsGrid)}>
          <For each={activeScenario().options}>
            {(opt) => (
              <button
                type="button"
                {...stylex.attrs(s.optionCard, chosenOptionId() === opt.id && s.optionCardSelected)}
                onClick={() => commitDecision(opt.id)}
              >
                <strong>{opt.label}</strong>
                <span {...stylex.attrs(s.mutedText)}>{opt.summary}</span>
              </button>
            )}
          </For>
        </div>

        <Show when={chosenOptionId()}>
          {(picked) => (
            <div id="pf-verdict-box" {...stylex.attrs(s.verdictStrip)}>
              <div {...stylex.attrs(s.linkRow)}>
                <strong>
                  {picked() === activeScenario().recommendedId
                    ? "Aligned with causal engine and race outcome"
                    : "Counterfactual trade-off revealed"}
                </strong>
                <Show when={props.activeBundle?.sim_grid}>
                  <button
                    type="button"
                    id="btn-verify-learn-wasm"
                    {...stylex.attrs(s.accentBtn)}
                    disabled={wasmRunning()}
                    onClick={() =>
                      runLearnWasmSweep(
                        1.0,
                        `${props.activeBundle?.year ?? ""} ${props.activeBundle?.circuit ?? ""} (Calibrated)`,
                      )
                    }
                  >
                    {wasmRunning()
                      ? "Simulating 200 rollouts..."
                      : "Verify active race in Rust/WASM (200 rollouts)"}
                  </button>
                </Show>
              </div>
              <span>
                <strong>Simulation summary:</strong> {activeVerdictSummary()}
              </span>
              <span>
                <strong>Actual race history:</strong> {activeScenario().actualOutcome}
              </span>
              <Show when={wasmError()}>
                {(err) => <span {...stylex.attrs(s.mutedText)}>Worker error: {err()}</span>}
              </Show>
              <Show when={wasmCurve()}>
                {(curve) => (
                  <div id="learn-wasm-results">
                    <span {...stylex.attrs(s.mutedText)}>
                      Live Rust/WASM ({wasmModeTag()} | {wasmElapsed()?.toFixed(1)} ms) | Best:{" "}
                      <strong>L{curve().best_pit_lap ?? "-"}</strong> (
                      {curve().best_expected_points.toFixed(2)} E[pts])
                    </span>
                    <div {...stylex.attrs(s.wasmStrip)}>
                      <For each={curve().options}>
                        {(opt) => (
                          <div {...stylex.attrs(s.wasmCell)}>
                            <strong>L{opt.candidate_pit_lap ?? "-"}</strong>:{" "}
                            {opt.expected_points.toFixed(2)} pts
                          </div>
                        )}
                      </For>
                    </div>
                  </div>
                )}
              </Show>
            </div>
          )}
        </Show>
      </section>

      {/* Act II: 5 Interactive Modules */}
      <div id="learn-chapters">
        <For each={LEARN_CHAPTERS}>
          {(ch) => {
            const check = CHAPTER_CHECKS[ch.id];

            return (
              <section data-learn-chapter={ch.id} {...stylex.attrs(s.chapterRow)}>
                <div {...stylex.attrs(s.proseCol)}>
                  <h2 {...stylex.attrs(s.chapterTitle)}>{ch.title}</h2>
                  <p {...stylex.attrs(s.leadText)}>{ch.plainLead}</p>
                  <p {...stylex.attrs(s.mutedText)}>
                    {depthMode() === "plain" ? ch.plainBody : ch.f1Moment}
                  </p>

                  <Show when={depthMode() === "engineer"}>
                    <pre {...stylex.attrs(s.formulaBox)}>{ch.engineerMath}</pre>
                    <p {...stylex.attrs(s.mutedText)}>
                      <strong>Naive trap:</strong> {ch.naiveFailure}
                    </p>
                  </Show>

                  <Show when={check}>
                    <div {...stylex.attrs(s.checkBox)}>
                      <strong>{check.prompt}</strong>
                      <For each={check.options}>
                        {(opt) => (
                          <button
                            type="button"
                            {...stylex.attrs(
                              s.choiceBtn,
                              decisions()[`f1-check-${ch.id}`] === opt.id &&
                                opt.correct &&
                                s.choiceCorrect,
                              decisions()[`f1-check-${ch.id}`] === opt.id &&
                                !opt.correct &&
                                s.choiceWrong,
                            )}
                            onClick={() => commitCheck(ch.id, opt.id)}
                          >
                            {opt.label}
                          </button>
                        )}
                      </For>
                      <Show when={decisions()[`f1-check-${ch.id}`]}>
                        <p {...stylex.attrs(s.mutedText)}>{check.why}</p>
                      </Show>
                    </div>
                  </Show>

                  <Show when={KAGGLE_LEARN_BY_CHAPTER[ch.id]}>
                    {(kl) => (
                      <div {...stylex.attrs(s.linkRow)}>
                        <a
                          href={kl().url}
                          target="_blank"
                          rel="noreferrer"
                          {...stylex.attrs(s.extLink)}
                        >
                          Practice next: {kl().label}
                        </a>
                        <span {...stylex.attrs(s.mutedText)}>{ch.proof86}</span>
                      </div>
                    )}
                  </Show>
                </div>

                {/* Interactive Concept Diagram / Live Control */}
                <div {...stylex.attrs(s.visualCol)}>
                  <Show when={ch.id === "ch1-causal"}>
                    <strong>Causal Timeline Boundary vs Future lap_end Leakage</strong>
                    <svg viewBox="0 0 320 110" width="100%" aria-label="Causal cutoff timeline">
                      <line x1="20" y1="65" x2="300" y2="65" stroke="#64748b" stroke-width="2" />
                      <line
                        x1="150"
                        y1="14"
                        x2="150"
                        y2="96"
                        stroke={leakageOn() ? "#b91c1c" : "#0f766e"}
                        stroke-width="2.5"
                        stroke-dasharray="4 3"
                      />
                      <text x="20" y="84" fill="currentColor" font-size="10" opacity="0.7">
                        Lap 1
                      </text>
                      <text
                        x="154"
                        y="24"
                        fill={leakageOn() ? "#b91c1c" : "#0f766e"}
                        font-size="10"
                      >
                        Cutoff Lap 11
                      </text>
                      <text x="266" y="84" fill="currentColor" font-size="10" opacity="0.7">
                        Lap 57
                      </text>
                      <path
                        d="M 45 55 Q 95 28 144 55"
                        fill="none"
                        stroke="#0f766e"
                        stroke-width="2"
                      />
                      <Show when={leakageOn()}>
                        <path
                          d="M 248 55 Q 198 20 156 55"
                          fill="none"
                          stroke="#b91c1c"
                          stroke-width="2.5"
                        />
                        <text x="164" y="40" fill="#b91c1c" font-size="10">
                          Illegal lap_end peek
                        </text>
                      </Show>
                    </svg>
                    <button
                      type="button"
                      {...stylex.attrs(s.toggleBtn)}
                      onClick={() => setLeakageOn((v) => !v)}
                    >
                      {leakageOn()
                        ? "Leakage: ON (Fake -0.45s backtest illusion)"
                        : "Leakage: OFF (Causal 2025 CRPS 0.439)"}
                    </button>
                  </Show>

                  <Show when={ch.id === "ch2-pace"}>
                    <strong>
                      Fuel Burn vs True Rubber Degradation (+{trueRubberDeg().toFixed(2)} s/lap)
                    </strong>
                    <svg
                      viewBox="0 0 300 130"
                      width="100%"
                      aria-label="Fuel burn vs rubber wear chart"
                    >
                      <line
                        x1="20"
                        y1="66"
                        x2="280"
                        y2="66"
                        stroke="#64748b"
                        stroke-dasharray="3 3"
                      />
                      <polyline
                        fill="none"
                        stroke="#1d4ed8"
                        stroke-width="2"
                        points={ch2ChartData().fuelPts}
                      />
                      <polyline
                        fill="none"
                        stroke="#64748b"
                        stroke-width="2"
                        points={ch2ChartData().obsPts}
                      />
                      <polyline
                        fill="none"
                        stroke="#c25900"
                        stroke-width="2.5"
                        points={ch2ChartData().wearPts}
                      />
                      <text x="20" y="16" fill="#c25900" font-size="10">
                        Amber = True rubber wear
                      </text>
                      <text x="172" y="16" fill="#1d4ed8" font-size="10">
                        Blue = Fuel weight gain
                      </text>
                    </svg>
                    <label {...stylex.attrs(s.mutedText)}>
                      Observed lap slope: {observedSlopeSPerLap().toFixed(2)} s/lap
                      <input
                        type="range"
                        min="-0.05"
                        max="0.22"
                        step="0.01"
                        value={observedSlopeSPerLap()}
                        onInput={(e) => setObservedSlopeSPerLap(Number(e.currentTarget.value))}
                      />
                    </label>
                    <label {...stylex.attrs(s.mutedText)}>
                      Fuel weight gain: -{fuelBurnSPerLap().toFixed(2)} s/lap
                      <input
                        type="range"
                        min="0.03"
                        max="0.09"
                        step="0.01"
                        value={fuelBurnSPerLap()}
                        onInput={(e) => setFuelBurnSPerLap(Number(e.currentTarget.value))}
                      />
                    </label>
                  </Show>

                  <Show when={ch.id === "ch3-rivals"}>
                    <strong>Reliability Curve and Sabotaged Rival Cover in WASM</strong>
                    <svg
                      viewBox="0 0 280 120"
                      width="100%"
                      aria-label="Calibration reliability diagram"
                    >
                      <line
                        x1="24"
                        y1="100"
                        x2="240"
                        y2="16"
                        stroke="#64748b"
                        stroke-dasharray="4 3"
                      />
                      <polyline
                        fill="none"
                        stroke={plattCalibrated() ? "#0f766e" : "#b91c1c"}
                        stroke-width="2.5"
                        points={
                          plattCalibrated()
                            ? "24,100 78,80 132,59 186,38 240,17"
                            : "24,100 78,91 132,76 186,58 240,36"
                        }
                      />
                      <text x="24" y="16" fill="currentColor" font-size="10" opacity="0.75">
                        Dashed = Perfect p_actual = p_pred (ECE:{" "}
                        {plattCalibrated() ? "0.004" : "0.089"})
                      </text>
                    </svg>
                    <div {...stylex.attrs(s.linkRow)}>
                      <button
                        type="button"
                        {...stylex.attrs(s.toggleBtn)}
                        onClick={() => setPlattCalibrated((v) => !v)}
                      >
                        {plattCalibrated() ? "Platt Scaling: ON" : "Platt Scaling: OFF (1.25x)"}
                      </button>
                      <Show when={props.activeBundle?.sim_grid}>
                        <button
                          type="button"
                          {...stylex.attrs(s.accentBtn)}
                          disabled={wasmRunning()}
                          onClick={() => runLearnWasmSweep(1.45, "Sabotaged 1.45x Rival Undercut")}
                        >
                          Test 1.45x rival panic in WASM
                        </button>
                      </Show>
                    </div>
                  </Show>

                  <Show when={ch.id === "ch4-negative"}>
                    <strong>Holdout Gate: SCB1 Prior vs Rejected ML-4 GBDT</strong>
                    <svg viewBox="0 0 300 110" width="100%" aria-label="Model LogLoss comparison">
                      <rect
                        x="28"
                        y="32"
                        width={scSplitView() === "train" ? 110 : 128}
                        height="24"
                        rx="3"
                        fill="#0f766e"
                      />
                      <text x="166" y="48" fill="currentColor" font-size="11">
                        SCB1 Prior ({scSplitView() === "train" ? "0.241" : "0.268"} LL)
                      </text>
                      <rect
                        x="28"
                        y="66"
                        width={scSplitView() === "train" ? 72 : 162}
                        height="24"
                        rx="3"
                        fill={scSplitView() === "train" ? "#1d4ed8" : "#b91c1c"}
                      />
                      <text x="198" y="82" fill="currentColor" font-size="11">
                        ML-4 GBDT ({scSplitView() === "train" ? "0.184" : "0.303"} LL)
                      </text>
                    </svg>
                    <button
                      type="button"
                      {...stylex.attrs(s.toggleBtn)}
                      onClick={() => setScSplitView((v) => (v === "unseen" ? "train" : "unseen"))}
                    >
                      {scSplitView() === "unseen"
                        ? "Showing: Unseen 2025 Holdout (ML-4 Rejected)"
                        : "Showing: In-Sample 2023-24 Train (Overfit)"}
                    </button>
                  </Show>

                  <Show when={ch.id === "ch5-sim20"}>
                    <strong>CRN Paired Futures vs Independent Noise Variance</strong>
                    <svg viewBox="0 0 300 110" width="100%" aria-label="CRN variance reduction">
                      <line
                        x1="20"
                        y1="55"
                        x2="280"
                        y2="55"
                        stroke="#64748b"
                        stroke-dasharray="3 3"
                      />
                      <polyline
                        fill="none"
                        stroke={crnPaired() ? "#0f766e" : "#c25900"}
                        stroke-width="2.5"
                        points={
                          crnPaired()
                            ? "20,56 72,53 124,54 176,52 228,53 280,52"
                            : "20,84 72,26 124,78 176,34 228,88 280,29"
                        }
                      />
                      <text x="20" y="20" fill="currentColor" font-size="10" opacity="0.75">
                        {crnPaired()
                          ? "Paired CRN delta pts (clean strategic edge)"
                          : "Independent seeds (SC noise hides signal)"}
                      </text>
                    </svg>
                    <button
                      type="button"
                      {...stylex.attrs(s.toggleBtn)}
                      onClick={() => setCrnPaired((v) => !v)}
                    >
                      {crnPaired()
                        ? "CRN Seeds: Paired (3x to 5x Variance Cut)"
                        : "Independent Seeds (Noisy)"}
                    </button>
                  </Show>
                </div>
              </section>
            );
          }}
        </For>
      </div>

      {/* Cross-Project Bridges */}
      <section {...stylex.attrs(s.cardPanel)} aria-label="Cross-lab physics and space links">
        <div {...stylex.attrs(s.bridgesRow)}>
          <For each={F1_CROSS_LAB_LINKS}>
            {(link) => (
              <div>
                <strong>{link.label}</strong>
                <p {...stylex.attrs(s.mutedText)}>{link.whyVisit}</p>
                <a href={link.url} target="_blank" rel="noreferrer" {...stylex.attrs(s.extLink)}>
                  Explore {link.targetProject} ({link.topicSlug})
                </a>
              </div>
            )}
          </For>
        </div>
      </section>

      {/* Native <dialog> Mastery & Calibration Drawer */}
      <dialog
        ref={(el) => {
          drawerEl = el;
        }}
        {...stylex.attrs(s.dialogDrawer)}
        aria-label="F1 Strategy Mastery and Calibration"
        onClick={(ev) => {
          if (ev.target === drawerEl) drawerEl?.close();
        }}
      >
        <div {...stylex.attrs(s.linkRow)}>
          <h3 style={{ margin: 0 }}>Mastery and Calibration (0-5)</h3>
          <button type="button" {...stylex.attrs(s.toggleBtn)} onClick={() => drawerEl?.close()}>
            Close
          </button>
        </div>
        <p {...stylex.attrs(s.mutedText)}>
          Pit-wall calls decided:{" "}
          <strong>
            {completedCount()}/{PIT_WALL_SCENARIOS.length}
          </strong>{" "}
          | Checkpoints passed:{" "}
          <strong>
            {checkSolvedCount()}/{LEARN_CHAPTERS.length}
          </strong>
        </p>

        <div style={{ display: "flex", "flex-direction": "column", gap: "10px", margin: "16px 0" }}>
          <For each={LEARN_CHAPTERS}>
            {(ch) => {
              const checkOk = () => {
                const picked = decisions()[`f1-check-${ch.id}`];
                return Boolean(
                  CHAPTER_CHECKS[ch.id]?.options.some((o) => o.id === picked && o.correct),
                );
              };
              const lvl = () => (checkOk() ? (completedCount() > 0 ? 4 : 3) : 1);
              return (
                <div {...stylex.attrs(s.checkBox)}>
                  <div {...stylex.attrs(s.linkRow)}>
                    <strong>{ch.title}</strong>
                    <span>Level {lvl()}/5</span>
                  </div>
                  <div {...stylex.attrs(s.barTrack)}>
                    <div {...stylex.attrs(s.barFill)} style={{ width: `${(lvl() / 5) * 100}%` }} />
                  </div>
                </div>
              );
            }}
          </For>
        </div>
      </dialog>
    </section>
  );
}
