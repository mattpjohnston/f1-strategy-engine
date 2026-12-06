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
  readonly primaryRoute: "/labs/pit-strategy" | "/pit-wall";
}

const LEARNING_TRACKS: readonly TrackOption[] = [
  {
    id: "ds_ml",
    label: "Data Science & Machine Learning",
    summary: "Causal boundaries, hierarchical priors, calibration, and honest rejection gates.",
    detail:
      "Start with how raw OpenF1 stints leak future outcomes if not stripped at the loader, then test why calibrated PM2 works while ML-4 gets rejected out of sample.",
    primaryCta: "Start Lab 1 Strategy Guide",
    primaryRoute: "/labs/pit-strategy",
  },
  {
    id: "f1_strategy",
    label: "F1 Race Strategy",
    summary: "Undercut timing, virtual pit-corrected gaps, wet-to-dry crossovers, and penalties.",
    detail:
      "Jump straight onto the Grand Prix Pit Wall across Bahrain, Silverstone, Madring, and Mexico City with 3D circuit replay and live rejoin ghosts.",
    primaryCta: "Open Grand Prix Pit Wall",
    primaryRoute: "/pit-wall",
  },
  {
    id: "mlops",
    label: "Causal Evaluation & MLOps",
    summary: "86-race chronological splits, Databricks promotion gates, and evidence ledgers.",
    detail:
      "Audit every model on unseen 2025 races and the 2026 regulation shift, including models intentionally kept rejected when linear priors win on RMSE or LogLoss.",
    primaryCta: "Inspect 86-Race Evidence",
    primaryRoute: "/pit-wall",
  },
  {
    id: "simulation",
    label: "Python & Rust/WASM Simulation",
    summary: "20-car Monte Carlo rollouts, Common Random Numbers, and browser WebAssembly parity.",
    detail:
      "Experiment directly inside Lab 1 or Pit Wall with the pure Rust simulator compiled to WebAssembly, executing trained GBDT and logistic models off the main thread.",
    primaryCta: "Run Rust/WASM in Lab 1",
    primaryRoute: "/labs/pit-strategy",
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
          <section {...stylex.attrs(s.heroCard)} aria-label="Platform orientation">
            <span {...stylex.attrs(s.eyebrow)}>
              Interactive studio for Data Science, Machine Learning, F1 Strategy, Python and MLOps
            </span>
            <h1 {...stylex.attrs(s.h1)}>
              Causal F1 race strategy and ML, proven across 86 Grand Prix
            </h1>
            <p {...stylex.attrs(s.lead)}>
              Apex Wall teaches statistical forecasting, causal inference, and Monte Carlo strategy
              decisions on real Formula 1 telemetry from 2023 to 2026. Pick your learning track
              below, commit to a pit-wall decision before seeing the verdict, and verify strategies
              in pure Rust/WebAssembly.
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
                    {...stylex.attrs(s.trackCard, activeLens() === track.id && s.trackCardActive)}
                    aria-pressed={activeLens() === track.id ? "true" : "false"}
                    onClick={() => selectTrack(track.id)}
                  >
                    <span {...stylex.attrs(s.trackTitle)}>{track.label}</span>
                    <span {...stylex.attrs(s.trackDesc)}>{track.summary}</span>
                  </button>
                )}
              </For>
            </div>

            <p {...stylex.attrs(s.lead)}>{currentTrack().detail}</p>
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
                <span {...stylex.attrs(s.trackTitle)}>Decide blind on the pit wall</span>
                <span {...stylex.attrs(s.trackDesc)}>
                  Lock in a real pit-lap choice under race pressure before counterfactual curves or
                  historical results unlock.
                </span>
              </div>
              <div {...stylex.attrs(s.stepCard)}>
                <span {...stylex.attrs(s.stepLabel)}>Step 2</span>
                <span {...stylex.attrs(s.trackTitle)}>Run 20-car Monte Carlo in WASM</span>
                <span {...stylex.attrs(s.trackDesc)}>
                  Sweep candidate laps and rival box aggression directly in your browser using
                  paired Common Random Numbers and trained GBDT weights.
                </span>
              </div>
              <div {...stylex.attrs(s.stepCard)}>
                <span {...stylex.attrs(s.stepLabel)}>Step 3</span>
                <span {...stylex.attrs(s.trackTitle)}>Inspect honest holdout rejections</span>
                <span {...stylex.attrs(s.trackDesc)}>
                  See both promoted models (ML-1, PM2, CM1, OM1) and intentionally rejected models
                  (DM1, ML-4) evaluated cold on 2025 and 2026 races.
                </span>
              </div>
            </div>
          </section>

          <section
            {...stylex.attrs(s.sectionPanel)}
            aria-label="Curriculum and companion observatory"
          >
            <h2 {...stylex.attrs(s.sectionHeading)}>Modules, benchmarks, and companion lab</h2>
            <div {...stylex.attrs(s.threeColGrid)}>
              <article {...stylex.attrs(s.stepCard)}>
                <span {...stylex.attrs(s.badgeLive)}>Lab 1 | Live now</span>
                <span {...stylex.attrs(s.trackTitle)}>Five-Module Causal Strategy Studio</span>
                <span {...stylex.attrs(s.trackDesc)}>
                  Covers causal timestamps, fuel vs rubber degradation, Platt calibration, rejected
                  promotion gates, and CRN rollouts with Plain English and Engineer views.
                </span>
                <div {...stylex.attrs(s.ctaRow)}>
                  <Link to="/labs/pit-strategy" {...stylex.attrs(s.ghostBtn)}>
                    Open Lab 1
                  </Link>
                </div>
              </article>

              <article {...stylex.attrs(s.stepCard)}>
                <span {...stylex.attrs(s.badgeLive)}>4 Grand Prix | Live</span>
                <span {...stylex.attrs(s.trackTitle)}>Open Pit Wall Sandbox</span>
                <span {...stylex.attrs(s.trackDesc)}>
                  Inspect 2025 Bahrain, 2025 Silverstone, 2026 Madring, and 2026 Mexico City across{" "}
                  {(manifest()?.n_races_train ?? 40) +
                    (manifest()?.n_races_2025 ?? 24) +
                    (manifest()?.n_races_2026 ?? 22)}{" "}
                  evaluated races.
                </span>
                <div {...stylex.attrs(s.ctaRow)}>
                  <Link to="/pit-wall" {...stylex.attrs(s.ghostBtn)}>
                    Open Pit Wall
                  </Link>
                </div>
              </article>

              <article {...stylex.attrs(s.stepCard)}>
                <span {...stylex.attrs(s.badgeLive)}>Sibling repo | Live</span>
                <span {...stylex.attrs(s.trackTitle)}>Principia Observatory (Space & Physics)</span>
                <span {...stylex.attrs(s.trackDesc)}>
                  Compares F1 online Kalman pace filters against nonlinear orbital Extended Kalman
                  Filters, horizon blackouts, and Hohmann transfers.
                </span>
                <div {...stylex.attrs(s.ctaRow)}>
                  <a
                    href="https://github.com/mattpjohnston/space-physics-lab"
                    target="_blank"
                    rel="noreferrer"
                    {...stylex.attrs(s.ghostBtn)}
                  >
                    View space-physics-lab repo
                  </a>
                </div>
              </article>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
