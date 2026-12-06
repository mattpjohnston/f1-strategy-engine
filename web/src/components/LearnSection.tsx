import * as stylex from "@stylexjs/stylex";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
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
import type { CaseStudyAuditBundle, PitWindowRegretCurve } from "../types";
import type { WasmSweepError, WasmSweepRequest, WasmSweepResponse } from "../workers/sim.worker";

export interface LearnSectionProps {
  activeBundle?: CaseStudyAuditBundle | null;
}

const progressStore = createLocalProgressStore();

const CHAPTER_FORMULA: Record<string, string> = {
  "ch1-causal": "∀ event ∈ snapshot(L):  event_ts ≤ T_cutoff(L)   (lap_end stripped)",
  "ch2-pace": "y_t = α + β·tyre_age − f_burn·lap_t + wake(gap) + ε_t",
  "ch3-rivals": "p_cal = σ(a · logit(p_gbdt) + b)   fit strictly OOF by race",
  "ch4-negative": "LL_unseen(ML-4) = 0.303  >  LL_unseen(SCB1) = 0.268  → REJECT",
  "ch5-sim20": "Var(ΔPts | shared ω) ≪ Var(Pts_A) + Var(Pts_B)   [3×–5× lower]",
};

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
        label: "It leaks how long the driver will stay out before that lap has happened.",
        correct: true,
      },
      {
        id: "units",
        label: "It mixes milliseconds with seconds during tyre compound encoding.",
        correct: false,
      },
    ],
    why: "A lap-10 forecast cannot know whether the driver ends up boxing on lap 14 or lap 26.",
  },
  "ch2-pace": {
    prompt:
      "Checkpoint: Lap times sit dead flat (0.00 s/lap) for 15 laps while fuel burns −0.06 s/lap. What is rubber wear doing?",
    options: [
      {
        id: "offsetting",
        label: "Tyres are degrading +0.06 s/lap, masked lap-for-lap by lighter fuel.",
        correct: true,
      },
      {
        id: "zero",
        label: "Rubber wear is 0.00 s/lap because net lap time did not change.",
        correct: false,
      },
    ],
    why: "Observed slope equals true rubber degradation minus fuel-burn weight gain.",
  },
  "ch3-rivals": {
    prompt:
      "Checkpoint: What happens downstream in Sim20 when uncalibrated GBDT pit probs run 1.25× high?",
    options: [
      {
        id: "stampede",
        label: "Midfield rivals phantom-box too early, exaggerating undercut traffic.",
        correct: true,
      },
      {
        id: "laptime",
        label: "Single-lap fuel burn priors drift upward during Safety Cars.",
        correct: false,
      },
    ],
    why: "Overconfident rival box probabilities distort Monte Carlo rejoin gaps and pit windows.",
  },
  "ch4-negative": {
    prompt:
      "Checkpoint: Why keep ML-4 rejected instead of tuning its depth on 2025/2026 test races?",
    options: [
      {
        id: "leaktest",
        label: "Tuning against holdout turns the evaluation set into training data.",
        correct: true,
      },
      {
        id: "speed",
        label: "GBDT inference cannot compile inside Python 3.12.",
        correct: false,
      },
    ],
    why: "True generalization requires locking an honest holdout gate that rejects overfitting.",
  },
  "ch5-sim20": {
    prompt: "Checkpoint: Why run L12 vs L14 counterfactuals under identical random seeds (CRN)?",
    options: [
      {
        id: "variance",
        label: "Shared Safety Car & lap noise cancels out, isolating strategic ΔE[pts].",
        correct: true,
      },
      {
        id: "deterministic",
        label: "Zero stochastic variance exists in Formula 1 overtaking.",
        correct: false,
      },
    ],
    why: "Subtracting paired futures cuts Monte Carlo comparison variance by 3×–5×.",
  },
};

const styles = stylex.create({
  section: {
    maxWidth: "1440px",
    margin: "0 auto",
    padding: "24px 28px 56px",
    display: "flex",
    flexDirection: "column",
    gap: "16px",
    "@media (max-width: 720px)": {
      padding: "16px 16px 36px",
    },
  },
  header: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "flex-end",
    gap: "14px",
  },
  headerActions: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
  },
  h2: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "28px",
    fontWeight: 800,
    letterSpacing: "-0.01em",
    color: tokens.textPrimary,
  },
  sub: {
    margin: "4px 0 0",
    fontSize: "14px",
    maxWidth: "66ch",
    color: tokens.textMuted,
  },
  toggleBtn: {
    padding: "7px 13px",
    borderRadius: "6px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
    fontSize: "12.5px",
    fontWeight: 600,
    cursor: "pointer",
  },
  accentBtn: {
    padding: "7px 13px",
    borderRadius: "6px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.accentCyan,
    backgroundColor: "rgba(0, 210, 190, 0.14)",
    color: tokens.textPrimary,
    fontSize: "12.5px",
    fontWeight: 600,
    cursor: "pointer",
  },
  scenarioPanel: {
    padding: "18px 20px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  scenarioHead: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
  },
  pillRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "6px",
  },
  pillBtn: {
    padding: "5px 10px",
    borderRadius: "5px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgElevated,
    color: tokens.textMuted,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  pillBtnActive: {
    borderColor: tokens.accentCyan,
    color: tokens.textPrimary,
    backgroundColor: "rgba(0, 210, 190, 0.14)",
  },
  optionsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: "10px",
  },
  optionCard: {
    textAlign: "left",
    padding: "11px 13px",
    borderRadius: "6px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    color: tokens.textPrimary,
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  optionCardSelected: {
    borderColor: tokens.accentCyan,
    backgroundColor: "rgba(0, 210, 190, 0.1)",
  },
  verdictBox: {
    padding: "14px 16px",
    borderRadius: "6px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.accentBlue,
    backgroundColor: tokens.wallSimBg,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    fontSize: "13px",
  },
  chapter: {
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    overflow: "hidden",
  },
  summary: {
    padding: "15px 18px",
    cursor: "pointer",
    fontWeight: 700,
    fontSize: "15.5px",
    color: tokens.textPrimary,
    listStyle: "none",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  lead: {
    fontWeight: 400,
    fontSize: "13.5px",
    color: tokens.textMuted,
  },
  studioBody: {
    padding: "16px 18px 18px",
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.05fr) minmax(0, 1fr)",
    gap: "18px",
    borderTopWidth: "1px",
    borderTopStyle: "solid",
    borderTopColor: tokens.borderSubtle,
    "@media (max-width: 900px)": {
      gridTemplateColumns: "1fr",
    },
  },
  proseCol: {
    display: "flex",
    flexDirection: "column",
    gap: "10px",
    maxWidth: "60ch",
  },
  visualCol: {
    padding: "14px",
    borderRadius: "8px",
    backgroundColor: tokens.bgPanel,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  formulaBox: {
    margin: 0,
    padding: "9px 11px",
    borderRadius: "6px",
    backgroundColor: tokens.bgElevated,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    fontFamily: "var(--font-mono)",
    fontSize: "12px",
    color: tokens.accentCyan,
    whiteSpace: "pre-wrap",
  },
  checkBox: {
    padding: "10px 12px",
    borderRadius: "6px",
    backgroundColor: tokens.bgPanel,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    fontSize: "12.5px",
  },
  choiceBtn: {
    textAlign: "left",
    padding: "7px 10px",
    borderRadius: "5px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
    fontSize: "12.5px",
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
  blockText: {
    margin: 0,
    fontSize: "13.5px",
    lineHeight: 1.54,
    color: tokens.textPrimary,
  },
  mutedText: {
    margin: 0,
    fontSize: "12.5px",
    lineHeight: 1.48,
    color: tokens.textMuted,
  },
  wasmStrip: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))",
    gap: "6px",
    marginTop: "4px",
  },
  wasmCell: {
    padding: "6px 8px",
    borderRadius: "5px",
    backgroundColor: tokens.bgSurface,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    fontSize: "12px",
  },
  linkRow: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    fontSize: "12px",
  },
  extLink: {
    color: tokens.accentCyan,
    textDecoration: "none",
    fontWeight: 600,
  },
  bridgesPanel: {
    padding: "14px 16px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: "10px",
  },
  dialogDrawer: {
    margin: "0 0 0 auto",
    width: "min(420px, 92vw)",
    maxWidth: "none",
    height: "100dvh",
    maxHeight: "none",
    padding: "20px",
    borderWidth: "0 0 0 1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgCanvas,
    color: tokens.textPrimary,
  },
  barTrack: {
    height: "6px",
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

export function LearnSection(props: LearnSectionProps) {
  let drawerEl: HTMLDialogElement | undefined;
  let workerRef: Worker | null = null;
  let workerSeq = 0;

  const [openMap, setOpenMap] = createSignal<Record<string, boolean>>({
    [LEARN_CHAPTERS[0].id]: true,
  });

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

  // Live Rust/WASM sweep verification state inside Learn
  const [wasmRunning, setWasmRunning] = createSignal(false);
  const [wasmModeTag, setWasmModeTag] = createSignal<string>("");
  const [wasmCurve, setWasmCurve] = createSignal<PitWindowRegretCurve | null>(null);
  const [wasmElapsed, setWasmElapsed] = createSignal<number | null>(null);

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
    });

    const worker = new Worker(new URL("../workers/sim.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = (ev: MessageEvent<WasmSweepResponse | WasmSweepError>) => {
      const msg = ev.data;
      if (msg.requestId !== workerSeq) return;
      setWasmRunning(false);
      if (msg.ok) {
        setWasmCurve(msg.curve);
        setWasmElapsed(msg.elapsedMs);
      }
    };
    workerRef = worker;

    return () => {
      worker.terminate();
      workerRef = null;
    };
  });

  const activeScenario = createMemo(
    () => PIT_WALL_SCENARIOS.find((s) => s.id === activeScenarioId()) ?? PIT_WALL_SCENARIOS[0],
  );
  const chosenOptionId = createMemo(() => decisions()[activeScenario().id] ?? null);
  const completedCount = createMemo(
    () => PIT_WALL_SCENARIOS.filter((s) => Boolean(decisions()[s.id])).length,
  );
  const trueRubberDeg = createMemo(() => observedSlopeSPerLap() + fuelBurnSPerLap());

  const runLearnWasmSweep = (rivalMult: number, tag: string) => {
    const grid = props.activeBundle?.sim_grid;
    if (!grid || !workerRef) return;
    setWasmRunning(true);
    setWasmModeTag(tag);
    workerSeq += 1;

    const dl = grid.decision_lap;
    const maxL = grid.total_laps - 3;
    const cands = [dl + 1, dl + 3, dl + 5, dl + 7, dl + 9].filter((lap) => lap <= maxL);
    const req: WasmSweepRequest = {
      requestId: workerSeq,
      grid,
      driverNumber: props.activeBundle?.target_driver_number ?? grid.cars[0]?.driver_number ?? 81,
      candidatePitLaps: cands.length > 0 ? cands : [dl + 2, dl + 4],
      nextCompound: "MEDIUM",
      actualPitLap: props.activeBundle?.actual_pit_lap ?? null,
      stop2Laps: null,
      stop2Compounds: null,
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
          label: "Causal boundaries & lap_end leakage prevention",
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

  const allOpen = () => LEARN_CHAPTERS.every((c) => Boolean(openMap()[c.id]));

  const toggleAll = () => {
    const nextState = !allOpen();
    const updated: Record<string, boolean> = {};
    for (const ch of LEARN_CHAPTERS) {
      updated[ch.id] = nextState;
    }
    setOpenMap(updated);
  };

  const checkSolvedCount = createMemo(
    () =>
      LEARN_CHAPTERS.filter((ch) => {
        const picked = decisions()[`f1-check-${ch.id}`];
        return CHAPTER_CHECKS[ch.id]?.options.some((o) => o.id === picked && o.correct);
      }).length,
  );

  // Compute interactive SVG polylines cleanly outside inline callbacks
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

  return (
    <section
      id="learn-section"
      {...stylex.attrs(styles.section)}
      aria-label="First-principles strategy studio"
    >
      <div {...stylex.attrs(styles.header)}>
        <div>
          <h2 {...stylex.attrs(styles.h2)}>Interactive Strategy &amp; ML Concept Studio</h2>
          <p {...stylex.attrs(styles.sub)}>
            Decide blind on real Grand Prix pit calls, run live Rust/WASM counterfactual rollouts,
            and probe the five causal &amp; statistical laws behind every forecast.
          </p>
        </div>
        <div {...stylex.attrs(styles.headerActions)}>
          <button
            type="button"
            class="btn-copy-socratic"
            {...stylex.attrs(styles.toggleBtn)}
            onClick={() => void copySocraticPacket()}
          >
            {copiedMsg() ? "Copied Socratic Packet" : "Copy Socratic Packet"}
          </button>
          <button
            type="button"
            {...stylex.attrs(styles.accentBtn)}
            onClick={() => drawerEl?.showModal()}
          >
            Mastery ({completedCount() + checkSolvedCount()}/9)
          </button>
          <button
            type="button"
            id="btn-toggle-all-learn"
            {...stylex.attrs(styles.toggleBtn)}
            aria-expanded={allOpen() ? "true" : "false"}
            onClick={toggleAll}
          >
            {allOpen() ? "Collapse all chapters" : "Expand all chapters"}
          </button>
        </div>
      </div>

      {/* Productive Failure Gate + Live Rust/WASM Counterfactual Verification */}
      <div id="pit-wall-scenarios" {...stylex.attrs(styles.scenarioPanel)}>
        <div {...stylex.attrs(styles.scenarioHead)}>
          <div>
            <p {...stylex.attrs(styles.blockText)}>
              <strong>
                Pit-Wall Decision ({completedCount()}/{PIT_WALL_SCENARIOS.length} logged):
              </strong>{" "}
              {activeScenario().title}
            </p>
            <p {...stylex.attrs(styles.mutedText)}>{activeScenario().prompt}</p>
          </div>
          <div {...stylex.attrs(styles.pillRow)}>
            <For each={PIT_WALL_SCENARIOS}>
              {(sc) => (
                <button
                  type="button"
                  {...stylex.attrs(
                    styles.pillBtn,
                    sc.id === activeScenarioId() && styles.pillBtnActive,
                  )}
                  onClick={() => setActiveScenarioId(sc.id)}
                >
                  {sc.raceKey} (L{sc.frozenLap})
                </button>
              )}
            </For>
          </div>
        </div>

        <div {...stylex.attrs(styles.optionsGrid)}>
          <For each={activeScenario().options}>
            {(opt) => (
              <button
                type="button"
                {...stylex.attrs(
                  styles.optionCard,
                  chosenOptionId() === opt.id && styles.optionCardSelected,
                )}
                onClick={() => commitDecision(opt.id)}
              >
                <strong>{opt.label}</strong>
                <span {...stylex.attrs(styles.mutedText)}>{opt.summary}</span>
              </button>
            )}
          </For>
        </div>

        <Show when={chosenOptionId()}>
          {(picked) => (
            <div {...stylex.attrs(styles.verdictBox)}>
              <div {...stylex.attrs(styles.linkRow)}>
                <strong>
                  {picked() === activeScenario().recommendedId
                    ? "Aligned with Causal Engine + Race History"
                    : "Counterfactual Trade-Off Revealed"}
                </strong>
                <Show when={props.activeBundle?.sim_grid}>
                  <button
                    type="button"
                    {...stylex.attrs(styles.accentBtn)}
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
                <strong>CRN Verdict:</strong> {activeScenario().crnVerdict}
              </span>
              <span>
                <strong>Actual Outcome:</strong> {activeScenario().actualOutcome}
              </span>
              <Show when={wasmCurve()}>
                {(curve) => (
                  <div>
                    <span {...stylex.attrs(styles.mutedText)}>
                      Live Rust/WASM ({wasmModeTag()} · {wasmElapsed()?.toFixed(1)} ms) — Best:{" "}
                      <strong>L{curve().best_pit_lap ?? "-"}</strong> (
                      {curve().best_expected_points.toFixed(2)} E[pts])
                    </span>
                    <div {...stylex.attrs(styles.wasmStrip)}>
                      <For each={curve().options}>
                        {(opt) => (
                          <div {...stylex.attrs(styles.wasmCell)}>
                            <strong>L{opt.candidate_pit_lap ?? "-"}</strong>:{" "}
                            {opt.expected_points.toFixed(1)} pts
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
      </div>

      {/* 5 Interactive 2-Column Concept Studios */}
      <div id="learn-chapters">
        <For each={LEARN_CHAPTERS}>
          {(ch) => {
            const check = CHAPTER_CHECKS[ch.id];
            const pickedCheck = () => decisions()[`f1-check-${ch.id}`];

            return (
              <details
                class="learn-chapter"
                {...stylex.attrs(styles.chapter)}
                open={Boolean(openMap()[ch.id])}
                onToggle={(ev) => {
                  const isOpen = ev.currentTarget.open;
                  setOpenMap((prev) => ({ ...prev, [ch.id]: isOpen }));
                }}
              >
                <summary {...stylex.attrs(styles.summary)}>
                  <span>{ch.title}</span>
                  <span {...stylex.attrs(styles.lead)}>{ch.lead}</span>
                </summary>

                <div {...stylex.attrs(styles.studioBody)}>
                  {/* Left: Concise First-Principles Intuition + Formula + Retrieval Checkpoint */}
                  <div {...stylex.attrs(styles.proseCol)}>
                    <p {...stylex.attrs(styles.blockText)}>{ch.intuition}</p>
                    <p {...stylex.attrs(styles.mutedText)}>{ch.f1Moment}</p>
                    <Show when={CHAPTER_FORMULA[ch.id]}>
                      {(formula) => <pre {...stylex.attrs(styles.formulaBox)}>{formula()}</pre>}
                    </Show>

                    <Show when={check}>
                      <div {...stylex.attrs(styles.checkBox)}>
                        <strong>{check.prompt}</strong>
                        <For each={check.options}>
                          {(opt) => (
                            <button
                              type="button"
                              {...stylex.attrs(
                                styles.choiceBtn,
                                decisions()[`f1-check-${ch.id}`] === opt.id &&
                                  opt.correct &&
                                  styles.choiceCorrect,
                                decisions()[`f1-check-${ch.id}`] === opt.id &&
                                  !opt.correct &&
                                  styles.choiceWrong,
                              )}
                              onClick={() => commitCheck(ch.id, opt.id)}
                            >
                              {opt.label}
                            </button>
                          )}
                        </For>
                        <Show when={pickedCheck()}>
                          <p {...stylex.attrs(styles.mutedText)}>{check.why}</p>
                        </Show>
                      </div>
                    </Show>

                    <Show when={KAGGLE_LEARN_BY_CHAPTER[ch.id]}>
                      {(kl) => (
                        <div {...stylex.attrs(styles.linkRow)}>
                          <a
                            href={kl().url}
                            target="_blank"
                            rel="noreferrer"
                            {...stylex.attrs(styles.extLink)}
                          >
                            Practice next: {kl().label}
                          </a>
                          <span {...stylex.attrs(styles.mutedText)}>{ch.proof86}</span>
                        </div>
                      )}
                    </Show>
                  </div>

                  {/* Right: Domain-Native Interactive SVG & Live Rust/WASM Sabotage Labs */}
                  <div {...stylex.attrs(styles.visualCol)}>
                    <Show when={ch.id === "ch1-causal"}>
                      <strong>Causal Timeline Wall vs Future lap_end Leakage</strong>
                      <svg viewBox="0 0 320 110" width="100%" aria-label="Causal cutoff timeline">
                        <line x1="20" y1="65" x2="300" y2="65" stroke="#3b4a62" stroke-width="2" />
                        <line
                          x1="150"
                          y1="14"
                          x2="150"
                          y2="96"
                          stroke={leakageOn() ? "#ff1e2d" : "#00d2be"}
                          stroke-width="2.5"
                          stroke-dasharray="4 3"
                        />
                        <text x="20" y="84" fill="#959fb1" font-size="10">
                          Lap 1
                        </text>
                        <text
                          x="154"
                          y="24"
                          fill={leakageOn() ? "#ff1e2d" : "#00d2be"}
                          font-size="10"
                        >
                          Decision Cutoff L11
                        </text>
                        <text x="266" y="84" fill="#959fb1" font-size="10">
                          Lap 57
                        </text>
                        <path
                          d="M 45 55 Q 95 28 144 55"
                          fill="none"
                          stroke="#00d2be"
                          stroke-width="2"
                        />
                        <Show when={leakageOn()}>
                          <path
                            d="M 248 55 Q 198 20 156 55"
                            fill="none"
                            stroke="#ff1e2d"
                            stroke-width="2.5"
                          />
                          <text x="166" y="40" fill="#ff1e2d" font-size="10">
                            Illegal lap_end peek!
                          </text>
                        </Show>
                      </svg>
                      <button
                        type="button"
                        {...stylex.attrs(styles.toggleBtn)}
                        onClick={() => setLeakageOn((v) => !v)}
                      >
                        {leakageOn()
                          ? "Leakage: ON (Fake -0.45s backtest illusion)"
                          : "Leakage: OFF (Causal 2025 CRPS 0.443)"}
                      </button>
                    </Show>

                    <Show when={ch.id === "ch2-pace"}>
                      <strong>
                        Fuel Burn vs Hidden Rubber Degradation (+{trueRubberDeg().toFixed(2)} s/lap)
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
                          stroke="#3b4a62"
                          stroke-dasharray="3 3"
                        />
                        <polyline
                          fill="none"
                          stroke="#38bdf8"
                          stroke-width="2"
                          points={ch2ChartData().fuelPts}
                        />
                        <polyline
                          fill="none"
                          stroke="#94a3b8"
                          stroke-width="2"
                          points={ch2ChartData().obsPts}
                        />
                        <polyline
                          fill="none"
                          stroke="#ff8000"
                          stroke-width="2.5"
                          points={ch2ChartData().wearPts}
                        />
                        <text x="20" y="16" fill="#ff8000" font-size="10">
                          Orange = True rubber loss
                        </text>
                        <text x="175" y="16" fill="#38bdf8" font-size="10">
                          Blue = Fuel gain
                        </text>
                      </svg>
                      <label {...stylex.attrs(styles.mutedText)}>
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
                      <label {...stylex.attrs(styles.mutedText)}>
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
                      <strong>Reliability Curve &amp; Sabotaged Rival Cover in Rust/WASM</strong>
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
                          stroke="#475569"
                          stroke-dasharray="4 3"
                        />
                        <polyline
                          fill="none"
                          stroke={plattCalibrated() ? "#00d2be" : "#ff1e2d"}
                          stroke-width="2.5"
                          points={
                            plattCalibrated()
                              ? "24,100 78,80 132,59 186,38 240,17"
                              : "24,100 78,91 132,76 186,58 240,36"
                          }
                        />
                        <text x="24" y="16" fill="#959fb1" font-size="10">
                          Dashed = Perfect p_actual = p_pred (ECE:{" "}
                          {plattCalibrated() ? "0.004" : "0.089"})
                        </text>
                      </svg>
                      <div {...stylex.attrs(styles.linkRow)}>
                        <button
                          type="button"
                          {...stylex.attrs(styles.toggleBtn)}
                          onClick={() => setPlattCalibrated((v) => !v)}
                        >
                          {plattCalibrated() ? "Platt Scaling: ON" : "Platt Scaling: OFF (1.25×)"}
                        </button>
                        <Show when={props.activeBundle?.sim_grid}>
                          <button
                            type="button"
                            {...stylex.attrs(styles.accentBtn)}
                            disabled={wasmRunning()}
                            onClick={() =>
                              runLearnWasmSweep(1.45, "Sabotaged 1.45× Rival Undercut")
                            }
                          >
                            Test 1.45× Rival Panic in WASM
                          </button>
                        </Show>
                      </div>
                    </Show>

                    <Show when={ch.id === "ch4-negative"}>
                      <strong>Holdout Gate: SCB1 Regularized Prior vs Rejected ML-4 GBDT</strong>
                      <svg viewBox="0 0 300 110" width="100%" aria-label="Model LogLoss comparison">
                        <rect
                          x="28"
                          y="32"
                          width={scSplitView() === "train" ? 110 : 128}
                          height="24"
                          rx="3"
                          fill="#00d2be"
                        />
                        <text x="166" y="48" fill="#f4f5f7" font-size="11">
                          SCB1 Prior ({scSplitView() === "train" ? "0.241" : "0.268"} LL)
                        </text>
                        <rect
                          x="28"
                          y="66"
                          width={scSplitView() === "train" ? 72 : 162}
                          height="24"
                          rx="3"
                          fill={scSplitView() === "train" ? "#3b82f6" : "#ff1e2d"}
                        />
                        <text x="198" y="82" fill="#f4f5f7" font-size="11">
                          ML-4 GBDT ({scSplitView() === "train" ? "0.184" : "0.303"} LL)
                        </text>
                      </svg>
                      <button
                        type="button"
                        {...stylex.attrs(styles.toggleBtn)}
                        onClick={() => setScSplitView((v) => (v === "unseen" ? "train" : "unseen"))}
                      >
                        {scSplitView() === "unseen"
                          ? "Showing: Unseen 2025 Holdout (ML-4 Rejected)"
                          : "Showing: In-Sample 2023-24 Train (Illusion)"}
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
                          stroke="#475569"
                          stroke-dasharray="3 3"
                        />
                        <polyline
                          fill="none"
                          stroke={crnPaired() ? "#00d2be" : "#f59e0b"}
                          stroke-width="2.5"
                          points={
                            crnPaired()
                              ? "20,56 72,53 124,54 176,52 228,53 280,52"
                              : "20,84 72,26 124,78 176,34 228,88 280,29"
                          }
                        />
                        <text x="20" y="20" fill="#959fb1" font-size="10">
                          {crnPaired()
                            ? "Paired CRN ΔPts (clean strategic signal)"
                            : "Independent seeds (SC shocks swamp signal)"}
                        </text>
                      </svg>
                      <button
                        type="button"
                        {...stylex.attrs(styles.toggleBtn)}
                        onClick={() => setCrnPaired((v) => !v)}
                      >
                        {crnPaired()
                          ? "CRN Seeds: Paired (3×-5× Variance Cut)"
                          : "Independent Seeds (Noisy)"}
                      </button>
                    </Show>
                  </div>
                </div>
              </details>
            );
          }}
        </For>
      </div>

      {/* Cross-Project Topic Bridges */}
      <div {...stylex.attrs(styles.bridgesPanel)} aria-label="Cross-lab physics and space links">
        <For each={F1_CROSS_LAB_LINKS}>
          {(link) => (
            <div>
              <strong>{link.label}</strong>
              <p {...stylex.attrs(styles.mutedText)}>{link.whyVisit}</p>
              <a href={link.url} target="_blank" rel="noreferrer" {...stylex.attrs(styles.extLink)}>
                Open Space &amp; Physics Lab ({link.topicSlug})
              </a>
            </div>
          )}
        </For>
      </div>

      {/* Native <dialog> 0-5 Mastery & Self-Calibration Drawer */}
      <dialog
        ref={(el) => {
          drawerEl = el;
        }}
        {...stylex.attrs(styles.dialogDrawer)}
        aria-label="F1 Strategy Mastery and Calibration"
        onClick={(ev) => {
          if (ev.target === drawerEl) drawerEl?.close();
        }}
      >
        <div {...stylex.attrs(styles.linkRow)}>
          <h3 style={{ margin: 0 }}>Mastery &amp; Calibration (0–5)</h3>
          <button
            type="button"
            {...stylex.attrs(styles.toggleBtn)}
            onClick={() => drawerEl?.close()}
          >
            Close
          </button>
        </div>
        <p {...stylex.attrs(styles.mutedText)}>
          Pit-Wall Scenarios decided:{" "}
          <strong>
            {completedCount()}/{PIT_WALL_SCENARIOS.length}
          </strong>{" "}
          · Concept Checks passed:{" "}
          <strong>
            {checkSolvedCount()}/{LEARN_CHAPTERS.length}
          </strong>
        </p>

        <div style={{ display: "flex", "flex-direction": "column", gap: "10px", margin: "14px 0" }}>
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
                <div {...stylex.attrs(styles.checkBox)}>
                  <div {...stylex.attrs(styles.linkRow)}>
                    <strong>{ch.title.slice(0, 36)}...</strong>
                    <span>Level {lvl()}/5</span>
                  </div>
                  <div {...stylex.attrs(styles.barTrack)}>
                    <div
                      {...stylex.attrs(styles.barFill)}
                      style={{ width: `${(lvl() / 5) * 100}%` }}
                    />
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
