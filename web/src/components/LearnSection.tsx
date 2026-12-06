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

const progressStore = createLocalProgressStore("f1-strategy-lab", {
  legacyKey: "f1strat-mastery-v1",
});

const styles = stylex.create({
  section: {
    maxWidth: "1440px",
    margin: "0 auto",
    padding: "24px 28px 48px",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    "@media (max-width: 720px)": {
      padding: "16px 16px 36px",
    },
  },
  header: {
    padding: "16px 18px",
    borderRadius: "4px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
  },
  h2: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "26px",
    fontWeight: 800,
    color: tokens.textPrimary,
  },
  sub: {
    margin: "4px 0 0",
    fontSize: "13px",
    color: tokens.textMuted,
  },
  headerActions: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
    alignItems: "center",
  },
  toggleBtn: {
    padding: "7px 12px",
    borderRadius: "3px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgElevated,
    color: tokens.textPrimary,
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  },
  scenarioPanel: {
    padding: "16px 18px",
    borderRadius: "4px",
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
  kicker: {
    fontSize: "11px",
    textTransform: "uppercase",
    letterSpacing: "0.06em",
    color: tokens.accentAmber,
    fontWeight: 700,
  },
  pillRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "6px",
  },
  pillBtn: {
    padding: "6px 10px",
    borderRadius: "4px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgPanel,
    color: tokens.textMuted,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  pillBtnActive: {
    borderColor: tokens.accentCyan,
    color: tokens.accentCyan,
    backgroundColor: tokens.bgElevated,
  },
  optionsGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: "10px",
  },
  optionBtn: {
    textAlign: "left",
    padding: "10px 12px",
    borderRadius: "6px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgPanel,
    color: tokens.textPrimary,
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  optionBtnSelected: {
    borderColor: tokens.accentCyan,
    backgroundColor: tokens.bgElevated,
  },
  optionSub: {
    fontSize: "12px",
    color: tokens.textMuted,
  },
  verdictBox: {
    padding: "12px 14px",
    borderRadius: "6px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.accentCyan,
    backgroundColor: tokens.bgPanel,
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    fontSize: "13px",
    lineHeight: 1.5,
  },
  chapter: {
    borderRadius: "4px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    overflow: "hidden",
  },
  summary: {
    padding: "14px 16px",
    cursor: "pointer",
    fontWeight: 700,
    fontSize: "15px",
    color: tokens.textPrimary,
    listStyle: "none",
  },
  lead: {
    display: "block",
    marginTop: "4px",
    fontWeight: 400,
    fontSize: "13px",
    color: tokens.textMuted,
  },
  body: {
    padding: "0 16px 16px",
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: "10px",
    borderTopWidth: "1px",
    borderTopStyle: "solid",
    borderTopColor: tokens.borderSubtle,
    paddingTop: "12px",
  },
  block: {
    padding: "10px 12px",
    borderRadius: "8px",
    backgroundColor: tokens.bgPanel,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
  },
  sandboxBlock: {
    gridColumn: "1 / -1",
    padding: "12px 14px",
    borderRadius: "8px",
    backgroundColor: tokens.bgElevated,
    borderWidth: "1px",
    borderStyle: "dashed",
    borderColor: tokens.accentCyan,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  blockLabel: {
    display: "block",
    fontSize: "11px",
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    color: tokens.accentCyan,
    marginBottom: "4px",
  },
  blockText: {
    margin: 0,
    fontSize: "13px",
    lineHeight: 1.48,
    color: tokens.textPrimary,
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
    borderRadius: "4px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
    gap: "10px",
  },
});

export function LearnSection() {
  const [openMap, setOpenMap] = createSignal<Record<string, boolean>>({
    [LEARN_CHAPTERS[0].id]: true,
  });

  // Pit-Wall Scenarios state (Productive Failure Gate)
  const [activeScenarioId, setActiveScenarioId] = createSignal(PIT_WALL_SCENARIOS[0].id);
  const [decisions, setDecisions] = createSignal<Record<string, string>>({});
  const [copiedMsg, setCopiedMsg] = createSignal(false);
  const [exportedMsg, setExportedMsg] = createSignal(false);

  // Interactive bake-off & sabotage controls across chapters 1-4
  const [leakageOn, setLeakageOn] = createSignal(false);
  const [fuelBurnSPerLap, setFuelBurnSPerLap] = createSignal(0.06);
  const [observedSlopeSPerLap, setObservedSlopeSPerLap] = createSignal(0.0);
  const [plattCalibrated, setPlattCalibrated] = createSignal(true);
  const [scModelChoice, setScModelChoice] = createSignal<"scb1" | "ml4_gbdt">("scb1");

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
  });

  const activeScenario = createMemo(
    () => PIT_WALL_SCENARIOS.find((s) => s.id === activeScenarioId()) ?? PIT_WALL_SCENARIOS[0],
  );
  const chosenOptionId = createMemo(() => decisions()[activeScenario().id] ?? null);
  const completedCount = createMemo(
    () => PIT_WALL_SCENARIOS.filter((s) => Boolean(decisions()[s.id])).length,
  );
  const trueRubberDeg = createMemo(() => observedSlopeSPerLap() + fuelBurnSPerLap());

  const commitDecision = (optionId: string) => {
    const scenarioId = activeScenario().id;
    setDecisions((prev) => ({ ...prev, [scenarioId]: optionId }));
    void progressStore.recordDecision(scenarioId, optionId).then((snap) => {
      setDecisions(decisionsFromSnapshot(snap));
    });
  };

  const exportProgressSnapshot = async () => {
    const json = await progressStore.exportJson();
    try {
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "f1-strategy-lab-progress.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Fallback for environments blocking programmatic downloads
      await navigator.clipboard?.writeText(json).catch(() => undefined);
    }
    setExportedMsg(true);
    window.setTimeout(() => setExportedMsg(false), 2600);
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

  return (
    <section
      id="learn-section"
      {...stylex.attrs(styles.section)}
      aria-label="First-principles strategy guide"
    >
      <div {...stylex.attrs(styles.header)}>
        <div>
          <h2 {...stylex.attrs(styles.h2)}>
            Learn: How causal race strategy works from first principles
          </h2>
          <p {...stylex.attrs(styles.sub)}>
            Pit-Wall Productive Failure dilemmas, interactive bake-off toggles, and 5 chapters
            grounded in 86 real Grand Prix (2023-2026).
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
            id="btn-export-progress"
            {...stylex.attrs(styles.toggleBtn)}
            onClick={() => void exportProgressSnapshot()}
          >
            {exportedMsg() ? "Exported Progress JSON" : "Export Progress JSON"}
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

      <div id="pit-wall-scenarios" {...stylex.attrs(styles.scenarioPanel)}>
        <div {...stylex.attrs(styles.scenarioHead)}>
          <div>
            <span {...stylex.attrs(styles.kicker)}>
              Pit-Wall Scenarios · Productive Failure ({completedCount()}/
              {PIT_WALL_SCENARIOS.length} decisions logged)
            </span>
            <p {...stylex.attrs(styles.blockText)}>
              <strong>{activeScenario().title}</strong> — {activeScenario().prompt}
            </p>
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
                  {sc.raceKey.replace("_", " ")} (L{sc.frozenLap})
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
                  styles.optionBtn,
                  chosenOptionId() === opt.id && styles.optionBtnSelected,
                )}
                onClick={() => commitDecision(opt.id)}
              >
                <strong>{opt.label}</strong>
                <span {...stylex.attrs(styles.optionSub)}>{opt.summary}</span>
              </button>
            )}
          </For>
        </div>

        <Show when={chosenOptionId()}>
          {(picked) => (
            <div {...stylex.attrs(styles.verdictBox)}>
              <strong>
                {picked() === activeScenario().recommendedId
                  ? "Aligned with Causal Engine + Reality"
                  : "Counterfactual Trade-Off Revealed"}
              </strong>
              <span>
                <strong>CRN Sim20 Verdict:</strong> {activeScenario().crnVerdict}
              </span>
              <span>
                <strong>Actual Race Outcome:</strong> {activeScenario().actualOutcome}
              </span>
              <span>
                <strong>Socratic Probe:</strong> {activeScenario().socraticQuestion}
              </span>
            </div>
          )}
        </Show>
      </div>

      <div id="learn-chapters">
        <For each={LEARN_CHAPTERS}>
          {(ch) => (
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
              <div {...stylex.attrs(styles.body)}>
                <div {...stylex.attrs(styles.block)}>
                  <strong {...stylex.attrs(styles.blockLabel)}>Core intuition</strong>
                  <p {...stylex.attrs(styles.blockText)}>{ch.intuition}</p>
                </div>
                <div {...stylex.attrs(styles.block)}>
                  <strong {...stylex.attrs(styles.blockLabel)}>F1 telemetry moment</strong>
                  <p {...stylex.attrs(styles.blockText)}>{ch.f1Moment}</p>
                </div>
                <div {...stylex.attrs(styles.block)}>
                  <strong {...stylex.attrs(styles.blockLabel)}>The simple math</strong>
                  <p {...stylex.attrs(styles.blockText)}>{ch.simpleMath}</p>
                </div>
                <div {...stylex.attrs(styles.block)}>
                  <strong {...stylex.attrs(styles.blockLabel)}>Where naive pipelines fail</strong>
                  <p {...stylex.attrs(styles.blockText)}>{ch.naiveFailure}</p>
                </div>
                <div {...stylex.attrs(styles.block)}>
                  <strong {...stylex.attrs(styles.blockLabel)}>86-race proof</strong>
                  <p {...stylex.attrs(styles.blockText)}>{ch.proof86}</p>
                </div>

                <Show when={ch.id === "ch1-causal"}>
                  <div {...stylex.attrs(styles.sandboxBlock)}>
                    <strong {...stylex.attrs(styles.blockLabel)}>
                      Interactive Sabotage: Toggle `stints.lap_end` Future Leakage
                    </strong>
                    <div {...stylex.attrs(styles.linkRow)}>
                      <button
                        type="button"
                        {...stylex.attrs(styles.toggleBtn)}
                        onClick={() => setLeakageOn((v) => !v)}
                      >
                        {leakageOn()
                          ? "Leakage: ON (cheating with future stint length)"
                          : "Leakage: OFF (strictly causal schema boundary)"}
                      </button>
                      <span>
                        {leakageOn()
                          ? "Backtest looks artificially ~0.3-0.6s better, then fails live when stint end is unknown."
                          : "Verified 2025 unseen CRPS 0.443 / 2026 reg-shift CRPS 0.724 with zero future peeking."}
                      </span>
                    </div>
                  </div>
                </Show>

                <Show when={ch.id === "ch2-pace"}>
                  <div {...stylex.attrs(styles.sandboxBlock)}>
                    <strong {...stylex.attrs(styles.blockLabel)}>
                      Interactive Physics Prior: Separate Fuel Burn from True Tyre Degradation
                    </strong>
                    <div {...stylex.attrs(styles.optionsGrid)}>
                      <label>
                        Observed lap slope: {observedSlopeSPerLap().toFixed(2)} s/lap
                        <input
                          type="range"
                          min="-0.05"
                          max="0.25"
                          step="0.01"
                          value={observedSlopeSPerLap()}
                          onInput={(e) => setObservedSlopeSPerLap(Number(e.currentTarget.value))}
                        />
                      </label>
                      <label>
                        Fuel-burn weight gain: -{fuelBurnSPerLap().toFixed(2)} s/lap
                        <input
                          type="range"
                          min="0.03"
                          max="0.09"
                          step="0.01"
                          value={fuelBurnSPerLap()}
                          onInput={(e) => setFuelBurnSPerLap(Number(e.currentTarget.value))}
                        />
                      </label>
                      <div>
                        <strong>
                          True hidden rubber wear: +{trueRubberDeg().toFixed(2)} s/lap
                        </strong>
                        <p {...stylex.attrs(styles.blockText)}>
                          Even flat lap times (0.00 s/lap observed) hide +
                          {fuelBurnSPerLap().toFixed(2)} s/lap of tyre wear masked by lighter fuel.
                        </p>
                      </div>
                    </div>
                  </div>
                </Show>

                <Show when={ch.id === "ch3-rivals"}>
                  <div {...stylex.attrs(styles.sandboxBlock)}>
                    <strong {...stylex.attrs(styles.blockLabel)}>
                      Interactive Calibration Bake-Off: Raw GBDT vs. OOF Platt (`PM2`)
                    </strong>
                    <div {...stylex.attrs(styles.linkRow)}>
                      <button
                        type="button"
                        {...stylex.attrs(styles.toggleBtn)}
                        onClick={() => setPlattCalibrated((v) => !v)}
                      >
                        {plattCalibrated()
                          ? "OOF Platt Calibration: ON (PM2)"
                          : "OOF Platt Calibration: OFF (Raw GBDT)"}
                      </button>
                      <span>
                        {plattCalibrated()
                          ? "Predicted/Actual ratio tightens to ~1.015x-1.100x; Sim20 triggers realistic rival pit windows."
                          : "Overconfident ~1.25x probabilities hallucinate phantom midfield undercuts inside Sim20."}
                      </span>
                    </div>
                  </div>
                </Show>

                <Show when={ch.id === "ch4-negative"}>
                  <div {...stylex.attrs(styles.sandboxBlock)}>
                    <strong {...stylex.attrs(styles.blockLabel)}>
                      Interactive Promotion Gate: `SCB1` Prior vs. Rejected `ML-4` GBDT
                    </strong>
                    <div {...stylex.attrs(styles.linkRow)}>
                      <button
                        type="button"
                        {...stylex.attrs(styles.toggleBtn)}
                        onClick={() =>
                          setScModelChoice((m) => (m === "scb1" ? "ml4_gbdt" : "scb1"))
                        }
                      >
                        Selected:{" "}
                        {scModelChoice() === "scb1" ? "SCB1 (Promoted)" : "ML-4 GBDT (Rejected)"}
                      </button>
                      <span>
                        {scModelChoice() === "scb1"
                          ? "SCB1 3-feature regularized baseline: 2025 LogLoss 0.2677, 2026 LogLoss 0.2030 -> Promoted."
                          : "ML-4 10-feature GBDT: 2025 LogLoss 0.3029, 2026 LogLoss 0.2349 -> Blocked by MLflow/holdout gate."}
                      </span>
                    </div>
                  </div>
                </Show>

                <Show when={KAGGLE_LEARN_BY_CHAPTER[ch.id]}>
                  {(kLink) => (
                    <div {...stylex.attrs(styles.block)}>
                      <strong {...stylex.attrs(styles.blockLabel)}>Practice Next (Free)</strong>
                      <a
                        href={kLink().url}
                        target="_blank"
                        rel="noreferrer"
                        {...stylex.attrs(styles.extLink)}
                      >
                        {kLink().label}
                      </a>
                    </div>
                  )}
                </Show>
              </div>
            </details>
          )}
        </For>
      </div>

      <div id="cross-lab-bridges" {...stylex.attrs(styles.bridgesPanel)}>
        <For each={F1_CROSS_LAB_LINKS}>
          {(bridge) => (
            <div {...stylex.attrs(styles.block)}>
              <strong {...stylex.attrs(styles.blockLabel)}>
                Cross-Lab Bridge · {bridge.targetProject}
              </strong>
              <p {...stylex.attrs(styles.blockText)}>{bridge.whyVisit}</p>
              <a
                href={bridge.url}
                target="_blank"
                rel="noreferrer"
                {...stylex.attrs(styles.extLink)}
              >
                {bridge.label}
              </a>
            </div>
          )}
        </For>
      </div>
    </section>
  );
}
