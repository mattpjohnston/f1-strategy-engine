import * as stylex from "@stylexjs/stylex";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { RACE_STORIES } from "../data/stories";
import {
  buildCausalStints,
  compoundColor,
  compoundLetter,
  formatTimingGap,
  summarizeWhatIfPit,
} from "../lib/format";
import { fetchCaseStudyBundle, fetchManifestBundle } from "../lib/raceBundles";
import { isLightTheme, toggleTheme } from "../lib/theme";
import { lightTheme, tokens } from "../styles/tokens.stylex";
import type {
  BenchmarkManifestBundle,
  CameraMode,
  CaseStudyAuditBundle,
  DryCompound,
  ViewMode,
} from "../types";
import { F1TopBar } from "./F1TopBar";
import { LiveWasmSandbox } from "./LiveWasmSandbox";
import { ScoredPaceChart } from "./ScoredPaceChart";
import { TrackWebGPUStage } from "./TrackWebGPUStage";

type DeckTab = "timing" | "simulator" | "evidence";

interface InquiryPrompt {
  readonly id: string;
  readonly label: string;
  readonly question: string;
  readonly slug: string;
  readonly targetLap: number;
  readonly cam: CameraMode;
  readonly deckTab: DeckTab;
}

const FALLBACK_CASES = [
  { slug: "2025_sakhir", label: "2025 Sakhir" },
  { slug: "2025_silverstone", label: "2025 Silverstone" },
  { slug: "2026_madring", label: "2026 Madring" },
  { slug: "2026_mexico_city", label: "2026 Mexico City" },
] as const;

const INQUIRY_PROMPTS: readonly InquiryPrompt[] = [
  {
    id: "silverstone-crossover",
    label: "Test Norris L44 crossover",
    question:
      "Inspect why Lando Norris holds virtual P1 at Lap 39 despite Piastri's road lead (+10s penalty), then sweep Lap 40 to Lap 46 in the simulator.",
    slug: "2025_silverstone",
    targetLap: 39,
    cam: "chase",
    deckTab: "simulator",
  },
  {
    id: "sakhir-traffic",
    label: "Inspect Sakhir undercut traffic",
    question:
      "Freeze Bahrain at Lap 14 in Chase camera and compare live pit-corrected gaps against boxing early into midfield DRS trains on Lap 11.",
    slug: "2025_sakhir",
    targetLap: 14,
    cam: "chase",
    deckTab: "timing",
  },
  {
    id: "honest-rejections",
    label: "Audit 2026 rejected gates",
    question:
      "See how the hybrid pace model adapts cold on unseen Madring while overfit incident trees stay rejected out of sample.",
    slug: "2026_madring",
    targetLap: 11,
    cam: "3d",
    deckTab: "evidence",
  },
];

const MODEL_LABELS: Record<string, string> = {
  "ML-1 Pace + ACI": "Hybrid Pace Forecaster",
  "ML-2A Pit Trigger (PM2)": "Pit-Stop Probability",
  "ML-2B Next Compound (CM1)": "Next Tyre Compound",
  "ML-3A Overtake Prob (OM1)": "Overtake Likelihood",
  "ML-3B Traffic Delay (DM1 vs DB0)": "Blocked Traffic Delay",
  "ML-4 SC/VSC Hazard": "Safety Car Hazard",
  "Sim20 Undercut (UM2)": "20-Car Undercut Strategy",
};

function cleanBenchmarkText(raw: string): string {
  return raw
    .replaceAll("(vs M1)", "(vs Kalman filter)")
    .replaceAll("(OOF Platt)", "(Calibrated odds)")
    .replaceAll("(OOF Temp)", "(Temperature calibrated)")
    .replaceAll("(DB0 linear promoted)", "(Linear baseline kept)")
    .replaceAll("(GBDT vs SCB1)", "(Tree vs hazard prior)")
    .replaceAll("DB0", "Linear")
    .replaceAll("DM1", "Tree")
    .replaceAll("SCB1", "Prior")
    .replaceAll("UB0", "Baseline");
}

const VERDICT_LABELS: Record<string, string> = {
  PASSED: "Promoted",
  NEGATIVE_REJECTED: "Rejected out of sample",
  CONDITIONAL: "Baseline kept",
};

const s = stylex.create({
  page: {
    minHeight: "100vh",
    backgroundColor: tokens.bgCanvas,
    color: tokens.textPrimary,
  },
  main: {
    maxWidth: "1320px",
    margin: "0 auto",
    padding: "24px 28px 80px",
    display: "flex",
    flexDirection: "column",
    gap: "20px",
    "@media (max-width: 720px)": {
      padding: "16px 14px 56px",
      gap: "16px",
    },
  },
  headBand: {
    display: "flex",
    flexDirection: "column",
    gap: "12px",
  },
  h1: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "clamp(1.9rem, 3.2vw, 2.7rem)",
    fontWeight: 700,
    lineHeight: 1.05,
    color: tokens.textPrimary,
  },
  sub: {
    margin: 0,
    fontSize: "14.5px",
    lineHeight: 1.55,
    color: tokens.textMuted,
    maxWidth: "70ch",
  },
  underlineTablist: {
    display: "flex",
    flexWrap: "wrap",
    gap: "18px",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
  },
  underlineTab: {
    position: "relative",
    padding: "9px 2px 11px",
    borderWidth: 0,
    borderBottomWidth: "2px",
    borderBottomStyle: "solid",
    borderBottomColor: "transparent",
    backgroundColor: "transparent",
    color: tokens.textMuted,
    fontSize: "13.5px",
    fontWeight: 600,
    cursor: "pointer",
  },
  underlineTabActive: {
    borderBottomColor: tokens.accentBlue,
    color: tokens.textPrimary,
  },
  inquiryBar: {
    padding: "12px 16px",
    borderRadius: "10px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "12px",
  },
  inquiryBtns: {
    display: "flex",
    flexWrap: "wrap",
    gap: "6px",
  },
  pillBtn: {
    padding: "5px 11px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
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
  stageCard: {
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
  stageToolbar: {
    display: "grid",
    gridTemplateColumns: "auto 1fr auto",
    alignItems: "center",
    gap: "14px",
    "@media (max-width: 820px)": {
      gridTemplateColumns: "1fr",
    },
  },
  ctrlGroup: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
  },
  lapReadout: {
    fontFamily: "var(--font-mono)",
    fontVariantNumeric: "tabular-nums",
    fontSize: "13px",
    fontWeight: 600,
    color: tokens.textPrimary,
    minWidth: "96px",
  },
  statusBadge: {
    padding: "3px 9px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgPanel,
    fontFamily: "var(--font-mono)",
    fontSize: "11.5px",
    fontWeight: 600,
    color: tokens.textPrimary,
  },
  stepsRow: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: "8px",
  },
  stepBtn: {
    textAlign: "left",
    padding: "10px 12px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    color: tokens.textPrimary,
    fontSize: "12.5px",
    lineHeight: 1.45,
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    gap: "3px",
  },
  stepBtnActive: {
    borderColor: tokens.accentPapaya,
    backgroundColor: tokens.bgElevated,
  },
  deckPanel: {
    padding: "18px",
    borderRadius: "10px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexDirection: "column",
    gap: "16px",
  },
  deckHeaderRow: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
  },
  tableWrap: {
    width: "100%",
    overflowX: "auto",
  },
  dataTable: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "13px",
  },
  th: {
    textAlign: "left",
    padding: "8px 10px",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderStrong,
    color: tokens.textMuted,
    fontSize: "12px",
    fontWeight: 600,
    whiteSpace: "nowrap",
  },
  td: {
    padding: "8px 10px",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  tdMono: {
    padding: "8px 10px",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    fontFamily: "var(--font-mono)",
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
  },
  compoundChip: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "22px",
    height: "22px",
    borderRadius: "999px",
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
    fontWeight: 700,
    color: "#11161f",
  },
  stintRow: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
    padding: "6px 0",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    fontSize: "12.5px",
  },
  wallScored: {
    padding: "14px 16px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.wallScoredBorder,
    backgroundColor: tokens.wallScoredBg,
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  wallSim: {
    padding: "14px 16px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "dashed",
    borderColor: tokens.wallSimBorder,
    backgroundColor: tokens.wallSimBg,
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  verdictBadge: {
    display: "inline-block",
    padding: "2px 8px",
    borderRadius: "999px",
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
    fontWeight: 700,
    borderWidth: "1px",
    borderStyle: "solid",
  },
  verdictPass: {
    borderColor: tokens.accentGreen,
    color: tokens.accentGreen,
  },
  verdictReject: {
    borderColor: tokens.accentRed,
    color: tokens.accentRed,
  },
  verdictCond: {
    borderColor: tokens.accentAmber,
    color: tokens.accentAmber,
  },
});

export function PitWallWorkspace() {
  const [manifest, setManifest] = createSignal<BenchmarkManifestBundle | null>(null);
  const [activeSlug, setActiveSlug] = createSignal("2025_sakhir");
  const [bundle, setBundle] = createSignal<CaseStudyAuditBundle | null>(null);
  const [loadError, setLoadError] = createSignal<string | null>(null);

  const [lapIdx, setLapIdx] = createSignal(0);
  const [playing, setPlaying] = createSignal(false);
  const [camMode, setCamMode] = createSignal<CameraMode>("3d");
  const [viewMode, setViewMode] = createSignal<ViewMode>("broadcast");
  const [deckTab, setDeckTab] = createSignal<DeckTab>("timing");
  const [activePromptId, setActivePromptId] = createSignal(INQUIRY_PROMPTS[1].id);
  const [rejoinPitLap, setRejoinPitLap] = createSignal<number | null>(null);

  let playTimer: number | undefined;
  let pendingJump: { lap: number; cam: CameraMode; deckTab: DeckTab } | null = null;

  const loadRace = async (slug: string, m: BenchmarkManifestBundle | null) => {
    setActiveSlug(slug);
    setPlaying(false);
    try {
      setLoadError(null);
      const b = await fetchCaseStudyBundle(slug, m);
      setBundle(b);
      if (pendingJump) {
        const idx = b.lap_timeline.findIndex((f) => f.lap_number === pendingJump!.lap);
        setLapIdx(idx >= 0 ? idx : 0);
        setCamMode(pendingJump.cam);
        setDeckTab(pendingJump.deckTab);
        pendingJump = null;
      } else {
        const decIdx = b.lap_timeline.findIndex((f) => f.lap_number === b.decision_lap);
        setLapIdx(decIdx >= 0 ? decIdx : 0);
      }
      setRejoinPitLap(b.actual_pit_lap ?? null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load race bundle.");
    }
  };

  onSettled(() => {
    void fetchManifestBundle()
      .then((m) => {
        setManifest(m);
        return loadRace(activeSlug(), m);
      })
      .catch(() => loadRace("2025_sakhir", null));

    return () => {
      if (playTimer !== undefined) window.clearInterval(playTimer);
    };
  });

  createEffect(playing, (isPlaying) => {
    if (playTimer !== undefined) {
      window.clearInterval(playTimer);
      playTimer = undefined;
    }
    if (!isPlaying) return;
    playTimer = window.setInterval(() => {
      const b = bundle();
      if (!b || b.lap_timeline.length === 0) return;
      setLapIdx((prev) => {
        if (prev + 1 >= b.lap_timeline.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 340);
  });

  const frames = createMemo(() => bundle()?.lap_timeline ?? []);
  const currentFrame = createMemo(() => frames()[lapIdx()] ?? null);
  const story = createMemo(() => RACE_STORIES[activeSlug()] ?? RACE_STORIES["2025_sakhir"]);
  const activePrompt = createMemo(
    () => INQUIRY_PROMPTS.find((p) => p.id === activePromptId()) ?? INQUIRY_PROMPTS[0],
  );

  const whatIfNote = createMemo(() => {
    const b = bundle();
    const pitLap = rejoinPitLap();
    if (!b || pitLap === null) return null;
    return summarizeWhatIfPit(b.regret_curve, pitLap);
  });

  const causalStints = createMemo(() => buildCausalStints(frames(), lapIdx()));

  const candidateLaps = createMemo(() => {
    const b = bundle();
    if (!b) return [12, 14, 16];
    const laps = b.regret_curve.options
      .map((o) => o.candidate_pit_lap)
      .filter((l): l is number => l !== null);
    return laps.length > 0 ? laps : [b.decision_lap + 2, b.decision_lap + 4];
  });

  const defaultCompound = createMemo<DryCompound>(
    () => bundle()?.regret_curve.options[0]?.next_compound ?? "MEDIUM",
  );

  const visibleCars = createMemo(() => {
    const cars = currentFrame()?.cars ?? [];
    return viewMode() === "broadcast" ? cars.slice(0, 12) : cars;
  });

  const caseTabs = createMemo(() => {
    const m = manifest();
    if (m && m.case_studies.length > 0) {
      return m.case_studies.map((c) => ({ slug: c.slug, label: c.title }));
    }
    return FALLBACK_CASES.map((c) => ({ slug: c.slug, label: c.label }));
  });

  const jumpToPrompt = (p: InquiryPrompt) => {
    setActivePromptId(p.id);
    if (bundle()?.slug === p.slug) {
      const idx = frames().findIndex((f) => f.lap_number === p.targetLap);
      if (idx >= 0) setLapIdx(idx);
      setCamMode(p.cam);
      setDeckTab(p.deckTab);
    } else {
      pendingJump = { lap: p.targetLap, cam: p.cam, deckTab: p.deckTab };
      void loadRace(p.slug, manifest());
    }
  };

  return (
    <div {...stylex.attrs(s.page, isLightTheme() && lightTheme)}>
      <F1TopBar activeRoute="pitwall" isLightTheme={isLightTheme()} onToggleTheme={toggleTheme} />

      <main {...stylex.attrs(s.main)}>
        <section {...stylex.attrs(s.headBand)}>
          <h1 {...stylex.attrs(s.h1)}>Grand Prix Pit Wall</h1>
          <p {...stylex.attrs(s.sub)}>{story().brief}</p>

          {/* Single-row underline tabs across the 4 audited Grand Prix */}
          <div
            id="case-tablist"
            role="tablist"
            aria-label="Grand Prix case studies"
            {...stylex.attrs(s.underlineTablist)}
          >
            <For each={caseTabs()}>
              {(tab) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSlug() === tab.slug ? "true" : "false"}
                  {...stylex.attrs(
                    s.underlineTab,
                    activeSlug() === tab.slug && s.underlineTabActive,
                  )}
                  onClick={() => void loadRace(tab.slug, manifest())}
                >
                  {tab.label}
                </button>
              )}
            </For>
          </div>
        </section>

        {/* Guided Inquiry Prompts */}
        <section {...stylex.attrs(s.inquiryBar)} aria-label="Guided inquiry experiments">
          <div style={{ flex: "1 1 360px" }}>
            <strong style={{ "font-size": "13px" }}>Suggested check: </strong>
            <span style={{ "font-size": "13px", color: "inherit", opacity: 0.8 }}>
              {activePrompt().question}
            </span>
          </div>
          <div {...stylex.attrs(s.inquiryBtns)}>
            <For each={INQUIRY_PROMPTS}>
              {(prompt) => (
                <button
                  type="button"
                  {...stylex.attrs(s.pillBtn, activePromptId() === prompt.id && s.pillBtnActive)}
                  onClick={() => jumpToPrompt(prompt)}
                >
                  {prompt.label}
                </button>
              )}
            </For>
          </div>
        </section>

        <Show when={loadError()}>
          {(err) => <div {...stylex.attrs(s.wallScored)}>Error loading bundle: {err()}</div>}
        </Show>

        {/* Quiet 3D Track Stage + Scrubbing & Story Walkthrough */}
        <section {...stylex.attrs(s.stageCard)} aria-label="3D circuit telemetry and controls">
          <TrackWebGPUStage
            trackSlug={activeSlug()}
            frame={currentFrame()}
            targetDriverNumber={bundle()?.target_driver_number ?? 81}
            camMode={camMode()}
            autoOrbit={playing()}
            rejoinPitLap={rejoinPitLap()}
            rejoinDelayS={whatIfNote()?.delayS ?? 0}
            isLightTheme={isLightTheme()}
            onModeChange={setCamMode}
          />

          <div {...stylex.attrs(s.stageToolbar)}>
            <div {...stylex.attrs(s.ctrlGroup)}>
              <button
                type="button"
                id="btn-play-pause"
                {...stylex.attrs(s.pillBtn)}
                onClick={() => setPlaying((p) => !p)}
              >
                {playing() ? "Pause" : "Play laps"}
              </button>
              <span id="lap-readout" {...stylex.attrs(s.lapReadout)}>
                Lap {currentFrame()?.lap_number ?? "-"} / {bundle()?.total_laps ?? "-"}
              </span>
              <span {...stylex.attrs(s.statusBadge)}>
                {currentFrame()?.track_status ?? "GREEN"}
              </span>
            </div>

            <input
              id="lap-slider"
              type="range"
              aria-label="Select race lap"
              min="0"
              max={Math.max(0, frames().length - 1)}
              step="1"
              value={lapIdx()}
              onInput={(e) => {
                setPlaying(false);
                setLapIdx(Number(e.currentTarget.value));
              }}
            />

            <div {...stylex.attrs(s.ctrlGroup)} role="group" aria-label="Camera perspective">
              <For each={["3d", "chase", "top"] as const}>
                {(mode) => (
                  <button
                    type="button"
                    {...stylex.attrs(s.pillBtn, camMode() === mode && s.pillBtnActive)}
                    onClick={() => setCamMode(mode)}
                  >
                    {mode === "3d" ? "Overview 3D" : mode === "chase" ? "Chase Target" : "Top Map"}
                  </button>
                )}
              </For>
            </div>
          </div>

          <div {...stylex.attrs(s.ctrlGroup)}>
            <span style={{ "font-size": "12.5px", opacity: 0.78 }}>Preview rejoin pit lap:</span>
            <div id="rejoin-pills" {...stylex.attrs(s.inquiryBtns)}>
              <For each={candidateLaps()}>
                {(lap) => (
                  <button
                    type="button"
                    {...stylex.attrs(s.pillBtn, rejoinPitLap() === lap && s.pillBtnActive)}
                    onClick={() => setRejoinPitLap(lap)}
                  >
                    Box L{lap}
                  </button>
                )}
              </For>
            </div>
            <Show when={whatIfNote()}>
              {(note) => <span style={{ "font-size": "12.5px" }}>{note().label}</span>}
            </Show>
          </div>

          <div id="story-steps" {...stylex.attrs(s.stepsRow)}>
            <For each={story().steps}>
              {(step) => (
                <button
                  type="button"
                  {...stylex.attrs(
                    s.stepBtn,
                    currentFrame()?.lap_number === step.lap && s.stepBtnActive,
                  )}
                  onClick={() => {
                    setPlaying(false);
                    const idx = frames().findIndex((f) => f.lap_number === step.lap);
                    if (idx >= 0) setLapIdx(idx);
                    setCamMode(step.camMode);
                  }}
                >
                  <strong>{step.title}</strong>
                  <span>{step.summary}</span>
                </button>
              )}
            </For>
          </div>
        </section>

        {/* Inspection Deck (Single-row underline tabs) */}
        <section {...stylex.attrs(s.deckPanel)} aria-label="Telemetry, simulation and evidence">
          <div {...stylex.attrs(s.deckHeaderRow)}>
            <div role="tablist" aria-label="Inspection views" {...stylex.attrs(s.underlineTablist)}>
              <button
                type="button"
                id="tab-timing"
                role="tab"
                aria-selected={deckTab() === "timing" ? "true" : "false"}
                {...stylex.attrs(s.underlineTab, deckTab() === "timing" && s.underlineTabActive)}
                onClick={() => setDeckTab("timing")}
              >
                Race Timing and Stints
              </button>
              <button
                type="button"
                id="tab-simulator"
                role="tab"
                aria-selected={deckTab() === "simulator" ? "true" : "false"}
                {...stylex.attrs(s.underlineTab, deckTab() === "simulator" && s.underlineTabActive)}
                onClick={() => setDeckTab("simulator")}
              >
                Live Race Simulator
              </button>
              <button
                type="button"
                id="tab-evidence"
                role="tab"
                aria-selected={deckTab() === "evidence" ? "true" : "false"}
                {...stylex.attrs(s.underlineTab, deckTab() === "evidence" && s.underlineTabActive)}
                onClick={() => setDeckTab("evidence")}
              >
                86-Race Evidence Ledger
              </button>
            </div>

            <Show when={deckTab() === "timing"}>
              <div {...stylex.attrs(s.ctrlGroup)} role="group" aria-label="Telemetry detail level">
                <button
                  type="button"
                  id="view-broadcast"
                  {...stylex.attrs(s.pillBtn, viewMode() === "broadcast" && s.pillBtnActive)}
                  onClick={() => setViewMode("broadcast")}
                >
                  Plain English (Top 12)
                </button>
                <button
                  type="button"
                  id="view-engineer"
                  {...stylex.attrs(s.pillBtn, viewMode() === "engineer" && s.pillBtnActive)}
                  onClick={() => setViewMode("engineer")}
                >
                  Engineer (Full 20)
                </button>
              </div>
            </Show>
          </div>

          <Show when={deckTab() === "timing"}>
            <div {...stylex.attrs(s.tableWrap)} data-table-wrapper="timing">
              <table {...stylex.attrs(s.dataTable)} data-table="timing">
                <thead>
                  <tr>
                    <th {...stylex.attrs(s.th)}>Pos</th>
                    <th {...stylex.attrs(s.th)}>Virtual</th>
                    <th {...stylex.attrs(s.th)}>Driver</th>
                    <th {...stylex.attrs(s.th)}>Tyre</th>
                    <th {...stylex.attrs(s.th)}>Gap</th>
                    <th {...stylex.attrs(s.th)}>H+5 Forecast</th>
                    <th {...stylex.attrs(s.th)}>Pit Risk</th>
                    <Show when={viewMode() === "engineer"}>
                      <th {...stylex.attrs(s.th)}>Deg Slope</th>
                      <th {...stylex.attrs(s.th)}>Penalties</th>
                    </Show>
                  </tr>
                </thead>
                <tbody id="timing-body">
                  <For each={visibleCars()}>
                    {(car, i) => (
                      <tr>
                        <td {...stylex.attrs(s.tdMono)}>P{car.live_position}</td>
                        <td {...stylex.attrs(s.tdMono)}>VP{car.pit_corrected_position}</td>
                        <td {...stylex.attrs(s.td)}>
                          <strong>{car.driver_code}</strong>{" "}
                          <span style={{ opacity: 0.72, "font-size": "12px" }}>
                            {car.team_name}
                          </span>
                        </td>
                        <td {...stylex.attrs(s.td)}>
                          <span
                            {...stylex.attrs(s.compoundChip)}
                            style={{ "background-color": compoundColor(car.compound) }}
                          >
                            {compoundLetter(car.compound)}
                          </span>{" "}
                          <span class="mono">L{car.tyre_age}</span>
                        </td>
                        <td {...stylex.attrs(s.tdMono)}>
                          {formatTimingGap(car, i(), visibleCars(), "leader")}
                        </td>
                        <td {...stylex.attrs(s.tdMono)}>
                          {car.pred_lap_h5_s !== null
                            ? `${car.pred_lap_h5_s.toFixed(2)}s +/- ${(car.pred_lap_h5_hw80_s ?? 0).toFixed(2)}`
                            : "-"}
                        </td>
                        <td {...stylex.attrs(s.tdMono)}>
                          {car.pit_next_lap_prob !== null
                            ? `${(car.pit_next_lap_prob * 100).toFixed(1)}%`
                            : "-"}
                        </td>
                        <Show when={viewMode() === "engineer"}>
                          <td {...stylex.attrs(s.tdMono)}>
                            {car.deg_slope_mean !== null
                              ? `${car.deg_slope_mean >= 0 ? "+" : ""}${car.deg_slope_mean.toFixed(3)}s`
                              : "-"}
                          </td>
                          <td {...stylex.attrs(s.tdMono)}>
                            {car.unserved_penalty_s > 0
                              ? `+${car.unserved_penalty_s.toFixed(0)}s`
                              : "-"}
                          </td>
                        </Show>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>

            <Show when={viewMode() === "engineer"}>
              <div id="stint-rows">
                <For each={visibleCars().slice(0, 8)}>
                  {(car) => (
                    <div {...stylex.attrs(s.stintRow)}>
                      <strong class="mono" style={{ width: "44px" }}>
                        {car.driver_code}
                      </strong>
                      <For each={causalStints().get(car.driver_number) ?? []}>
                        {(seg) => (
                          <span
                            class="mono"
                            style={{
                              padding: "2px 8px",
                              "border-radius": "6px",
                              border: "1px solid currentColor",
                              "font-size": "11.5px",
                            }}
                          >
                            {seg.compound} (L{seg.startLap} to L{seg.endLap})
                          </span>
                        )}
                      </For>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </Show>

          <Show when={deckTab() === "simulator"}>
            <div {...stylex.attrs(s.wallSim)}>
              <strong>Counterfactual Simulations (Not Observed Historical Reality)</strong>
              <span style={{ "font-size": "13.5px" }}>{story().verdict}</span>
              <Show when={bundle()}>
                {(b) => (
                  <>
                    <LiveWasmSandbox
                      grid={b().sim_grid}
                      defaultDriverNumber={b().target_driver_number}
                      defaultCompound={defaultCompound()}
                      candidateLaps={candidateLaps()}
                      actualPitLap={b().actual_pit_lap}
                      onSelectPitLap={(lap) => setRejoinPitLap(lap)}
                    />

                    <Show when={b().joint_strategy_options.length > 0}>
                      <div {...stylex.attrs(s.tableWrap)}>
                        <table {...stylex.attrs(s.dataTable)}>
                          <thead>
                            <tr>
                              <th {...stylex.attrs(s.th)}>Pre-exported plan</th>
                              <th {...stylex.attrs(s.th)}>Stop 1</th>
                              <th {...stylex.attrs(s.th)}>Stop 2</th>
                              <th {...stylex.attrs(s.th)}>Exp Pos</th>
                              <th {...stylex.attrs(s.th)}>Exp Pts</th>
                              <th {...stylex.attrs(s.th)}>Traffic Loss</th>
                            </tr>
                          </thead>
                          <tbody>
                            <For each={b().joint_strategy_options}>
                              {(opt) => (
                                <tr>
                                  <td {...stylex.attrs(s.td)}>{opt.plan_label}</td>
                                  <td {...stylex.attrs(s.tdMono)}>
                                    L{opt.stop1_lap} {opt.stop1_compound}
                                  </td>
                                  <td {...stylex.attrs(s.tdMono)}>
                                    {opt.stop2_lap
                                      ? `L${opt.stop2_lap} ${opt.stop2_compound}`
                                      : "1-Stop"}
                                  </td>
                                  <td {...stylex.attrs(s.tdMono)}>
                                    P{opt.expected_finish_pos.toFixed(2)}
                                  </td>
                                  <td {...stylex.attrs(s.tdMono)}>
                                    {opt.expected_points.toFixed(2)}
                                  </td>
                                  <td {...stylex.attrs(s.tdMono)}>
                                    {opt.expected_traffic_delay_s.toFixed(2)}s
                                  </td>
                                </tr>
                              )}
                            </For>
                          </tbody>
                        </table>
                      </div>
                    </Show>
                  </>
                )}
              </Show>
            </div>
          </Show>

          <Show when={deckTab() === "evidence"}>
            <div {...stylex.attrs(s.wallScored)}>
              <strong>Scored Ex-Ante Observations (Measured Against Actual Laps)</strong>
              <Show when={bundle()}>
                {(b) => (
                  <ScoredPaceChart
                    points={b().scored_target_h5}
                    decisionLap={b().decision_lap}
                    circuit={b().circuit}
                  />
                )}
              </Show>
            </div>

            <Show when={manifest()}>
              {(m) => (
                <div {...stylex.attrs(s.tableWrap)} data-table-wrapper="benchmark">
                  <table {...stylex.attrs(s.dataTable)} data-table="benchmark">
                    <thead>
                      <tr>
                        <th {...stylex.attrs(s.th)}>Component</th>
                        <th {...stylex.attrs(s.th)}>Task</th>
                        <th {...stylex.attrs(s.th)}>Unseen 2025 ({m().n_races_2025} races)</th>
                        <th {...stylex.attrs(s.th)}>Reg-shift 2026 ({m().n_races_2026} races)</th>
                        <th {...stylex.attrs(s.th)}>Promotion Gate</th>
                      </tr>
                    </thead>
                    <tbody id="benchmark-body">
                      <For each={m().models}>
                        {(row) => (
                          <tr>
                            <td {...stylex.attrs(s.td)}>
                              <strong>{MODEL_LABELS[row.model_id] ?? row.model_id}</strong>
                            </td>
                            <td {...stylex.attrs(s.td)}>{cleanBenchmarkText(row.task)}</td>
                            <td {...stylex.attrs(s.tdMono)}>
                              {cleanBenchmarkText(row.split_2025)}
                            </td>
                            <td {...stylex.attrs(s.tdMono)}>
                              {cleanBenchmarkText(row.split_2026)}
                            </td>
                            <td {...stylex.attrs(s.td)}>
                              <span
                                {...stylex.attrs(
                                  s.verdictBadge,
                                  row.verdict === "PASSED" && s.verdictPass,
                                  row.verdict === "NEGATIVE_REJECTED" && s.verdictReject,
                                  row.verdict === "CONDITIONAL" && s.verdictCond,
                                )}
                              >
                                {VERDICT_LABELS[row.verdict] ?? row.verdict}
                              </span>
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              )}
            </Show>
          </Show>
        </section>
      </main>
    </div>
  );
}
