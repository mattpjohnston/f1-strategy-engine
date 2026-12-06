import * as stylex from "@stylexjs/stylex";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { createSignal, For, onSettled } from "solid-js";
import { F1TopBar } from "../components/F1TopBar";
import { TrackWebGPUStage } from "../components/TrackWebGPUStage";
import { createLocalProgressStore } from "../lib/progressStore";
import { fetchCaseStudyBundle, fetchManifestBundle } from "../lib/raceBundles";
import type { EntryLens } from "../lib/socratic";
import { isLightTheme, toggleTheme } from "../lib/theme";
import { lightTheme, tokens } from "../styles/tokens.stylex";
import type { BenchmarkManifestBundle, CaseStudyAuditBundle, LapTimelineFrame } from "../types";

export const Route = createFileRoute("/")({
  component: F1PlatformGuide,
});

const progressStore = createLocalProgressStore();

interface TrackOption {
  readonly id: EntryLens;
  readonly label: string;
  readonly summary: string;
  readonly detail: string;
  readonly primaryCta: string;
  readonly primaryRoute: "/labs/signals-and-noise" | "/pit-wall";
}

const LEARNING_TRACKS: readonly TrackOption[] = [
  {
    id: "ds_ml",
    label: "Data Science Foundations",
    summary: "Outlier robustness, wake noise, fuel-burn confounding, and honest comparisons.",
    detail:
      "Start with Unit 1 on real 2025 Bahrain laps. Watch raw averages get dragged upward by pit stops and Safety Cars, strip confounding fuel burn, and sync telemetry plots directly to the 3D track.",
    primaryCta: "Start Unit 1: Signals & Noise",
    primaryRoute: "/labs/signals-and-noise",
  },
  {
    id: "f1_strategy",
    label: "Race Strategy & Undercuts",
    summary: "Pit-corrected gaps, wet-to-dry crossovers, penalties, and rejoin traffic windows.",
    detail:
      "Step onto the Grand Prix Pit Wall across Bahrain, Silverstone, Madring, and Mexico City with 3D circuit replay and projected pit rejoin positions.",
    primaryCta: "Open Grand Prix Pit Wall",
    primaryRoute: "/pit-wall",
  },
  {
    id: "mlops",
    label: "Machine Learning Evaluation",
    summary: "Strict chronological validation, calibration, and rejecting overfit complexity.",
    detail:
      "Inspect how models fitted strictly on 2023 to 2024 seasons hold up on unseen 2025 and 2026 races, including complex models kept rejected when simpler priors generalize better.",
    primaryCta: "Inspect Benchmark Evidence",
    primaryRoute: "/pit-wall",
  },
  {
    id: "simulation",
    label: "Decision Modeling & Simulation",
    summary: "20-car strategy rollouts, paired random futures, and expected points curves.",
    detail:
      "Sweep candidate pit laps and rival pit aggression interactively inside the Grand Prix Pit Wall simulator to measure expected championship points.",
    primaryCta: "Explore Race Simulator",
    primaryRoute: "/pit-wall",
  },
];

interface CurriculumUnit {
  readonly part: string;
  readonly unit: string;
  readonly title: string;
  readonly question: string;
  readonly status: "live" | "preview" | "planned";
  readonly statusLabel: string;
  readonly to: "/labs/signals-and-noise" | "/pit-wall" | null;
}

const CURRICULUM_UNITS: readonly CurriculumUnit[] = [
  {
    part: "Part 1 Foundations of Data",
    unit: "Unit 1",
    title: "Signals, Noise & Outliers",
    question:
      "Why raw averages lie, filtering pit/SC anomalies, dirty air wakes, and separating fuel burn from tyre wear.",
    status: "live",
    statusLabel: "Live now",
    to: "/labs/signals-and-noise",
  },
  {
    part: "Part 1 Foundations of Data",
    unit: "Unit 2",
    title: "Confounding, Simpson's Paradox & Data Leakage",
    question: "Why post-race stint lengths and evolving grip invert naive correlations.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 1 Foundations of Data",
    unit: "Unit 3",
    title: "Baseline Models & Honest Validation",
    question: "Mean baselines, chronological race splits, and proper scoring metrics.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 2 Core Machine Learning",
    unit: "Unit 4",
    title: "Linear Models & Regularization",
    question: "Shrinkage, feature scaling, and interpretable linear pace/traffic baselines.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 2 Core Machine Learning",
    unit: "Unit 5",
    title: "Logistic Classification & Calibration",
    question: "Turning raw classifier scores into honest pit-stop and Safety Car odds.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 2 Core Machine Learning",
    unit: "Unit 6",
    title: "Decision Trees & Gradient Boosting",
    question: "Capturing non-linear tyre-cliff effects without memorizing race noise.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 2 Core Machine Learning",
    unit: "Unit 7",
    title: "Time Series & Online State Estimation",
    question: "Sequential Bayesian pace tracking as track conditions evolve lap by lap.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 3 Uncertainty & Causality",
    unit: "Unit 8",
    title: "Uncertainty Intervals & Coverage",
    question: "Adaptive quantile bands that widen reliably during wet transitions.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 3 Uncertainty & Causality",
    unit: "Unit 9",
    title: "Causal Inference & Counterfactuals",
    question: "Distinguishing passive correlations from active pit-wall interventions.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 3 Uncertainty & Causality",
    unit: "Unit 10",
    title: "Expected Value & Decisions Under Risk",
    question: "Choosing between early undercut aggression and long-stint optionality.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 4 Neural Nets & RL",
    unit: "Unit 11",
    title: "Representation Learning & Neural Nets",
    question: "Compact circuit and driver embeddings over multi-season telemetry.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 4 Neural Nets & RL",
    unit: "Unit 12",
    title: "Reinforcement Learning & Policies",
    question: "Learning sequential strategy policies inside a stochastic 20-car race.",
    status: "planned",
    statusLabel: "Planned",
    to: null,
  },
  {
    part: "Part 5 Strategy Systems",
    unit: "Unit 13",
    title: "Grand Prix Pit-Wall Strategy Sandbox",
    question: "Test live 20-car counterfactual race sweeps on 4 real Grand Prix.",
    status: "preview",
    statusLabel: "Preview",
    to: "/pit-wall",
  },
  {
    part: "Part 5 Strategy Systems",
    unit: "Unit 14",
    title: "Production ML Systems & Holdout Gates",
    question: "Inspect out-of-sample model promotions and rejected complexity side by side.",
    status: "preview",
    statusLabel: "Preview",
    to: "/pit-wall",
  },
];

function isValidTrack(v: string | undefined): v is EntryLens {
  return v === "ds_ml" || v === "f1_strategy" || v === "mlops" || v === "simulation";
}

const s = stylex.create({
  page: {
    minHeight: "100vh",
    backgroundColor: tokens.bgCanvas,
    color: tokens.textPrimary,
  },
  stageBand: {
    position: "relative",
    minHeight: "88dvh",
    overflow: "hidden",
  },
  canvasBg: {
    position: "absolute",
    inset: 0,
    zIndex: 0,
  },
  overlayWrap: {
    position: "relative",
    zIndex: 4,
    maxWidth: "1260px",
    margin: "0 auto",
    padding: "48px 28px 64px",
    display: "flex",
    flexDirection: "column",
    gap: "28px",
    "@media (max-width: 720px)": {
      padding: "28px 16px 40px",
    },
  },
  heroCard: {
    maxWidth: "740px",
    padding: "24px",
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
    fontSize: "12px",
    color: tokens.accentBlue,
  },
  h1: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "clamp(2.4rem, 5vw, 4.1rem)",
    fontWeight: 700,
    lineHeight: 0.96,
    letterSpacing: "-0.02em",
    color: tokens.textPrimary,
  },
  lead: {
    margin: 0,
    fontSize: "16px",
    lineHeight: 1.6,
    maxWidth: "60ch",
    color: tokens.textMuted,
  },
  trackGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
    gap: "10px",
  },
  trackCard: {
    textAlign: "left",
    padding: "13px 15px",
    borderRadius: "10px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    gap: "4px",
  },
  trackCardActive: {
    borderColor: tokens.accentBlue,
    backgroundColor: tokens.wallSimBg,
  },
  trackTitle: {
    fontSize: "14px",
    fontWeight: 700,
    color: tokens.textPrimary,
  },
  trackDesc: {
    fontSize: "12.5px",
    lineHeight: 1.45,
    color: tokens.textMuted,
  },
  ctaRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "10px",
    marginTop: "4px",
  },
  primaryBtn: {
    display: "inline-flex",
    alignItems: "center",
    padding: "10px 18px",
    borderRadius: "8px",
    backgroundColor: tokens.accentBlue,
    color: "#ffffff",
    fontSize: "14px",
    fontWeight: 600,
    textDecoration: "none",
  },
  ghostBtn: {
    display: "inline-flex",
    alignItems: "center",
    padding: "10px 16px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
    fontSize: "14px",
    fontWeight: 600,
    textDecoration: "none",
  },
  sectionPanel: {
    padding: "20px",
    borderRadius: "12px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    display: "flex",
    flexDirection: "column",
    gap: "14px",
  },
  sectionHeading: {
    margin: 0,
    fontSize: "16px",
    fontWeight: 700,
    color: tokens.textPrimary,
  },
  threeColGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
    gap: "12px",
  },
  stepCard: {
    padding: "13px 15px",
    borderRadius: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    display: "flex",
    flexDirection: "column",
    gap: "5px",
  },
  stepLabel: {
    fontFamily: "var(--font-mono)",
    fontSize: "11.5px",
    color: tokens.accentPapaya,
  },
  badgeLive: {
    alignSelf: "flex-start",
    padding: "2px 8px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.accentGreen,
    color: tokens.accentGreen,
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
  },
  badgePlanned: {
    alignSelf: "flex-start",
    padding: "2px 8px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    color: tokens.textMuted,
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
  },
});

function F1PlatformGuide() {
  const [manifest, setManifest] = createSignal<BenchmarkManifestBundle | null>(null);
  const [bundle, setBundle] = createSignal<CaseStudyAuditBundle | null>(null);
  const [activeLens, setActiveLens] = createSignal<EntryLens>("ds_ml");

  onSettled(() => {
    void progressStore.load().then((snap) => {
      const saved = snap.preferences?.["activeLens"];
      if (isValidTrack(saved)) setActiveLens(saved);
    });

    void fetchManifestBundle()
      .then((m) => {
        setManifest(m);
        return fetchCaseStudyBundle("2025_sakhir", m);
      })
      .then((b) => setBundle(b))
      .catch(() => fetchCaseStudyBundle("2025_sakhir", null).then(setBundle));
  });

  const selectTrack = (next: EntryLens) => {
    setActiveLens(next);
    void progressStore.setPreference("activeLens", next);
  };

  const currentTrack = () =>
    LEARNING_TRACKS.find((t) => t.id === activeLens()) ?? LEARNING_TRACKS[0];

  const heroFrame = (): LapTimelineFrame | null => {
    const b = bundle();
    if (!b) return null;
    return b.lap_timeline.find((f) => f.lap_number === b.decision_lap) ?? b.lap_timeline[0] ?? null;
  };

  const totalRaces = () =>
    (manifest()?.n_races_train ?? 40) +
    (manifest()?.n_races_2025 ?? 24) +
    (manifest()?.n_races_2026 ?? 22);

  return (
    <div {...stylex.attrs(s.page, isLightTheme() && lightTheme)}>
      <F1TopBar activeRoute="home" isLightTheme={isLightTheme()} onToggleTheme={toggleTheme} />

      <div {...stylex.attrs(s.stageBand)}>
        <div {...stylex.attrs(s.canvasBg)} aria-hidden="true">
          <TrackWebGPUStage
            trackSlug="2025_sakhir"
            frame={heroFrame()}
            targetDriverNumber={bundle()?.target_driver_number ?? 81}
            camMode="3d"
            autoOrbit={true}
            rejoinPitLap={bundle()?.actual_pit_lap ?? null}
            rejoinDelayS={0}
            isLightTheme={isLightTheme()}
            fullBleed={true}
          />
        </div>

        <main {...stylex.attrs(s.overlayWrap)}>
          <section {...stylex.attrs(s.heroCard)}>
            <span {...stylex.attrs(s.eyebrow)}>
              Interactive Curriculum for Applied Data Science, Machine Learning &amp; Race Strategy
            </span>
            <h1 {...stylex.attrs(s.h1)}>
              Learn applied data science and machine learning from first principles
            </h1>
            <p {...stylex.attrs(s.lead)}>
              Apex Wall uses real Formula 1 timing loops across {totalRaces()} Grand Prix to teach
              statistical reasoning, confounding control, calibration, and sequential decision
              making. Pick a track, commit a prediction first, and explore live race telemetry.
            </p>

            <div
              {...stylex.attrs(s.trackGrid)}
              role="group"
              aria-label="Choose your learning track"
            >
              <For each={LEARNING_TRACKS}>
                {(track) => (
                  <button
                    type="button"
                    aria-pressed={activeLens() === track.id ? "true" : "false"}
                    {...stylex.attrs(s.trackCard, activeLens() === track.id && s.trackCardActive)}
                    onClick={() => selectTrack(track.id)}
                  >
                    <span {...stylex.attrs(s.trackTitle)}>{track.label}</span>
                    <span {...stylex.attrs(s.trackDesc)}>{track.summary}</span>
                  </button>
                )}
              </For>
            </div>

            <p {...stylex.attrs(s.lead)} style={{ "font-size": "14.5px" }}>
              {currentTrack().detail}
            </p>

            <div {...stylex.attrs(s.ctaRow)}>
              <Link to={currentTrack().primaryRoute} {...stylex.attrs(s.primaryBtn)}>
                {currentTrack().primaryCta}
              </Link>
              <Link to="/pit-wall" {...stylex.attrs(s.ghostBtn)}>
                Explore 4 Grand Prix in Pit Wall
              </Link>
            </div>
          </section>

          <section {...stylex.attrs(s.sectionPanel)} aria-label="Three-step learning flow">
            <h2 {...stylex.attrs(s.sectionHeading)}>How learning works here</h2>
            <div {...stylex.attrs(s.threeColGrid)}>
              <div {...stylex.attrs(s.stepCard)}>
                <span {...stylex.attrs(s.stepLabel)}>Step 1</span>
                <span {...stylex.attrs(s.trackTitle)}>Predict before seeing</span>
                <span {...stylex.attrs(s.trackDesc)}>
                  Make a call on raw averages or pit timing before seeing the filtered distribution
                  or counterfactual outcome.
                </span>
              </div>
              <div {...stylex.attrs(s.stepCard)}>
                <span {...stylex.attrs(s.stepLabel)}>Step 2</span>
                <span {...stylex.attrs(s.trackTitle)}>Adjust depth anytime</span>
                <span {...stylex.attrs(s.trackDesc)}>
                  Move seamlessly between Plain English intuition and formal statistical notation on
                  every topic.
                </span>
              </div>
              <div {...stylex.attrs(s.stepCard)}>
                <span {...stylex.attrs(s.stepLabel)}>Step 3</span>
                <span {...stylex.attrs(s.trackTitle)}>Test on held-out seasons</span>
                <span {...stylex.attrs(s.trackDesc)}>
                  Compare simple baselines against gradient boosted models and inspect honest
                  rejections when complexity fails on new seasons.
                </span>
              </div>
            </div>
          </section>

          <section {...stylex.attrs(s.sectionPanel)} aria-label="14-Unit Curriculum Roadmap">
            <h2 {...stylex.attrs(s.sectionHeading)}>
              Complete 14-Unit Applied Data Science &amp; ML Curriculum
            </h2>
            <p {...stylex.attrs(s.trackDesc)}>
              Begin with Unit 1 to build clean intuition around noisy telemetry, preview live
              strategy evaluation on the Pit Wall, or explore all fourteen units across Parts 1 to
              5.
            </p>
            <div {...stylex.attrs(s.threeColGrid)}>
              <For each={CURRICULUM_UNITS}>
                {(item) => (
                  <article {...stylex.attrs(s.stepCard)}>
                    <span
                      {...stylex.attrs(item.status === "planned" ? s.badgePlanned : s.badgeLive)}
                    >
                      {item.unit} | {item.statusLabel}
                    </span>
                    <span {...stylex.attrs(s.stepLabel)}>{item.part}</span>
                    <span {...stylex.attrs(s.trackTitle)}>{item.title}</span>
                    <span {...stylex.attrs(s.trackDesc)}>{item.question}</span>
                    {item.to ? (
                      <div {...stylex.attrs(s.ctaRow)}>
                        <Link to={item.to} {...stylex.attrs(s.ghostBtn)}>
                          {item.status === "live" ? `Open ${item.unit}` : "Preview in Pit Wall"}
                        </Link>
                      </div>
                    ) : null}
                  </article>
                )}
              </For>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
