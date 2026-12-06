import * as stylex from "@stylexjs/stylex";
import { Link } from "@tanstack/solid-router";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { createLocalProgressStore } from "../lib/progressStore";
import { isLightTheme } from "../lib/theme";
import { tokens } from "../styles/tokens.stylex";
import type { CaseStudyAuditBundle } from "../types";
import { TrackWebGPUStage } from "./TrackWebGPUStage";

export interface Unit1Lap {
  readonly lap_number: number;
  readonly lap_time_s: number;
  readonly compound: string;
  readonly stint_number: number;
  readonly tyre_age: number;
  readonly is_lap1: boolean;
  readonly is_pit_lap: boolean;
  readonly is_sc_lap: boolean;
  readonly gap_ahead_s: number | null;
  readonly position: number;
  readonly fuel_correction_s: number;
}

export interface Unit1Driver {
  readonly driver_number: number;
  readonly driver_code: string;
  readonly team_name: string;
  readonly team_color: string;
  readonly laps: readonly Unit1Lap[];
}

export interface Unit1TelemetryBundle {
  readonly race: string;
  readonly year: number;
  readonly circuit: string;
  readonly total_laps: number;
  readonly fuel_effect_s_per_lap: number;
  readonly drivers: readonly Unit1Driver[];
}

export interface SignalsNoiseLabProps {
  readonly caseBundle: CaseStudyAuditBundle | null;
}

const progressStore = createLocalProgressStore();

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1] ?? sorted[base];
  return sorted[base] + rest * (next - sorted[base]);
}

function summarizeNumbers(values: readonly number[]) {
  if (values.length === 0) {
    return { n: 0, mean: 0, median: 0, std: 0, iqr: 0, q25: 0, q75: 0, min: 0, max: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((acc, v) => acc + v, 0) / n;
  const median = quantile(sorted, 0.5);
  const q25 = quantile(sorted, 0.25);
  const q75 = quantile(sorted, 0.75);
  const iqr = q75 - q25;
  const variance = sorted.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / n;
  return {
    n,
    mean,
    median,
    std: Math.sqrt(variance),
    iqr,
    q25,
    q75,
    min: sorted[0],
    max: sorted[n - 1],
  };
}

function olsSlope(points: readonly { x: number; y: number }[]) {
  if (points.length < 2) return { slope: 0, intercept: points[0]?.y ?? 0 };
  const n = points.length;
  const meanX = points.reduce((a, p) => a + p.x, 0) / n;
  const meanY = points.reduce((a, p) => a + p.y, 0) / n;
  let num = 0;
  let den = 0;
  for (const p of points) {
    const dx = p.x - meanX;
    num += dx * (p.y - meanY);
    den += dx * dx;
  }
  const slope = den > 1e-9 ? num / den : 0;
  return { slope, intercept: meanY - slope * meanX };
}

const s = stylex.create({
  shell: {
    maxWidth: "1360px",
    margin: "0 auto",
    padding: "24px 28px 80px",
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.32fr) minmax(340px, 0.92fr)",
    gap: "24px",
    alignItems: "start",
    "@media (max-width: 1020px)": {
      gridTemplateColumns: "1fr",
      padding: "16px 14px 56px",
    },
  },
  column: {
    display: "flex",
    flexDirection: "column",
    gap: "20px",
  },
  stickyStageWrap: {
    position: "sticky",
    top: "72px",
    display: "flex",
    flexDirection: "column",
    gap: "12px",
    "@media (max-width: 1020px)": {
      position: "static",
    },
  },
  stageCard: {
    borderRadius: "12px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    padding: "14px",
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  stageBar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "8px",
  },
  stageCanvasBox: {
    height: "420px",
    borderRadius: "10px",
    overflow: "hidden",
  },
  chapterCard: {
    padding: "20px 22px",
    borderRadius: "12px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    display: "flex",
    flexDirection: "column",
    gap: "14px",
  },
  eyebrow: {
    fontFamily: "var(--font-mono)",
    fontSize: "11.5px",
    fontWeight: 600,
    color: tokens.accentPapaya,
    textTransform: "uppercase",
    letterSpacing: "0.05em",
  },
  h1: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "clamp(1.85rem, 3vw, 2.55rem)",
    lineHeight: 1.02,
    letterSpacing: "-0.015em",
    color: tokens.textPrimary,
  },
  h2: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "1.45rem",
    lineHeight: 1.15,
    color: tokens.textPrimary,
  },
  prose: {
    margin: 0,
    fontSize: "14.5px",
    lineHeight: 1.6,
    color: tokens.textMuted,
  },
  topControls: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "10px",
  },
  segmentedGroup: {
    display: "inline-flex",
    padding: "2px",
    borderRadius: "999px",
    backgroundColor: tokens.bgSurface,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    gap: "2px",
  },
  segBtn: {
    padding: "5px 12px",
    borderRadius: "999px",
    borderWidth: 0,
    backgroundColor: "transparent",
    color: tokens.textMuted,
    fontSize: "12.5px",
    fontWeight: 600,
    cursor: "pointer",
  },
  segBtnActive: {
    backgroundColor: tokens.bgElevated,
    color: tokens.textPrimary,
  },
  glossaryRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
  },
  glossaryBtn: {
    padding: "4px 10px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  glossaryPop: {
    maxWidth: "360px",
    padding: "12px 14px",
    borderRadius: "10px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgElevated,
    color: tokens.textPrimary,
    fontSize: "13px",
    lineHeight: 1.5,
  },
  statsRow: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
    gap: "8px",
  },
  statPill: {
    padding: "9px 11px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexDirection: "column",
    gap: "3px",
  },
  statLabel: {
    fontSize: "11px",
    color: tokens.textSubtle,
    fontWeight: 600,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
  },
  statVal: {
    fontFamily: "var(--font-mono)",
    fontSize: "15px",
    fontWeight: 700,
    color: tokens.textPrimary,
  },
  predictBox: {
    padding: "14px",
    borderRadius: "10px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.accentPapaya,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexDirection: "column",
    gap: "10px",
  },
  choiceBtn: {
    textAlign: "left",
    padding: "10px 12px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    color: tokens.textPrimary,
    fontSize: "13.5px",
    cursor: "pointer",
  },
  choiceCorrect: {
    borderColor: tokens.accentGreen,
    backgroundColor: tokens.bgElevated,
  },
  choiceWrong: {
    borderColor: tokens.accentRed,
    backgroundColor: tokens.bgElevated,
  },
  checksRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "10px",
  },
  checkLabel: {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    padding: "7px 11px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    fontSize: "13px",
    fontWeight: 600,
    color: tokens.textPrimary,
    cursor: "pointer",
  },
  chartCard: {
    padding: "12px",
    borderRadius: "10px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  primaryBtn: {
    display: "inline-flex",
    alignItems: "center",
    padding: "10px 18px",
    borderRadius: "8px",
    borderWidth: 0,
    backgroundColor: tokens.accentBlue,
    color: "#ffffff",
    fontSize: "13.5px",
    fontWeight: 700,
    cursor: "pointer",
    textDecoration: "none",
  },
  toggleBtn: {
    display: "inline-flex",
    alignItems: "center",
    padding: "8px 14px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  },
  toggleBtnOn: {
    borderColor: tokens.accentCyan,
    backgroundColor: tokens.bgElevated,
  },
  sliderRow: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
  },
  sliderHead: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: "13px",
    fontWeight: 600,
    color: tokens.textPrimary,
  },
  tableWrap: {
    overflowX: "auto",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "13px",
  },
  th: {
    textAlign: "left",
    padding: "8px 10px",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    color: tokens.textMuted,
    fontSize: "11.5px",
    fontWeight: 600,
  },
  td: {
    padding: "8px 10px",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    color: tokens.textPrimary,
  },
});

const GLOSSARY_TERMS = [
  {
    id: "gloss-median",
    term: "Median",
    body: "The middle value once numbers are sorted. One 120s pit-stop lap leaves the median unchanged while pulling the raw average sharply upward.",
  },
  {
    id: "gloss-iqr",
    term: "Interquartile Range (IQR)",
    body: "Spread between the 75th and 25th percentiles (middle half of the laps), measuring typical lap-to-lap consistency without outlier distortion.",
  },
  {
    id: "gloss-dirty-air",
    term: "Dirty air",
    body: "Turbulent wake behind a leading car that cuts front wing grip, forcing drivers to slide more and run slower, noisier lap times.",
  },
  {
    id: "gloss-confounder",
    term: "Confounding trend",
    body: "A second effect moving alongside your target variable. Burning fuel speeds a car up by ~0.06 s/lap at the same time tyre rubber wears down.",
  },
] as const;

export function SignalsNoiseLab(props: SignalsNoiseLabProps) {
  const [unit1Data, setUnit1Data] = createSignal<Unit1TelemetryBundle | null>(null);
  const [fetchErr, setFetchErr] = createSignal<string | null>(null);
  const [depth, setDepth] = createSignal<"plain" | "engineer">("plain");
  const [selectedLap, setSelectedLap] = createSignal<number>(14);

  // Chapter 1 Predict-Before-Seeing
  const [rawPrediction, setRawPrediction] = createSignal<string | null>(null);
  const [predictionLocked, setPredictionLocked] = createSignal(false);

  // Chapter 2 Outlier Filters
  const [excludeLap1, setExcludeLap1] = createSignal(false);
  const [excludePit, setExcludePit] = createSignal(false);
  const [excludeSc, setExcludeSc] = createSignal(false);

  // Chapter 3 Dirty Air Threshold
  const [wakeGapS, setWakeGapS] = createSignal(1.6);

  // Chapter 4 Fuel Confounding
  const [stintDriverCode, setStintDriverCode] = createSignal<"PIA" | "NOR">("PIA");
  const [applyFuelCorrection, setApplyFuelCorrection] = createSignal(false);

  // Chapter 5 Checkpoint
  const [unit1Quiz, setUnit1Quiz] = createSignal<string | null>(null);

  onSettled(() => {
    void progressStore.load().then((snap) => {
      if (snap.preferences?.["depthMode"] === "engineer") setDepth("engineer");
      const savedPred = snap.decisions["unit1-raw-mean-guess"]?.chosenOption;
      if (savedPred) {
        setRawPrediction(savedPred);
        setPredictionLocked(true);
      }
      const savedQuiz = snap.decisions["unit1-confounding-check"]?.chosenOption;
      if (savedQuiz) setUnit1Quiz(savedQuiz);
    });
    void progressStore.setPreference("lastRoute", "/labs/signals-and-noise");

    void fetch("/bundles/unit1_signals_noise.json")
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load Unit 1 telemetry (${res.status})`);
        return res.json() as Promise<Unit1TelemetryBundle>;
      })
      .then((json) => setUnit1Data(json))
      .catch((err: unknown) =>
        setFetchErr(err instanceof Error ? err.message : "Could not load Unit 1 telemetry"),
      );
  });

  const setAndSaveDepth = (next: "plain" | "engineer") => {
    setDepth(next);
    void progressStore.setPreference("depthMode", next);
  };

  const piastri = createMemo(
    () => unit1Data()?.drivers.find((d) => d.driver_code === "PIA") ?? null,
  );
  const norris = createMemo(
    () => unit1Data()?.drivers.find((d) => d.driver_code === "NOR") ?? null,
  );

  const rawStats = createMemo(() => {
    const laps = piastri()?.laps ?? [];
    return summarizeNumbers(laps.map((l) => l.lap_time_s));
  });

  const filteredLaps = createMemo(() => {
    const laps = piastri()?.laps ?? [];
    return laps.filter((l) => {
      if (excludeLap1() && l.is_lap1) return false;
      if (excludePit() && l.is_pit_lap) return false;
      if (excludeSc() && l.is_sc_lap) return false;
      return true;
    });
  });

  const filteredStats = createMemo(() => summarizeNumbers(filteredLaps().map((l) => l.lap_time_s)));

  // Histogram across 94s to 104s (20 bins of 0.5s)
  const histogramBins = createMemo(() => {
    const start = 94.0;
    const step = 0.5;
    const nBins = 20;
    const counts = Array.from({ length: nBins }, () => 0);
    let aboveMax = 0;
    for (const lp of filteredLaps()) {
      const idx = Math.floor((lp.lap_time_s - start) / step);
      if (idx >= 0 && idx < nBins) counts[idx] += 1;
      else if (lp.lap_time_s >= start + nBins * step) aboveMax += 1;
    }
    const maxCount = Math.max(1, ...counts);
    return {
      bins: counts.map((count, idx) => ({
        lo: start + idx * step,
        count,
        ratio: count / maxCount,
      })),
      aboveMax,
    };
  });

  // Chapter 3 Dirty air stats on Lando Norris clean green laps
  const wakeAnalysis = createMemo(() => {
    const laps = (norris()?.laps ?? []).filter(
      (l) => !l.is_lap1 && !l.is_pit_lap && !l.is_sc_lap && l.gap_ahead_s !== null,
    );
    const thresh = wakeGapS();
    const dirty: number[] = [];
    const clean: number[] = [];
    for (const l of laps) {
      const adjPace = l.lap_time_s + l.fuel_correction_s;
      if ((l.gap_ahead_s ?? 99) <= thresh) dirty.push(adjPace);
      else clean.push(adjPace);
    }
    return {
      dirty: summarizeNumbers(dirty),
      clean: summarizeNumbers(clean),
      penaltyS: summarizeNumbers(dirty).median - summarizeNumbers(clean).median,
    };
  });

  // Chapter 4 Fuel Confounding on Stint 2 clean laps
  const stint2Series = createMemo(() => {
    const drv = unit1Data()?.drivers.find((d) => d.driver_code === stintDriverCode());
    const laps = (drv?.laps ?? []).filter(
      (l) =>
        l.stint_number === 2 &&
        !l.is_pit_lap &&
        !l.is_sc_lap &&
        (l.gap_ahead_s === null || l.gap_ahead_s > 1.5),
    );
    const points = laps.map((l) => ({
      lap: l.lap_number,
      age: l.tyre_age,
      raw: l.lap_time_s,
      adjusted: l.lap_time_s + l.fuel_correction_s,
    }));
    const rawFit = olsSlope(points.map((p) => ({ x: p.age, y: p.raw })));
    const adjFit = olsSlope(points.map((p) => ({ x: p.age, y: p.adjusted })));
    return { points, rawFit, adjFit };
  });

  // Chapter 5 Driver comparison (clean air > 1.5s, fuel-adjusted, clean green laps)
  const driverSummaries = createMemo(() => {
    const drivers = unit1Data()?.drivers ?? [];
    return drivers.map((d) => {
      const cleanValues = d.laps
        .filter(
          (l) =>
            !l.is_lap1 &&
            !l.is_pit_lap &&
            !l.is_sc_lap &&
            (l.gap_ahead_s === null || l.gap_ahead_s > 1.5),
        )
        .map((l) => Number((l.lap_time_s + l.fuel_correction_s).toFixed(3)));
      return {
        code: d.driver_code,
        team: d.team_name,
        color: d.team_color,
        stats: summarizeNumbers(cleanValues),
      };
    });
  });

  const activeStageFrame = createMemo(() => {
    const b = props.caseBundle;
    if (!b || b.lap_timeline.length === 0) return null;
    return b.lap_timeline.find((f) => f.lap_number === selectedLap()) ?? b.lap_timeline[0] ?? null;
  });

  const commitRawPrediction = (choice: string) => {
    setRawPrediction(choice);
    setPredictionLocked(true);
    void progressStore.recordDecision("unit1-raw-mean-guess", choice);
  };

  const commitQuiz = (choice: string) => {
    setUnit1Quiz(choice);
    void progressStore.recordDecision("unit1-confounding-check", choice);
  };

  return (
    <div {...stylex.attrs(s.shell)}>
      <div {...stylex.attrs(s.column)}>
        {/* Header & Depth Controls */}
        <article {...stylex.attrs(s.chapterCard)}>
          <div {...stylex.attrs(s.topControls)}>
            <span {...stylex.attrs(s.eyebrow)}>
              Unit 1 Foundations of Data | 2025 Bahrain Grand Prix
            </span>
            <div {...stylex.attrs(s.segmentedGroup)} role="group" aria-label="Explanation depth">
              <button
                type="button"
                id="depth-plain"
                aria-pressed={depth() === "plain" ? "true" : "false"}
                {...stylex.attrs(s.segBtn, depth() === "plain" && s.segBtnActive)}
                onClick={() => setAndSaveDepth("plain")}
              >
                Plain English
              </button>
              <button
                type="button"
                id="depth-engineer"
                aria-pressed={depth() === "engineer" ? "true" : "false"}
                {...stylex.attrs(s.segBtn, depth() === "engineer" && s.segBtnActive)}
                onClick={() => setAndSaveDepth("engineer")}
              >
                Engineer
              </button>
            </div>
          </div>

          <h1 {...stylex.attrs(s.h1)}>Signals, Noise &amp; Outliers</h1>
          <p {...stylex.attrs(s.prose)}>
            Every machine learning model in sport fails if it treats raw stopwatch numbers as pure
            car speed. Across 57 real laps from Bahrain 2025, separate genuine car pace from pit
            stops, Safety Cars, turbulent dirty air, and burning fuel weight. Click any lap point to
            move the 3D circuit view on the right.
          </p>

          <div {...stylex.attrs(s.glossaryRow)}>
            <For each={GLOSSARY_TERMS}>
              {(entry) => (
                <>
                  <button type="button" {...stylex.attrs(s.glossaryBtn)} popovertarget={entry.id}>
                    {entry.term}
                  </button>
                  <div id={entry.id} popover="auto" {...stylex.attrs(s.glossaryPop)}>
                    <strong>{entry.term}.</strong> {entry.body}
                  </div>
                </>
              )}
            </For>
          </div>
          <Show when={fetchErr()}>
            {(err) => <p {...stylex.attrs(s.prose)}>Telemetry notice {err()}</p>}
          </Show>
        </article>

        {/* Chapter 1: Why Raw Averages Lie */}
        <section {...stylex.attrs(s.chapterCard)} aria-label="Chapter 1 Why raw averages lie">
          <span {...stylex.attrs(s.eyebrow)}>Chapter 01 | Predict before seeing</span>
          <h2 {...stylex.attrs(s.h2)}>1. Why raw averages lie</h2>
          <p {...stylex.attrs(s.prose)}>
            {depth() === "plain"
              ? "Oscar Piastri won the 2025 Bahrain Grand Prix cleanly from pole. If you feed all 57 of his timing-loop laps directly into a simple arithmetic mean, pit-lane visits and a slow Safety Car sit right next to flying laps."
              : "Sample mean minimization (squared L2 loss) assigns quadratic leverage to extreme tails, whereas median minimization (L1 loss) resists heavy contamination until breakdown at 50% outliers."}
          </p>

          <div {...stylex.attrs(s.predictBox)}>
            <strong style={{ "font-size": "14px" }}>
              Your call first: how badly do unfiltered laps distort Piastri&apos;s raw mean compared
              with his typical median lap?
            </strong>
            <button
              type="button"
              id="btn-predict-close"
              {...stylex.attrs(s.choiceBtn, rawPrediction() === "close" && s.choiceWrong)}
              onClick={() => commitRawPrediction("close")}
            >
              Barely any difference (~0.3 s), because most laps are racing laps.
            </button>
            <button
              type="button"
              id="btn-predict-big"
              {...stylex.attrs(s.choiceBtn, rawPrediction() === "big" && s.choiceCorrect)}
              onClick={() => commitRawPrediction("big")}
            >
              More than +2.0 s slower mean, pulled up by pit stops and Safety Car tails.
            </button>
          </div>

          <Show when={predictionLocked() && piastri()}>
            {(pia) => {
              const laps = pia().laps;
              const minT = 93;
              const maxT = 132;
              const mapX = (lap: number) => 42 + ((lap - 1) / 56) * 560;
              const mapY = (t: number) =>
                195 - ((Math.min(maxT, Math.max(minT, t)) - minT) / (maxT - minT)) * 165;
              const diff = rawStats().mean - rawStats().median;

              return (
                <>
                  <div {...stylex.attrs(s.statsRow)}>
                    <div {...stylex.attrs(s.statPill)}>
                      <span {...stylex.attrs(s.statLabel)}>Raw Mean (57 laps)</span>
                      <span {...stylex.attrs(s.statVal)}>{rawStats().mean.toFixed(2)} s</span>
                    </div>
                    <div {...stylex.attrs(s.statPill)}>
                      <span {...stylex.attrs(s.statLabel)}>Raw Median</span>
                      <span {...stylex.attrs(s.statVal)}>{rawStats().median.toFixed(2)} s</span>
                    </div>
                    <div {...stylex.attrs(s.statPill)}>
                      <span {...stylex.attrs(s.statLabel)}>Mean Inflation</span>
                      <span {...stylex.attrs(s.statVal)}>+{diff.toFixed(2)} s</span>
                    </div>
                  </div>

                  <div {...stylex.attrs(s.chartCard)}>
                    <strong style={{ "font-size": "13px" }}>
                      Piastri (#81) Unfiltered Lap Times (click any circle to sync 3D Lap{" "}
                      {selectedLap()})
                    </strong>
                    <svg viewBox="0 0 620 220" width="100%" role="img" aria-label="Piastri 57 laps">
                      {[95, 100, 110, 120, 130].map((sec) => {
                        const y = mapY(sec);
                        return (
                          <g>
                            <line
                              x1="42"
                              y1={y}
                              x2="602"
                              y2={y}
                              stroke="currentColor"
                              stroke-opacity="0.14"
                              stroke-dasharray="3 4"
                            />
                            <text x="6" y={y + 4} font-size="10" fill="currentColor" opacity="0.7">
                              {sec}s
                            </text>
                          </g>
                        );
                      })}
                      <line
                        x1="42"
                        y1={mapY(rawStats().mean)}
                        x2="602"
                        y2={mapY(rawStats().mean)}
                        stroke="#fb923c"
                        stroke-width="1.5"
                        stroke-dasharray="5 4"
                      />
                      <line
                        x1="42"
                        y1={mapY(rawStats().median)}
                        x2="602"
                        y2={mapY(rawStats().median)}
                        stroke="#2dd4bf"
                        stroke-width="1.5"
                      />
                      <For each={laps}>
                        {(lp) => {
                          const fill = lp.is_pit_lap
                            ? "#ef4444"
                            : lp.is_sc_lap || lp.is_lap1
                              ? "#f59e0b"
                              : "#2dd4bf";
                          return (
                            <circle
                              cx={mapX(lp.lap_number)}
                              cy={mapY(lp.lap_time_s)}
                              r={selectedLap() === lp.lap_number ? 5.5 : 3.8}
                              fill={fill}
                              stroke="#ffffff"
                              stroke-width={selectedLap() === lp.lap_number ? 1.8 : 0.6}
                              style={{ cursor: "pointer" }}
                              onClick={() => setSelectedLap(lp.lap_number)}
                            >
                              <title>{`Lap ${lp.lap_number}: ${lp.lap_time_s.toFixed(3)}s`}</title>
                            </circle>
                          );
                        }}
                      </For>
                    </svg>
                  </div>
                </>
              );
            }}
          </Show>
        </section>

        {/* Chapter 2: Filtering Outliers Step by Step */}
        <section {...stylex.attrs(s.chapterCard)} aria-label="Chapter 2 Filtering outliers">
          <span {...stylex.attrs(s.eyebrow)}>Chapter 02 | Outlier removal</span>
          <h2 {...stylex.attrs(s.h2)}>2. Isolate true racing laps step by step</h2>
          <p {...stylex.attrs(s.prose)}>
            {depth() === "plain"
              ? "Toggle each race distortion off one at a time and watch both the summary statistics and the histogram settle into one tight distribution."
              : "Notice how standard deviation drops sharply as heavy upper-tail mixture components are excised, bringing the sample mean and median within hundredths of a second."}
          </p>

          <div {...stylex.attrs(s.checksRow)}>
            <label {...stylex.attrs(s.checkLabel)}>
              <input
                type="checkbox"
                id="chk-lap1"
                checked={excludeLap1()}
                onChange={(e) => setExcludeLap1(e.currentTarget.checked)}
              />
              Exclude Lap 1 standing start
            </label>
            <label {...stylex.attrs(s.checkLabel)}>
              <input
                type="checkbox"
                id="chk-pit"
                checked={excludePit()}
                onChange={(e) => setExcludePit(e.currentTarget.checked)}
              />
              Exclude Pit in/out laps
            </label>
            <label {...stylex.attrs(s.checkLabel)}>
              <input
                type="checkbox"
                id="chk-sc"
                checked={excludeSc()}
                onChange={(e) => setExcludeSc(e.currentTarget.checked)}
              />
              Exclude Safety Car laps
            </label>
          </div>

          <div {...stylex.attrs(s.statsRow)}>
            <div {...stylex.attrs(s.statPill)}>
              <span {...stylex.attrs(s.statLabel)}>Kept Laps</span>
              <span id="kept-laps-val" {...stylex.attrs(s.statVal)}>
                {filteredStats().n} / 57
              </span>
            </div>
            <div {...stylex.attrs(s.statPill)}>
              <span {...stylex.attrs(s.statLabel)}>Mean / Median</span>
              <span {...stylex.attrs(s.statVal)}>
                {filteredStats().mean.toFixed(2)} / {filteredStats().median.toFixed(2)} s
              </span>
            </div>
            <div {...stylex.attrs(s.statPill)}>
              <span {...stylex.attrs(s.statLabel)}>Std Dev</span>
              <span {...stylex.attrs(s.statVal)}>{filteredStats().std.toFixed(2)} s</span>
            </div>
            <div {...stylex.attrs(s.statPill)}>
              <span {...stylex.attrs(s.statLabel)}>IQR</span>
              <span {...stylex.attrs(s.statVal)}>{filteredStats().iqr.toFixed(2)} s</span>
            </div>
          </div>

          <div {...stylex.attrs(s.chartCard)}>
            <strong style={{ "font-size": "13px" }}>
              Lap-Time Distribution 94.0s to 104.0s ({histogramBins().aboveMax} slow laps &gt;104s
              outside axis)
            </strong>
            <svg viewBox="0 0 600 135" width="100%" role="img" aria-label="Filtered histogram">
              <For each={histogramBins().bins}>
                {(bin, idx) => {
                  const barW = 24;
                  const x = 18 + idx() * 28;
                  const barH = Math.round(bin.ratio * 92);
                  return (
                    <g>
                      <rect
                        x={x}
                        y={104 - barH}
                        width={barW}
                        height={barH}
                        rx="3"
                        fill="#3b82f6"
                        opacity="0.88"
                      />
                      {idx() % 4 === 0 ? (
                        <text x={x} y="122" font-size="10" fill="currentColor" opacity="0.72">
                          {bin.lo.toFixed(0)}s
                        </text>
                      ) : null}
                    </g>
                  );
                }}
              </For>
            </svg>
          </div>
        </section>

        {/* Chapter 3: Dirty Air Wake */}
        <section {...stylex.attrs(s.chapterCard)} aria-label="Chapter 3 Dirty air">
          <span {...stylex.attrs(s.eyebrow)}>Chapter 03 | Hidden regime noise</span>
          <h2 {...stylex.attrs(s.h2)}>3. Hidden noise inside clean laps (Dirty Air)</h2>
          <p {...stylex.attrs(s.prose)}>
            {depth() === "plain"
              ? "Even after stripping Lap 1, pit stops, and Safety Cars, Lando Norris spent half the Bahrain race battling inside traffic. Trailing closely ruins aerodynamic grip and inflates lap variance."
              : "Conditioning on observable wake proximity (gap_ahead <= threshold) reveals heteroskedastic noise and positive location shift even across green-flag racing laps."}
          </p>

          <label {...stylex.attrs(s.sliderRow)}>
            <div {...stylex.attrs(s.sliderHead)}>
              <span>Dirty-air gap threshold behind leading car</span>
              <span>{wakeGapS().toFixed(1)} s</span>
            </div>
            <input
              type="range"
              id="slider-wake-gap"
              min="0.5"
              max="3.0"
              step="0.1"
              value={wakeGapS()}
              onInput={(e) => setWakeGapS(Number(e.currentTarget.value))}
            />
          </label>

          <div {...stylex.attrs(s.statsRow)}>
            <div {...stylex.attrs(s.statPill)}>
              <span {...stylex.attrs(s.statLabel)}>
                Dirty Air (&le;{wakeGapS().toFixed(1)}s, n={wakeAnalysis().dirty.n})
              </span>
              <span {...stylex.attrs(s.statVal)}>
                {wakeAnalysis().dirty.median.toFixed(2)} s (IQR{" "}
                {wakeAnalysis().dirty.iqr.toFixed(2)})
              </span>
            </div>
            <div {...stylex.attrs(s.statPill)}>
              <span {...stylex.attrs(s.statLabel)}>
                Clean Air (&gt;{wakeGapS().toFixed(1)}s, n={wakeAnalysis().clean.n})
              </span>
              <span {...stylex.attrs(s.statVal)}>
                {wakeAnalysis().clean.median.toFixed(2)} s (IQR{" "}
                {wakeAnalysis().clean.iqr.toFixed(2)})
              </span>
            </div>
            <div {...stylex.attrs(s.statPill)}>
              <span {...stylex.attrs(s.statLabel)}>Wake Time Penalty</span>
              <span {...stylex.attrs(s.statVal)}>
                {wakeAnalysis().penaltyS >= 0 ? "+" : ""}
                {wakeAnalysis().penaltyS.toFixed(2)} s
              </span>
            </div>
          </div>
        </section>

        {/* Chapter 4: Fuel-Burn Confounding */}
        <section {...stylex.attrs(s.chapterCard)} aria-label="Chapter 4 Confounding trends">
          <span {...stylex.attrs(s.eyebrow)}>Chapter 04 | Separating opposing signals</span>
          <h2 {...stylex.attrs(s.h2)}>4. Fuel weight vs tyre degradation</h2>
          <p {...stylex.attrs(s.prose)}>
            {depth() === "plain"
              ? "Each lap a car burns roughly 1.8 kg of fuel, making it about 0.06 seconds lighter and faster per lap. Looking only at raw stopwatch times makes wearing tyres look flat or faster until you remove the fuel effect."
              : "Raw regression of y_t on tyre age conflates positive thermal/mechanical wear (+beta) with negative mass burn (-0.06 s/lap). Subtracting fuel_correction isolates true compound degradation."}
          </p>

          <div {...stylex.attrs(s.topControls)}>
            <div {...stylex.attrs(s.segmentedGroup)}>
              <button
                type="button"
                aria-pressed={stintDriverCode() === "PIA" ? "true" : "false"}
                {...stylex.attrs(s.segBtn, stintDriverCode() === "PIA" && s.segBtnActive)}
                onClick={() => setStintDriverCode("PIA")}
              >
                Piastri Stint 2
              </button>
              <button
                type="button"
                aria-pressed={stintDriverCode() === "NOR" ? "true" : "false"}
                {...stylex.attrs(s.segBtn, stintDriverCode() === "NOR" && s.segBtnActive)}
                onClick={() => setStintDriverCode("NOR")}
              >
                Norris Stint 2
              </button>
            </div>

            <button
              type="button"
              id="btn-fuel-toggle"
              aria-pressed={applyFuelCorrection() ? "true" : "false"}
              {...stylex.attrs(s.toggleBtn, applyFuelCorrection() && s.toggleBtnOn)}
              onClick={() => setApplyFuelCorrection((v) => !v)}
            >
              {applyFuelCorrection()
                ? "Fuel correction ON (-0.06 s/lap)"
                : "Apply fuel-burn adjustment"}
            </button>
          </div>

          <Show when={stint2Series().points.length > 0 ? stint2Series() : null}>
            {(series) => {
              const vals = () =>
                series().points.map((p) => (applyFuelCorrection() ? p.adjusted : p.raw));
              const loY = () => Math.floor(Math.min(...vals()) * 2) / 2 - 0.3;
              const hiY = () => Math.ceil(Math.max(...vals()) * 2) / 2 + 0.3;
              const maxAge = () => Math.max(1, ...series().points.map((p) => p.age));
              const sx = (age: number) => 42 + (age / maxAge()) * 540;
              const sy = (val: number) =>
                170 - ((val - loY()) / Math.max(0.5, hiY() - loY())) * 145;
              const fit = () => (applyFuelCorrection() ? series().adjFit : series().rawFit);

              return (
                <>
                  <div {...stylex.attrs(s.statsRow)}>
                    <div {...stylex.attrs(s.statPill)}>
                      <span {...stylex.attrs(s.statLabel)}>Observed Slope (Raw)</span>
                      <span {...stylex.attrs(s.statVal)}>
                        {series().rawFit.slope >= 0 ? "+" : ""}
                        {series().rawFit.slope.toFixed(3)} s/lap
                      </span>
                    </div>
                    <div {...stylex.attrs(s.statPill)}>
                      <span {...stylex.attrs(s.statLabel)}>Fuel-Adjusted Slope</span>
                      <span {...stylex.attrs(s.statVal)}>
                        {series().adjFit.slope >= 0 ? "+" : ""}
                        {series().adjFit.slope.toFixed(3)} s/lap
                      </span>
                    </div>
                  </div>

                  <div {...stylex.attrs(s.chartCard)}>
                    <strong style={{ "font-size": "13px" }}>
                      {stintDriverCode()} Stint 2 Clean Air Pace vs Tyre Age (
                      {applyFuelCorrection() ? "Fuel-Adjusted" : "Raw Stopwatch"})
                    </strong>
                    <svg viewBox="0 0 600 190" width="100%" role="img" aria-label="Stint 2 scatter">
                      <line
                        x1={sx(0)}
                        y1={sy(fit().intercept)}
                        x2={sx(maxAge())}
                        y2={sy(fit().intercept + fit().slope * maxAge())}
                        stroke={applyFuelCorrection() ? "#2dd4bf" : "#fb923c"}
                        stroke-width="2"
                      />
                      <For each={series().points}>
                        {(pt) => (
                          <circle
                            cx={sx(pt.age)}
                            cy={sy(applyFuelCorrection() ? pt.adjusted : pt.raw)}
                            r="4.2"
                            fill={applyFuelCorrection() ? "#2dd4bf" : "#fb923c"}
                            style={{ cursor: "pointer" }}
                            onClick={() => setSelectedLap(pt.lap)}
                          >
                            <title>{`Lap ${pt.lap} (Tyre age ${pt.age})`}</title>
                          </circle>
                        )}
                      </For>
                      <text x="42" y="184" font-size="10.5" fill="currentColor" opacity="0.72">
                        Tyre age 0 laps
                      </text>
                      <text x="515" y="184" font-size="10.5" fill="currentColor" opacity="0.72">
                        Age {maxAge()} laps
                      </text>
                    </svg>
                  </div>
                </>
              );
            }}
          </Show>
        </section>

        {/* Chapter 5: Fair Multi-Driver Distribution Comparison */}
        <section {...stylex.attrs(s.chapterCard)} aria-label="Chapter 5 Comparing distributions">
          <span {...stylex.attrs(s.eyebrow)}>Chapter 05 | Fair comparison</span>
          <h2 {...stylex.attrs(s.h2)}>5. Comparing pace fairly across rivals</h2>
          <p {...stylex.attrs(s.prose)}>
            Once outliers, heavy wakes, and fuel loads are cleaned symmetrically, we can compare
            median pace and spread (IQR) across Piastri, Norris, Russell, and Leclerc on equal
            footing.
          </p>

          <div {...stylex.attrs(s.tableWrap)}>
            <table {...stylex.attrs(s.table)}>
              <thead>
                <tr>
                  <th {...stylex.attrs(s.th)}>Driver</th>
                  <th {...stylex.attrs(s.th)}>Clean-Air Laps</th>
                  <th {...stylex.attrs(s.th)}>Fuel-Adjusted Median</th>
                  <th {...stylex.attrs(s.th)}>IQR Spread</th>
                </tr>
              </thead>
              <tbody>
                <For each={driverSummaries()}>
                  {(row) => (
                    <tr>
                      <td {...stylex.attrs(s.td)}>
                        <strong>{row.code}</strong>{" "}
                        <span style={{ opacity: 0.72, "font-size": "12px" }}>{row.team}</span>
                      </td>
                      <td {...stylex.attrs(s.td)}>{row.stats.n}</td>
                      <td {...stylex.attrs(s.td)}>{row.stats.median.toFixed(3)} s</td>
                      <td {...stylex.attrs(s.td)}>{row.stats.iqr.toFixed(3)} s</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>

          <div {...stylex.attrs(s.predictBox)}>
            <strong style={{ "font-size": "14px" }}>
              Final Unit 1 Check: Two drivers log matching 95.8 s clean-fuel medians in Stint 2.
              Driver A runs 0.9 s behind traffic while Driver B has 4.5 s of open air. Which flaw
              hits a naive model that drops gap-ahead?
            </strong>
            <button
              type="button"
              {...stylex.attrs(s.choiceBtn, unit1Quiz() === "false-deg" && s.choiceWrong)}
              onClick={() => commitQuiz("false-deg")}
            >
              It overestimates fuel burn per lap across both drivers identically.
            </button>
            <button
              type="button"
              {...stylex.attrs(s.choiceBtn, unit1Quiz() === "wake-bias" && s.choiceCorrect)}
              onClick={() => commitQuiz("wake-bias")}
            >
              It attributes Driver A&apos;s traffic delay to slower underlying car pace and misses
              clean-air upside after an undercut.
            </button>
          </div>

          <div>
            <Link to="/pit-wall" {...stylex.attrs(s.primaryBtn)}>
              Apply clean signals in the Grand Prix Pit Wall
            </Link>
          </div>
        </section>
      </div>

      {/* Synced 3D Circuit View */}
      <aside {...stylex.attrs(s.stickyStageWrap)} aria-label="Synchronized 3D circuit view">
        <div {...stylex.attrs(s.stageCard)}>
          <div {...stylex.attrs(s.stageBar)}>
            <strong style={{ "font-size": "14px" }}>
              2025 Bahrain Circuit | Lap {selectedLap()}
            </strong>
            <span style={{ "font-size": "12px", opacity: 0.75 }}>
              Click any data point on the left to scrub laps
            </span>
          </div>
          <div {...stylex.attrs(s.stageCanvasBox)}>
            <TrackWebGPUStage
              trackSlug="2025_sakhir"
              frame={activeStageFrame()}
              targetDriverNumber={81}
              camMode="3d"
              autoOrbit={true}
              rejoinPitLap={14}
              rejoinDelayS={0}
              isLightTheme={isLightTheme()}
            />
          </div>
        </div>
      </aside>
    </div>
  );
}
