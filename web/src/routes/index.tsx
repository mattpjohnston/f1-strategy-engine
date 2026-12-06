import * as stylex from "@stylexjs/stylex";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { createMemo, createSignal, For, onSettled } from "solid-js";
import { F1TopBar } from "../components/F1TopBar";
import { LearnSection } from "../components/LearnSection";
import { TrackWebGPUStage } from "../components/TrackWebGPUStage";
import { getTeamColor } from "../data/circuits";
import { RACE_STORIES } from "../data/stories";
import { fetchCaseStudyBundle, fetchManifestBundle } from "../lib/raceBundles";
import { lightTheme, tokens } from "../styles/tokens.stylex";
import type { BenchmarkManifestBundle, CaseStudyAuditBundle, LapTimelineFrame } from "../types";

export const Route = createFileRoute("/")({
  component: F1MonographHome,
});

const s = stylex.create({
  page: {
    minHeight: "100vh",
    backgroundColor: tokens.bgCanvas,
    color: tokens.textPrimary,
  },
  heroStage: {
    position: "relative",
    width: "100%",
    height: "92dvh",
    minHeight: "620px",
    overflow: "hidden",
    backgroundColor: "#050608",
  },
  canvasBg: {
    position: "absolute",
    inset: 0,
    zIndex: 0,
  },
  heroOverlay: {
    position: "relative",
    zIndex: 4,
    height: "100%",
    maxWidth: "1440px",
    margin: "0 auto",
    padding: "48px 36px 56px",
    display: "flex",
    flexDirection: "column",
    justifyContent: "flex-end",
    pointerEvents: "none",
    background:
      "linear-gradient(90deg, rgba(5, 6, 8, 0.92) 0%, rgba(5, 6, 8, 0.72) 42%, rgba(5, 6, 8, 0.14) 82%, transparent 100%)",
    "@media (max-width: 720px)": {
      padding: "28px 18px 32px",
      background:
        "linear-gradient(180deg, rgba(5,6,8,0.18) 0%, rgba(5,6,8,0.88) 60%, rgba(5,6,8,0.96) 100%)",
    },
  },
  heroCopy: {
    pointerEvents: "auto",
    maxWidth: "600px",
    display: "flex",
    flexDirection: "column",
    gap: "14px",
  },
  driverChip: {
    display: "inline-flex",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: "8px",
    padding: "4px 12px",
    borderRadius: "999px",
    backgroundColor: "rgba(15, 20, 30, 0.78)",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "rgba(255, 255, 255, 0.18)",
    color: "#f4f5f7",
    fontSize: "12.5px",
    fontWeight: 600,
  },
  title: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "clamp(3.1rem, 6.4vw, 5.6rem)",
    fontWeight: 800,
    lineHeight: 0.92,
    letterSpacing: "-0.02em",
    color: "#ffffff",
  },
  lead: {
    margin: 0,
    maxWidth: "52ch",
    fontSize: "16px",
    lineHeight: 1.55,
    color: "#cbd5e1",
  },
  casePills: {
    display: "flex",
    flexWrap: "wrap",
    gap: "6px",
    marginTop: "2px",
  },
  casePill: {
    padding: "6px 12px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "rgba(255, 255, 255, 0.22)",
    backgroundColor: "rgba(12, 16, 24, 0.72)",
    color: "#cbd5e1",
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  casePillActive: {
    borderColor: tokens.accentRed,
    backgroundColor: "rgba(255, 30, 45, 0.2)",
    color: "#ffffff",
  },
  ctaRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "12px",
    alignItems: "center",
    marginTop: "6px",
  },
  primaryCta: {
    padding: "11px 22px",
    borderRadius: "999px",
    backgroundColor: tokens.accentRed,
    color: "#ffffff",
    fontSize: "13.5px",
    fontWeight: 700,
    textDecoration: "none",
    borderWidth: "0",
    cursor: "pointer",
  },
  secondaryCta: {
    padding: "11px 22px",
    borderRadius: "999px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "rgba(0, 210, 190, 0.65)",
    backgroundColor: "rgba(0, 210, 190, 0.14)",
    color: "#ffffff",
    fontSize: "13.5px",
    fontWeight: 600,
    textDecoration: "none",
  },
});

function F1MonographHome() {
  const [isLightTheme, setIsLightTheme] = createSignal(false);
  const [manifest, setManifest] = createSignal<BenchmarkManifestBundle | null>(null);
  const [activeSlug, setActiveSlug] = createSignal("2025_sakhir");
  const [bundleCache, setBundleCache] = createSignal<Record<string, CaseStudyAuditBundle>>({});

  const currentBundle = createMemo(() => bundleCache()[activeSlug()] ?? null);

  const selectCase = async (slug: string, m: BenchmarkManifestBundle | null = manifest()) => {
    setActiveSlug(slug);
    if (bundleCache()[slug]) return;
    try {
      const loaded = await fetchCaseStudyBundle(slug, m);
      setBundleCache((prev) => ({ ...prev, [slug]: loaded }));
    } catch {
      // Static manifest retries transparently on user tab change
    }
  };

  onSettled(() => {
    void (async () => {
      try {
        const m = await fetchManifestBundle();
        setManifest(m);
        await selectCase(m.case_studies[0]?.slug ?? "2025_sakhir", m);
      } catch {
        // Ignored if preview starts mid-build
      }
    })();
  });

  const heroFrame = createMemo<LapTimelineFrame | null>(() => {
    const b = currentBundle();
    if (!b || b.lap_timeline.length === 0) return null;
    const idx = b.lap_timeline.findIndex((f) => f.lap_number === b.decision_lap);
    return b.lap_timeline[idx >= 0 ? idx : 0];
  });

  const activeTeamColor = createMemo(() =>
    currentBundle() ? getTeamColor(currentBundle()!.target_team_name) : "#ff1e2d",
  );

  const activeStoryBrief = createMemo(
    () => RACE_STORIES[activeSlug()]?.brief ?? RACE_STORIES["2025_sakhir"].brief,
  );

  return (
    <div {...stylex.attrs(s.page, isLightTheme() && lightTheme)}>
      <F1TopBar
        activeRoute="story"
        isLightTheme={isLightTheme()}
        onToggleTheme={() => setIsLightTheme((t) => !t)}
      />

      {/* Full-Bleed Floodlit Night-Circuit Opening Stage */}
      <section id="hero-stage" {...stylex.attrs(s.heroStage)} aria-label="Floodlit 3D Race Stage">
        <div {...stylex.attrs(s.canvasBg)}>
          <TrackWebGPUStage
            trackSlug={activeSlug()}
            frame={heroFrame()}
            targetDriverNumber={currentBundle()?.target_driver_number ?? 81}
            camMode="3d"
            autoOrbit={true}
            rejoinPitLap={currentBundle()?.actual_pit_lap ?? null}
            rejoinDelayS={0}
            isLightTheme={false}
            fullBleed={true}
          />
        </div>

        <div {...stylex.attrs(s.heroOverlay)}>
          <div {...stylex.attrs(s.heroCopy)}>
            <span {...stylex.attrs(s.driverChip)}>
              <span
                style={{
                  width: "8px",
                  height: "8px",
                  "border-radius": "50%",
                  "background-color": activeTeamColor(),
                  display: "inline-block",
                }}
              />
              {currentBundle()
                ? `${currentBundle()!.target_driver_code} #${currentBundle()!.target_driver_number} · ${currentBundle()!.circuit} · Lap ${currentBundle()!.decision_lap}`
                : "86 Grand Prix (2023–2026)"}
            </span>

            <h1 {...stylex.attrs(s.title)}>
              {currentBundle()?.title ?? "2025 Bahrain GP (Sakhir)"}
            </h1>

            <p {...stylex.attrs(s.lead)}>{activeStoryBrief()}</p>

            <div id="hero-case-pills" {...stylex.attrs(s.casePills)} role="tablist">
              <For each={manifest()?.case_studies ?? []}>
                {(c) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={c.slug === activeSlug() ? "true" : "false"}
                    {...stylex.attrs(s.casePill, c.slug === activeSlug() && s.casePillActive)}
                    onClick={() => void selectCase(c.slug)}
                  >
                    {c.title}
                  </button>
                )}
              </For>
            </div>

            <div {...stylex.attrs(s.ctaRow)}>
              <a href="#learn-section" {...stylex.attrs(s.primaryCta)}>
                Make the Pit-Wall Call
              </a>
              <Link to="/pit-wall" {...stylex.attrs(s.secondaryCta)}>
                Open Live Pit Wall
              </Link>
            </div>
          </div>
        </div>
      </section>

      <LearnSection
        activeBundle={currentBundle()}
        onSelectRaceSlug={(slug) => void selectCase(slug)}
      />
    </div>
  );
}
