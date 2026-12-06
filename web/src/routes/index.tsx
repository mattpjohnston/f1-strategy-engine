import * as stylex from "@stylexjs/stylex";
import { createFileRoute } from "@tanstack/solid-router";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { HeroTelemetryStage } from "../components/HeroTelemetryStage";
import { LearnSection } from "../components/LearnSection";
import { LiveWasmSandbox } from "../components/LiveWasmSandbox";
import { ScoredPaceChart } from "../components/ScoredPaceChart";
import { TrackWebGPUStage } from "../components/TrackWebGPUStage";
import { getTeamColor } from "../data/circuits";
import { GLOSSARY, RACE_STORIES } from "../data/stories";
import {
  buildCausalStints,
  compoundColor,
  compoundLetter,
  formatTimingGap,
  summarizeWhatIfPit,
} from "../lib/format";
import { lightTheme, tokens } from "../styles/tokens.stylex";
import type {
  BenchmarkManifestBundle,
  CameraMode,
  CaseStudyAuditBundle,
  LapTimelineFrame,
  NavSection,
  ViewMode,
} from "../types";

export const Route = createFileRoute("/")({
  component: PitWallReplayApp,
});

const s = stylex.create({
  page: {
    minHeight: "100vh",
    backgroundColor: tokens.bgCanvas,
    color: tokens.textPrimary,
    fontSize: "14px",
    lineHeight: 1.48,
    paddingBottom: "56px",
  },
  header: {
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    padding: "12px 28px",
    "@media (max-width: 720px)": {
      padding: "10px 16px",
    },
  },
  headerInner: {
    maxWidth: "1440px",
    margin: "0 auto",
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "12px",
  },
  brandWrap: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
  },
  f1Badge: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "3px 8px",
    borderRadius: "2px",
    backgroundColor: tokens.accentRed,
    color: "#ffffff",
    fontFamily: "var(--font-display)",
    fontSize: "14px",
    fontWeight: 800,
    letterSpacing: "0.06em",
  },
  h1: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "21px",
    fontWeight: 800,
    letterSpacing: "0.01em",
    color: tokens.textPrimary,
  },
  subTag: {
    fontSize: "12px",
    color: tokens.textMuted,
    "@media (max-width: 780px)": {
      display: "none",
    },
  },
  controlsRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
    alignItems: "center",
  },
  segGroup: {
    display: "inline-flex",
    padding: "3px",
    borderRadius: "3px",
    backgroundColor: tokens.bgSurface,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    gap: "3px",
  },
  btn: {
    padding: "5px 10px",
    borderRadius: "2px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "transparent",
    backgroundColor: "transparent",
    color: tokens.textMuted,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  btnActive: {
    backgroundColor: tokens.bgElevated,
    color: tokens.textPrimary,
    borderColor: tokens.borderStrong,
  },
  btnOutline: {
    padding: "6px 11px",
    borderRadius: "3px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  liveBadge: {
    padding: "4px 9px",
    borderRadius: "2px",
    backgroundColor: "rgba(34, 197, 94, 0.16)",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.accentGreen,
    color: tokens.accentGreen,
    fontSize: "11px",
    fontWeight: 700,
  },
  bandBordered: {
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
  },
  bandAlt: {
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
  },
  rail: {
    maxWidth: "1440px",
    margin: "0 auto",
    padding: "28px 28px",
    "@media (max-width: 720px)": {
      padding: "18px 16px",
    },
  },
  sectionHeading: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "26px",
    fontWeight: 800,
    lineHeight: 1.05,
    letterSpacing: "-0.01em",
    color: tokens.textPrimary,
  },
  storyGrid: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 5fr) minmax(0, 7fr)",
    gap: "24px",
    alignItems: "start",
    "@media (max-width: 960px)": {
      gridTemplateColumns: "1fr",
      gap: "16px",
    },
  },
  storySteps: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
    gap: "10px",
  },
  storyBtn: {
    textAlign: "left",
    padding: "12px 14px",
    borderRadius: "3px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    borderLeftWidth: "3px",
    borderLeftColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    color: tokens.textPrimary,
    cursor: "pointer",
  },
  storyBtnActive: {
    borderColor: tokens.borderStrong,
    borderLeftColor: tokens.accentRed,
    backgroundColor: tokens.bgElevated,
  },
  toolbarRow: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    alignItems: "center",
    gap: "10px",
    marginBottom: "12px",
  },
  statusPill: {
    padding: "4px 9px",
    borderRadius: "2px",
    fontSize: "11px",
    fontWeight: 700,
    letterSpacing: "0.05em",
  },
  pillRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "6px",
    alignItems: "center",
  },
  pillBtn: {
    padding: "5px 10px",
    borderRadius: "3px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgElevated,
    color: tokens.textPrimary,
    fontSize: "12px",
    fontWeight: 600,
    cursor: "pointer",
  },
  pillBtnActive: {
    backgroundColor: tokens.accentBlue,
    borderColor: tokens.accentBlue,
    color: "#ffffff",
  },
  rejoinStrip: {
    marginTop: "12px",
    padding: "12px 14px",
    borderRadius: "3px",
    backgroundColor: tokens.bgPanel,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  cockpitGrid: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 8fr) minmax(0, 4fr)",
    gap: "24px",
    alignItems: "start",
    "@media (max-width: 1080px)": {
      gridTemplateColumns: "1fr",
      gap: "18px",
    },
  },
  panel: {
    padding: "16px 18px",
    borderRadius: "4px",
    backgroundColor: tokens.bgSurface,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    minWidth: 0,
  },
  tableWrap: {
    width: "100%",
    overflowX: "auto",
    minWidth: 0,
  },
  table: {
    width: "100%",
    borderCollapse: "collapse",
    fontSize: "12.5px",
  },
  th: {
    textAlign: "left",
    padding: "8px 7px",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderStrong,
    color: tokens.textSubtle,
    fontSize: "11px",
    fontWeight: 700,
    whiteSpace: "nowrap",
  },
  td: {
    padding: "7px 7px",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    whiteSpace: "nowrap",
  },
  stintGrid: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  stintRow: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "12px",
  },
  stintBar: {
    flex: 1,
    display: "flex",
    height: "14px",
    borderRadius: "2px",
    overflow: "hidden",
    backgroundColor: tokens.bgElevated,
  },
  divideStack: {
    display: "flex",
    flexDirection: "column",
    gap: "20px",
  },
  scoredWall: {
    padding: "18px 20px",
    borderRadius: "4px",
    backgroundColor: tokens.wallScoredBg,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    borderLeftWidth: "4px",
    borderLeftColor: tokens.wallScoredBorder,
  },
  simWall: {
    padding: "18px 20px",
    borderRadius: "4px",
    backgroundColor: tokens.wallSimBg,
    borderWidth: "1px",
    borderStyle: "dashed",
    borderColor: tokens.wallSimBorder,
    borderLeftWidth: "4px",
    borderLeftStyle: "solid",
  },
  tagScored: {
    display: "inline-block",
    padding: "3px 8px",
    borderRadius: "2px",
    backgroundColor: tokens.accentRed,
    color: "#ffffff",
    fontSize: "11px",
    fontWeight: 700,
    marginBottom: "8px",
  },
  tagSim: {
    display: "inline-block",
    padding: "3px 8px",
    borderRadius: "2px",
    backgroundColor: tokens.accentBlue,
    color: "#ffffff",
    fontSize: "11px",
    fontWeight: 700,
    marginBottom: "8px",
  },
  glossBtn: {
    padding: "2px 8px",
    borderRadius: "2px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgElevated,
    color: tokens.accentCyan,
    fontSize: "11px",
    fontWeight: 600,
    cursor: "pointer",
  },
  popover: {
    maxWidth: "360px",
    padding: "14px 16px",
    borderRadius: "4px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgElevated,
    color: tokens.textPrimary,
    boxShadow: "0 18px 40px rgba(0, 0, 0, 0.55)",
  },
  proofGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
    gap: "12px",
    marginBottom: "14px",
  },
  proofCard: {
    padding: "14px",
    borderRadius: "3px",
    backgroundColor: tokens.bgPanel,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
  },
});

function PitWallReplayApp() {
  let rootRef: HTMLDivElement | undefined;
  let trackSectionRef: HTMLElement | undefined;
  let scrollProgressRef: HTMLDivElement | undefined;

  const [navSection, setNavSection] = createSignal<NavSection>("replay");
  const [viewMode, setViewMode] = createSignal<ViewMode>("broadcast");
  const [isLightTheme, setIsLightTheme] = createSignal(false);
  const [hasLiveServer, setHasLiveServer] = createSignal(false);
  const [liveRaceCount, setLiveRaceCount] = createSignal(0);

  const [manifest, setManifest] = createSignal<BenchmarkManifestBundle | null>(null);
  const [activeSlug, setActiveSlug] = createSignal("2025_sakhir");
  const [bundleCache, setBundleCache] = createSignal<Record<string, CaseStudyAuditBundle>>({});
  const [loadError, setLoadError] = createSignal<string | null>(null);

  const [lapIdx, setLapIdx] = createSignal(0);
  const [camMode, setCamMode] = createSignal<CameraMode>("3d");
  const [autoOrbit, setAutoOrbit] = createSignal(false);
  const [selectedPitLap, setSelectedPitLap] = createSignal<number | null>(null);
  const [activeStepIdx, setActiveStepIdx] = createSignal(0);
  const [gapMode, setGapMode] = createSignal<"leader" | "interval">("leader");
  const [showAllCars, setShowAllCars] = createSignal(false);
  const [playing, setPlaying] = createSignal(false);

  const currentBundle = createMemo(() => bundleCache()[activeSlug()] ?? null);

  const selectCase = async (slug: string, m: BenchmarkManifestBundle | null) => {
    setActiveSlug(slug);
    setPlaying(false);
    setActiveStepIdx(0);
    setCamMode("3d");
    const cached = bundleCache()[slug];
    if (cached) {
      const idx = cached.lap_timeline.findIndex((f) => f.lap_number === cached.decision_lap);
      setLapIdx(idx >= 0 ? idx : 0);
      setSelectedPitLap(cached.regret_curve.best_pit_lap ?? cached.actual_pit_lap);
      return;
    }

    const entry = m?.case_studies.find((c) => c.slug === slug);
    const filename = entry?.filename ?? `case_${slug}.json`;
    try {
      const resp = await fetch(`/bundles/${filename}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${filename}`);
      const loaded = (await resp.json()) as CaseStudyAuditBundle;
      setBundleCache((prev) => ({ ...prev, [slug]: loaded }));
      const idx = loaded.lap_timeline.findIndex((f) => f.lap_number === loaded.decision_lap);
      setLapIdx(idx >= 0 ? idx : 0);
      setSelectedPitLap(loaded.regret_curve.best_pit_lap ?? loaded.actual_pit_lap);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  };

  onSettled(() => {
    const initLoad = async () => {
      try {
        const meta = document.querySelector('meta[name="f1strat-live-server"][content="true"]');
        if (meta) {
          const hResp = await fetch("/api/health");
          if (hResp.ok) {
            const hJson = (await hResp.json()) as { status?: string; cached_races?: number };
            if (hJson.status === "ok") {
              setHasLiveServer(true);
              setLiveRaceCount(hJson.cached_races ?? 0);
            }
          }
        }
      } catch {
        // Static mode keeps live pill hidden cleanly.
      }

      try {
        const resp = await fetch("/bundles/benchmark_manifest.json");
        if (!resp.ok) throw new Error(`HTTP ${resp.status} loading benchmark_manifest.json`);
        const m = (await resp.json()) as BenchmarkManifestBundle;
        setManifest(m);
        const firstSlug = m.case_studies[0]?.slug ?? "2025_sakhir";
        await selectCase(firstSlug, m);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : String(err));
      }
    };
    void initLoad();

    let cleanupScrollFallback: (() => void) | undefined;
    if (typeof window !== "undefined" && !CSS.supports("animation-timeline", "scroll()")) {
      const onScroll = () => {
        if (!scrollProgressRef) return;
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const pct = Math.min(1, Math.max(0, window.scrollY / maxScroll));
        scrollProgressRef.style.transform = `scaleX(${pct.toFixed(4)})`;
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      cleanupScrollFallback = () => window.removeEventListener("scroll", onScroll);
    }

    let cleanupGsap: (() => void) | undefined;
    if (
      typeof window !== "undefined" &&
      rootRef &&
      window.matchMedia("(prefers-reduced-motion: no-preference)").matches
    ) {
      void (async () => {
        const [{ gsap }, { ScrollTrigger }] = await Promise.all([
          import("gsap"),
          import("gsap/ScrollTrigger"),
        ]);
        if (!rootRef) return;
        gsap.registerPlugin(ScrollTrigger);
        const ctx = gsap.context(() => {
          for (const el of gsap.utils.toArray<HTMLElement>("[data-scroll-band]")) {
            gsap.from(el, {
              y: 18,
              opacity: 0,
              duration: 0.5,
              ease: "power2.out",
              clearProps: "transform,opacity",
              scrollTrigger: {
                trigger: el,
                start: "top 88%",
                once: true,
              },
            });
          }
        }, rootRef);
        cleanupGsap = () => ctx.revert();
      })();
    }

    return () => {
      cleanupScrollFallback?.();
      cleanupGsap?.();
    };
  });

  createEffect(
    () => [playing(), currentBundle()] as const,
    ([isPlaying, bundle]) => {
      if (!isPlaying || !bundle || bundle.lap_timeline.length === 0) return;
      const timer = setInterval(() => {
        setLapIdx((prev) => {
          const next = prev + 1;
          if (next >= bundle.lap_timeline.length) {
            setPlaying(false);
            return prev;
          }
          return next;
        });
      }, 650);
      return () => clearInterval(timer);
    },
  );

  const currentFrame = createMemo<LapTimelineFrame | null>(() => {
    const b = currentBundle();
    if (!b || b.lap_timeline.length === 0) return null;
    const clamped = Math.max(0, Math.min(lapIdx(), b.lap_timeline.length - 1));
    return b.lap_timeline[clamped];
  });

  const visibleCars = createMemo(() => {
    const frame = currentFrame();
    if (!frame) return [];
    if (viewMode() === "engineer" || showAllCars()) return frame.cars;
    return frame.cars.slice(0, 10);
  });

  const rejoinSummary = createMemo(() => {
    const b = currentBundle();
    const pitLap = selectedPitLap();
    if (!b || pitLap === null) return null;
    return summarizeWhatIfPit(b.regret_curve, pitLap);
  });

  const causalStints = createMemo(() => {
    const b = currentBundle();
    if (!b) return [];
    const idx = Math.max(0, Math.min(lapIdx(), b.lap_timeline.length - 1));
    const map = buildCausalStints(b.lap_timeline, idx);
    const frameCars = currentFrame()?.cars ?? [];
    const limit = viewMode() === "engineer" ? 20 : 8;
    return frameCars.slice(0, limit).map((c) => ({
      code: c.driver_code,
      pos: c.live_position,
      team: c.team_name,
      stints: map.get(c.driver_number) ?? [],
    }));
  });

  const currentStory = createMemo(() => RACE_STORIES[activeSlug()] ?? RACE_STORIES["2025_sakhir"]);

  return (
    <div
      ref={(el) => {
        rootRef = el;
      }}
      {...stylex.attrs(s.page, isLightTheme() && lightTheme)}
    >
      <header class="flagship-header" {...stylex.attrs(s.header)}>
        <div
          id="scroll-progress"
          ref={(el) => {
            scrollProgressRef = el;
          }}
          aria-hidden="true"
        />
        <div {...stylex.attrs(s.headerInner)}>
          <div {...stylex.attrs(s.brandWrap)}>
            <span {...stylex.attrs(s.f1Badge)}>APEX WALL</span>
            <h1 {...stylex.attrs(s.h1)}>Causal F1 Strategy Studio</h1>
            <span {...stylex.attrs(s.subTag)}>
              86 Grand Prix (2023-2026) · WebGPU 3D · Rust/WASM
            </span>
          </div>

          <div {...stylex.attrs(s.controlsRow)}>
            <div {...stylex.attrs(s.segGroup)} role="navigation" aria-label="Main view">
              <button
                type="button"
                id="nav-replay"
                {...stylex.attrs(s.btn, navSection() === "replay" && s.btnActive)}
                onClick={() => setNavSection("replay")}
              >
                Pit-wall replay
              </button>
              <button
                type="button"
                id="nav-learn"
                {...stylex.attrs(s.btn, navSection() === "learn" && s.btnActive)}
                onClick={() => setNavSection("learn")}
              >
                Learn: How it works
              </button>
            </div>

            <div {...stylex.attrs(s.segGroup)} role="group" aria-label="Detail level">
              <button
                type="button"
                id="view-broadcast"
                {...stylex.attrs(s.btn, viewMode() === "broadcast" && s.btnActive)}
                onClick={() => setViewMode("broadcast")}
              >
                Broadcast view
              </button>
              <button
                type="button"
                id="view-engineer"
                {...stylex.attrs(s.btn, viewMode() === "engineer" && s.btnActive)}
                onClick={() => setViewMode("engineer")}
              >
                Race engineer
              </button>
            </div>

            <button
              type="button"
              id="theme-toggle"
              {...stylex.attrs(s.btnOutline)}
              onClick={() => setIsLightTheme((t) => !t)}
            >
              {isLightTheme() ? "Dark pit wall" : "Light sheet"}
            </button>

            <Show when={hasLiveServer()}>
              <span id="live-badge" class="mono" {...stylex.attrs(s.liveBadge)}>
                LIVE REPLAY SERVER ({liveRaceCount()} RACES)
              </span>
            </Show>
          </div>
        </div>
      </header>

      <Show when={loadError()}>
        {(err) => (
          <div {...stylex.attrs(s.rail)}>
            <div {...stylex.attrs(s.scoredWall)}>
              <strong>Bundle load error:</strong> {err()}
            </div>
          </div>
        )}
      </Show>

      <Show when={navSection() === "learn"}>
        <LearnSection activeBundle={currentBundle()} />
      </Show>

      <Show when={navSection() === "replay"}>
        <>
          <HeroTelemetryStage
            cases={manifest()?.case_studies ?? []}
            activeSlug={activeSlug()}
            bundle={currentBundle()}
            onSelectCase={(slug) => void selectCase(slug, manifest())}
            onInspectTrack={() =>
              trackSectionRef?.scrollIntoView({ behavior: "smooth", block: "start" })
            }
          />

          <Show when={currentBundle()}>
            {(b) => (
              <>
                <section {...stylex.attrs(s.bandAlt)}>
                  <div {...stylex.attrs(s.rail)}>
                    <div {...stylex.attrs(s.storyGrid)}>
                      <div>
                        <h3 {...stylex.attrs(s.sectionHeading)}>Pit-wall strategy brief</h3>
                        <p style={{ margin: "10px 0 0", opacity: 0.9, "max-width": "58ch" }}>
                          {currentStory().brief}
                        </p>
                        <p style={{ margin: "12px 0 0", "font-size": "13px", opacity: 0.78 }}>
                          <strong>Audit takeaway:</strong> {currentStory().verdict}
                        </p>
                      </div>

                      <div id="story-steps" {...stylex.attrs(s.storySteps)}>
                        <For each={currentStory().steps}>
                          {(step, idx) => (
                            <button
                              type="button"
                              {...stylex.attrs(
                                s.storyBtn,
                                activeStepIdx() === idx() && s.storyBtnActive,
                              )}
                              onClick={() => {
                                setActiveStepIdx(idx());
                                setPlaying(false);
                                setCamMode(step.camMode);
                                const targetIdx = b().lap_timeline.findIndex(
                                  (f) => f.lap_number >= step.lap,
                                );
                                setLapIdx(targetIdx >= 0 ? targetIdx : 0);
                              }}
                            >
                              <div style={{ "font-weight": 700, "margin-bottom": "4px" }}>
                                {step.title}
                              </div>
                              <div style={{ "font-size": "12px", opacity: 0.8 }}>
                                {step.summary}
                              </div>
                            </button>
                          )}
                        </For>
                      </div>
                    </div>
                  </div>
                </section>

                <section
                  id="track-stage"
                  ref={(el) => {
                    trackSectionRef = el;
                  }}
                  {...stylex.attrs(s.bandBordered)}
                >
                  <div {...stylex.attrs(s.rail)}>
                    <div {...stylex.attrs(s.toolbarRow)}>
                      <div style={{ display: "flex", gap: "10px", "align-items": "center" }}>
                        <h3 {...stylex.attrs(s.sectionHeading)}>3D Pit-Wall Track Monitor</h3>
                        <span
                          {...stylex.attrs(s.statusPill)}
                          style={{
                            "background-color":
                              currentFrame()?.track_status === "GREEN"
                                ? "rgba(34, 197, 94, 0.18)"
                                : "rgba(245, 158, 11, 0.22)",
                            color: currentFrame()?.track_status === "GREEN" ? "#22c55e" : "#f59e0b",
                          }}
                        >
                          {currentFrame()?.track_status ?? "GREEN"}
                        </span>
                        <span class="mono" style={{ "font-size": "12px", opacity: 0.8 }}>
                          Track {(currentFrame()?.track_temp ?? 30).toFixed(1)} C · SC next 5L:{" "}
                          {((currentFrame()?.sc_hazard_next5 ?? 0.03) * 100).toFixed(1)}%
                        </span>
                      </div>

                      <div {...stylex.attrs(s.pillRow)}>
                        <button
                          type="button"
                          id="cam-3d"
                          aria-pressed={camMode() === "3d" ? "true" : "false"}
                          {...stylex.attrs(s.pillBtn, camMode() === "3d" && s.pillBtnActive)}
                          onClick={() => setCamMode("3d")}
                        >
                          Helicopter 3D
                        </button>
                        <button
                          type="button"
                          id="cam-chase"
                          aria-pressed={camMode() === "chase" ? "true" : "false"}
                          {...stylex.attrs(s.pillBtn, camMode() === "chase" && s.pillBtnActive)}
                          onClick={() => setCamMode("chase")}
                        >
                          Chase target
                        </button>
                        <button
                          type="button"
                          id="cam-top"
                          aria-pressed={camMode() === "top" ? "true" : "false"}
                          {...stylex.attrs(s.pillBtn, camMode() === "top" && s.pillBtnActive)}
                          onClick={() => setCamMode("top")}
                        >
                          Top-down
                        </button>
                        <button
                          type="button"
                          id="cam-orbit"
                          aria-pressed={autoOrbit() ? "true" : "false"}
                          {...stylex.attrs(s.pillBtn, autoOrbit() && s.pillBtnActive)}
                          onClick={() => setAutoOrbit((o) => !o)}
                        >
                          Auto-orbit
                        </button>
                      </div>
                    </div>

                    <TrackWebGPUStage
                      trackSlug={b().slug}
                      frame={currentFrame()}
                      targetDriverNumber={b().target_driver_number}
                      camMode={camMode()}
                      autoOrbit={autoOrbit()}
                      rejoinPitLap={selectedPitLap()}
                      rejoinDelayS={rejoinSummary()?.delayS ?? 0}
                      isLightTheme={isLightTheme()}
                      onModeChange={(m) => setCamMode(m)}
                    />

                    <div {...stylex.attrs(s.rejoinStrip)}>
                      <div id="rejoin-pills" {...stylex.attrs(s.pillRow)}>
                        <strong style={{ "font-size": "12px" }}>
                          What-if pit lap (moves ghost):
                        </strong>
                        <For each={b().regret_curve.options}>
                          {(opt) => (
                            <Show when={opt.candidate_pit_lap !== null}>
                              <button
                                type="button"
                                class="mono"
                                {...stylex.attrs(
                                  s.pillBtn,
                                  selectedPitLap() === opt.candidate_pit_lap && s.pillBtnActive,
                                )}
                                onClick={() => setSelectedPitLap(opt.candidate_pit_lap)}
                              >
                                Box L{opt.candidate_pit_lap}
                                {opt.action_label === "ACTUAL_PIT_LAP_SIMULATED" ? " (Actual)" : ""}
                              </button>
                            </Show>
                          )}
                        </For>
                      </div>
                      <div id="rejoin-summary" style={{ "font-size": "12px", opacity: 0.88 }}>
                        {rejoinSummary()?.label ?? "Select a pit lap to project track rejoin."}
                      </div>
                    </div>

                    <div style={{ "margin-top": "14px" }}>
                      <div {...stylex.attrs(s.toolbarRow)}>
                        <span style={{ "font-size": "13px", "font-weight": 700 }}>
                          Leader lap{" "}
                          <span id="lap-readout" class="mono">
                            {currentFrame()?.lap_number ?? b().decision_lap}
                          </span>{" "}
                          of <span class="mono">{b().total_laps}</span>
                        </span>
                        <div {...stylex.attrs(s.pillRow)}>
                          <button
                            type="button"
                            {...stylex.attrs(s.pillBtn)}
                            onClick={() => {
                              setPlaying(false);
                              const idx = b().lap_timeline.findIndex(
                                (f) => f.lap_number === b().decision_lap,
                              );
                              setLapIdx(idx >= 0 ? idx : 0);
                            }}
                          >
                            Decision lap
                          </button>
                          <button
                            type="button"
                            {...stylex.attrs(s.pillBtn)}
                            onClick={() => setPlaying((p) => !p)}
                          >
                            {playing() ? "Pause" : "Play laps"}
                          </button>
                        </div>
                      </div>
                      <input
                        id="lap-slider"
                        type="range"
                        aria-label="Race lap timeline"
                        min="0"
                        max={Math.max(0, b().lap_timeline.length - 1)}
                        value={lapIdx()}
                        onInput={(e) => {
                          setPlaying(false);
                          setLapIdx(Number(e.currentTarget.value));
                        }}
                      />
                    </div>
                  </div>
                </section>

                <section data-scroll-band="" {...stylex.attrs(s.bandAlt)}>
                  <div {...stylex.attrs(s.rail)}>
                    <div {...stylex.attrs(s.cockpitGrid)}>
                      <div {...stylex.attrs(s.panel)}>
                        <div {...stylex.attrs(s.toolbarRow)}>
                          <div {...stylex.attrs(s.pillRow)}>
                            <strong style={{ "font-size": "15px" }}>
                              Live causal timing tower
                            </strong>
                            <button
                              type="button"
                              popovertarget="gloss-pit-corrected"
                              {...stylex.attrs(s.glossBtn)}
                            >
                              ? Virtual pos
                            </button>
                            <button
                              type="button"
                              popovertarget="gloss-deg-slope"
                              {...stylex.attrs(s.glossBtn)}
                            >
                              ? Tyre wear
                            </button>
                            <button
                              type="button"
                              popovertarget="gloss-aci-band"
                              {...stylex.attrs(s.glossBtn)}
                            >
                              ? Pace in 5L
                            </button>
                            <button
                              type="button"
                              popovertarget="gloss-pit-prob"
                              {...stylex.attrs(s.glossBtn)}
                            >
                              ? Box risk
                            </button>
                          </div>
                          <div {...stylex.attrs(s.pillRow)}>
                            <button
                              type="button"
                              {...stylex.attrs(s.pillBtn)}
                              onClick={() =>
                                setGapMode((g) => (g === "leader" ? "interval" : "leader"))
                              }
                            >
                              {gapMode() === "leader" ? "Gap to leader" : "Interval"}
                            </button>
                            <Show when={viewMode() === "broadcast"}>
                              <button
                                type="button"
                                {...stylex.attrs(s.pillBtn)}
                                onClick={() => setShowAllCars((a) => !a)}
                              >
                                {showAllCars() ? "Show top 10" : "Show all 20 cars"}
                              </button>
                            </Show>
                          </div>
                        </div>

                        <div class="table-wrapper" {...stylex.attrs(s.tableWrap)}>
                          <table {...stylex.attrs(s.table)}>
                            <thead>
                              <tr>
                                <th {...stylex.attrs(s.th)}>Driver</th>
                                <th {...stylex.attrs(s.th)}>Pos</th>
                                <th {...stylex.attrs(s.th)}>Virtual</th>
                                <th {...stylex.attrs(s.th)}>Tyre / age</th>
                                <th {...stylex.attrs(s.th)}>
                                  {gapMode() === "leader" ? "Gap" : "Int"}
                                </th>
                                <th {...stylex.attrs(s.th)}>Pen</th>
                                <th {...stylex.attrs(s.th)}>Tyre wear</th>
                                <th {...stylex.attrs(s.th)}>Pace in 5L</th>
                                <th {...stylex.attrs(s.th)}>Box risk</th>
                              </tr>
                            </thead>
                            <tbody id="timing-body">
                              <For each={visibleCars()}>
                                {(car, idx) => {
                                  const posDiff = car.live_position - car.pit_corrected_position;
                                  const diffStr =
                                    posDiff > 0
                                      ? ` (+${posDiff})`
                                      : posDiff < 0
                                        ? ` (${posDiff})`
                                        : "";
                                  return (
                                    <tr
                                      style={{
                                        "background-color":
                                          car.driver_number === b().target_driver_number
                                            ? "rgba(0, 210, 190, 0.08)"
                                            : "transparent",
                                      }}
                                    >
                                      <td {...stylex.attrs(s.td)} class="mono">
                                        <span
                                          style={{
                                            display: "inline-block",
                                            width: "4px",
                                            height: "12px",
                                            "margin-right": "6px",
                                            "border-radius": "1px",
                                            "background-color": getTeamColor(car.team_name),
                                            "vertical-align": "middle",
                                          }}
                                        />
                                        <strong>{car.driver_code}</strong> #{car.driver_number}
                                      </td>
                                      <td {...stylex.attrs(s.td)} class="mono">
                                        P{car.live_position}
                                      </td>
                                      <td {...stylex.attrs(s.td)} class="mono">
                                        P{car.pit_corrected_position}
                                        {diffStr}
                                      </td>
                                      <td {...stylex.attrs(s.td)} class="mono">
                                        <span
                                          style={{
                                            display: "inline-flex",
                                            "align-items": "center",
                                            "justify-content": "center",
                                            width: "18px",
                                            height: "18px",
                                            "border-radius": "999px",
                                            "border-width": "2px",
                                            "border-style": "solid",
                                            "border-color": compoundColor(car.compound),
                                            "font-size": "10px",
                                            "font-weight": 700,
                                            "margin-right": "6px",
                                          }}
                                        >
                                          {compoundLetter(car.compound)}
                                        </span>
                                        {car.tyre_age}L ({car.stops_completed}S)
                                      </td>
                                      <td {...stylex.attrs(s.td)} class="mono">
                                        {formatTimingGap(car, idx(), visibleCars(), gapMode())}
                                      </td>
                                      <td {...stylex.attrs(s.td)} class="mono">
                                        {car.unserved_penalty_s > 0
                                          ? `+${car.unserved_penalty_s.toFixed(0)}s`
                                          : "-"}
                                      </td>
                                      <td {...stylex.attrs(s.td)} class="mono">
                                        {car.deg_slope_mean !== null
                                          ? `${car.deg_slope_mean >= 0 ? "+" : ""}${car.deg_slope_mean.toFixed(3)} s/L`
                                          : "-"}
                                      </td>
                                      <td {...stylex.attrs(s.td)} class="mono">
                                        {car.pred_lap_h5_s !== null
                                          ? `${car.pred_lap_h5_s.toFixed(2)}s +- ${(car.pred_lap_h5_hw80_s ?? 0).toFixed(2)}`
                                          : "-"}
                                      </td>
                                      <td {...stylex.attrs(s.td)} class="mono">
                                        {car.pit_next_lap_prob !== null
                                          ? `${(car.pit_next_lap_prob * 100).toFixed(1)}%`
                                          : "-"}
                                      </td>
                                    </tr>
                                  );
                                }}
                              </For>
                            </tbody>
                          </table>
                        </div>
                      </div>

                      <div {...stylex.attrs(s.panel)}>
                        <strong
                          style={{ "font-size": "15px", display: "block", "margin-bottom": "10px" }}
                        >
                          Causal tyre stint progression (L1 to lap L)
                        </strong>
                        <div id="stint-rows" {...stylex.attrs(s.stintGrid)}>
                          <For each={causalStints()}>
                            {(row) => (
                              <div {...stylex.attrs(s.stintRow)}>
                                <span class="mono" style={{ width: "38px", "font-weight": 700 }}>
                                  {row.code}
                                </span>
                                <div {...stylex.attrs(s.stintBar)}>
                                  <For each={row.stints}>
                                    {(seg) => {
                                      const span = Math.max(1, seg.endLap - seg.startLap + 1);
                                      const widthPct = Math.max(4, (span / b().total_laps) * 100);
                                      return (
                                        <div
                                          title={`${seg.compound}: L${seg.startLap}-L${seg.endLap}`}
                                          style={{
                                            width: `${widthPct}%`,
                                            "background-color": compoundColor(seg.compound),
                                            "border-right": "1px solid #050608",
                                          }}
                                        />
                                      );
                                    }}
                                  </For>
                                </div>
                                <span class="mono" style={{ width: "28px", "text-align": "right" }}>
                                  P{row.pos}
                                </span>
                              </div>
                            )}
                          </For>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>

                <section data-scroll-band="" {...stylex.attrs(s.bandBordered)}>
                  <div {...stylex.attrs(s.rail)}>
                    <div {...stylex.attrs(s.divideStack)}>
                      <div {...stylex.attrs(s.scoredWall)}>
                        <span {...stylex.attrs(s.tagScored)}>
                          Scored against real race outcomes
                        </span>
                        <h3 {...stylex.attrs(s.sectionHeading)} style={{ "margin-bottom": "8px" }}>
                          How accurate were our 5-lap pace forecasts?
                        </h3>
                        <div
                          style={{
                            display: "flex",
                            "flex-wrap": "wrap",
                            gap: "18px",
                            "margin-bottom": "10px",
                          }}
                        >
                          <span class="mono">
                            Clean laps: <strong>{b().scored_target_h5.length}</strong>
                          </span>
                          <span class="mono">
                            Physics MAE:{" "}
                            <strong>{(b().scored_h5_summary.mae_m1_s ?? 0).toFixed(3)}s</strong>
                          </span>
                          <span class="mono">
                            Hybrid ML MAE:{" "}
                            <strong>{(b().scored_h5_summary.mae_hybrid_s ?? 0).toFixed(3)}s</strong>
                          </span>
                          <span class="mono">
                            Inside 80% band:{" "}
                            <strong>
                              {((b().scored_h5_summary.aci_cov80 ?? 0) * 100).toFixed(1)}%
                            </strong>
                          </span>
                        </div>
                        <ScoredPaceChart
                          points={b().scored_target_h5}
                          decisionLap={b().decision_lap}
                          circuit={b().title}
                        />
                      </div>

                      <div {...stylex.attrs(s.simWall)}>
                        <span {...stylex.attrs(s.tagSim)}>
                          Simulated counterfactual (not observed outcomes)
                        </span>
                        <h3 {...stylex.attrs(s.sectionHeading)} style={{ "margin-bottom": "8px" }}>
                          Simulated pit-window choices, joint 1-stop vs 2-stop plans, and live WASM
                          sandbox
                        </h3>
                        <button
                          type="button"
                          popovertarget="gloss-regret-pts"
                          {...stylex.attrs(s.glossBtn)}
                        >
                          ? Counterfactual regret
                        </button>

                        <div
                          id="regret-table-wrap"
                          class="table-wrapper"
                          {...stylex.attrs(s.tableWrap)}
                          style={{ "margin-top": "10px" }}
                        >
                          <table {...stylex.attrs(s.table)}>
                            <thead>
                              <tr>
                                <th {...stylex.attrs(s.th)}>Pit lap</th>
                                <th {...stylex.attrs(s.th)}>Tag</th>
                                <th {...stylex.attrs(s.th)}>E[pos]</th>
                                <th {...stylex.attrs(s.th)}>P10 / P50 / P90</th>
                                <th {...stylex.attrs(s.th)}>E[points]</th>
                                <th {...stylex.attrs(s.th)}>Regret (pts)</th>
                                <th {...stylex.attrs(s.th)}>P(better)</th>
                                <th {...stylex.attrs(s.th)}>Traffic delay</th>
                              </tr>
                            </thead>
                            <tbody id="regret-body">
                              <For each={b().regret_curve.options}>
                                {(opt, idx) => (
                                  <tr
                                    style={{
                                      "background-color":
                                        opt.candidate_pit_lap === b().regret_curve.best_pit_lap
                                          ? "rgba(59, 130, 246, 0.14)"
                                          : "transparent",
                                    }}
                                  >
                                    <td {...stylex.attrs(s.td)} class="mono">
                                      L{opt.candidate_pit_lap ?? "-"} ({opt.next_compound ?? "-"})
                                    </td>
                                    <td {...stylex.attrs(s.td)}>
                                      {opt.action_label === "ACTUAL_PIT_LAP_SIMULATED"
                                        ? "Actual lap (sim)"
                                        : "Counterfactual"}
                                    </td>
                                    <td {...stylex.attrs(s.td)} class="mono">
                                      {opt.expected_finish_pos.toFixed(2)}
                                    </td>
                                    <td {...stylex.attrs(s.td)} class="mono">
                                      P{Math.round(opt.p10_finish_pos)} / P
                                      {Math.round(opt.p50_finish_pos)} / P
                                      {Math.round(opt.p90_finish_pos)}
                                    </td>
                                    <td {...stylex.attrs(s.td)} class="mono">
                                      {opt.expected_points.toFixed(2)}
                                    </td>
                                    <td {...stylex.attrs(s.td)} class="mono">
                                      {(
                                        b().regret_curve.regret_points_by_option[idx()] ?? 0
                                      ).toFixed(2)}
                                    </td>
                                    <td {...stylex.attrs(s.td)} class="mono">
                                      {(
                                        (b().regret_curve.prob_better_pos_than_actual_by_option[
                                          idx()
                                        ] ?? 0) * 100
                                      ).toFixed(1)}
                                      %
                                    </td>
                                    <td {...stylex.attrs(s.td)} class="mono">
                                      {opt.expected_traffic_delay_s.toFixed(2)}s
                                    </td>
                                  </tr>
                                )}
                              </For>
                            </tbody>
                          </table>
                        </div>

                        <Show when={b().joint_strategy_options.length > 0}>
                          <div id="joint-panel" style={{ "margin-top": "14px" }}>
                            <strong
                              style={{
                                "font-size": "13px",
                                display: "block",
                                "margin-bottom": "6px",
                              }}
                            >
                              1-stop vs 2-stop joint strategy comparison (simulated)
                            </strong>
                            <div class="table-wrapper" {...stylex.attrs(s.tableWrap)}>
                              <table {...stylex.attrs(s.table)}>
                                <thead>
                                  <tr>
                                    <th {...stylex.attrs(s.th)}>Plan</th>
                                    <th {...stylex.attrs(s.th)}>Stop 1</th>
                                    <th {...stylex.attrs(s.th)}>Stop 2</th>
                                    <th {...stylex.attrs(s.th)}>E[pos]</th>
                                    <th {...stylex.attrs(s.th)}>E[points]</th>
                                    <th {...stylex.attrs(s.th)}>P(podium)</th>
                                    <th {...stylex.attrs(s.th)}>Traffic delay</th>
                                  </tr>
                                </thead>
                                <tbody id="joint-body">
                                  <For each={b().joint_strategy_options}>
                                    {(j) => (
                                      <tr>
                                        <td {...stylex.attrs(s.td)}>
                                          <strong>{j.plan_label}</strong>
                                        </td>
                                        <td {...stylex.attrs(s.td)} class="mono">
                                          L{j.stop1_lap} ({j.stop1_compound})
                                        </td>
                                        <td {...stylex.attrs(s.td)} class="mono">
                                          {j.stop2_lap
                                            ? `L${j.stop2_lap} (${j.stop2_compound ?? ""})`
                                            : "Stay out"}
                                        </td>
                                        <td {...stylex.attrs(s.td)} class="mono">
                                          {j.expected_finish_pos.toFixed(2)}
                                        </td>
                                        <td {...stylex.attrs(s.td)} class="mono">
                                          {j.expected_points.toFixed(2)}
                                        </td>
                                        <td {...stylex.attrs(s.td)} class="mono">
                                          {(j.prob_podium * 100).toFixed(0)}%
                                        </td>
                                        <td {...stylex.attrs(s.td)} class="mono">
                                          {j.expected_traffic_delay_s.toFixed(2)}s
                                        </td>
                                      </tr>
                                    )}
                                  </For>
                                </tbody>
                              </table>
                            </div>
                          </div>
                        </Show>

                        <LiveWasmSandbox
                          grid={b().sim_grid}
                          defaultDriverNumber={b().target_driver_number}
                          defaultCompound={b().regret_curve.options[0]?.next_compound ?? "MEDIUM"}
                          candidateLaps={b()
                            .regret_curve.options.map((o) => o.candidate_pit_lap)
                            .filter((v): v is number => v !== null)}
                          actualPitLap={b().actual_pit_lap}
                          onSelectPitLap={(lap) => setSelectedPitLap(lap)}
                        />
                      </div>
                    </div>
                  </div>
                </section>
              </>
            )}
          </Show>

          <section data-scroll-band="" {...stylex.attrs(s.bandAlt)}>
            <div {...stylex.attrs(s.rail)}>
              <div {...stylex.attrs(s.toolbarRow)}>
                <div>
                  <h3 {...stylex.attrs(s.sectionHeading)}>
                    86-race evidence ledger: what passed and what failed honestly
                  </h3>
                  <p style={{ margin: "4px 0 0", "font-size": "13px", opacity: 0.78 }}>
                    Fit on {manifest()?.n_races_train ?? 40} training races (2023-2024); evaluated
                    cold on {manifest()?.n_races_2025 ?? 24} unseen 2025 and{" "}
                    {manifest()?.n_races_2026 ?? 22} unseen 2026 races.
                  </p>
                </div>
                <button
                  type="button"
                  popovertarget="gloss-sc-rejected"
                  {...stylex.attrs(s.glossBtn)}
                >
                  ? Why ML-4 failed
                </button>
              </div>

              <div {...stylex.attrs(s.proofGrid)}>
                <div {...stylex.attrs(s.proofCard)}>
                  <strong style={{ "font-size": "13px" }}>
                    Pace &amp; pit models generalized across 2026 rules
                  </strong>
                  <p style={{ margin: "6px 0 0", "font-size": "12.5px", opacity: 0.85 }}>
                    Hybrid ML-1 + asymmetric Online ACI beat team-clustered M1-v2 on CRPS across
                    both 2025 (-0.032) and 2026 (-0.027) while holding 81.0% 2026 empirical
                    coverage; PM2 and CM1 remained calibrated out of sample.
                  </p>
                </div>
                <div {...stylex.attrs(s.proofCard)}>
                  <strong style={{ "font-size": "13px" }}>
                    Undercut scope &amp; 20-car coupling tradeoffs
                  </strong>
                  <p style={{ margin: "6px 0 0", "font-size": "12.5px", opacity: 0.85 }}>
                    Calibrated analytical undercut physics (UM1_Cal) beat pre-gap baselines cleanly
                    on wet/mixed races (-0.119 LL in 2025, -0.056 in 2026), while 20-car Sim20
                    explores multi-stop traffic trees at 62.4 ms per 1,000 rollouts in Rust.
                  </p>
                </div>
                <div {...stylex.attrs(s.proofCard)}>
                  <strong style={{ "font-size": "13px" }}>Honest negative gates kept intact</strong>
                  <p style={{ margin: "6px 0 0", "font-size": "12.5px", opacity: 0.85 }}>
                    Complex GBDT Safety Car prediction lost on LogLoss in both unseen seasons (ML-4
                    REJECTED in favor of regularized SCB1), and unclipped 2026 delay RMSE remains
                    dominated by off-track tail incidents.
                  </p>
                </div>
              </div>

              <details id="raw-benchmark-details" open={viewMode() === "engineer"}>
                <summary style={{ cursor: "pointer", "font-weight": 600, "font-size": "13px" }}>
                  Full 86-race quantitative metrics table (CRPS, LogLoss, Brier, ROC)
                </summary>
                <div
                  class="table-wrapper"
                  {...stylex.attrs(s.tableWrap)}
                  style={{ "margin-top": "8px" }}
                >
                  <table class="benchmark-table" {...stylex.attrs(s.table)}>
                    <thead>
                      <tr>
                        <th {...stylex.attrs(s.th)}>Model</th>
                        <th {...stylex.attrs(s.th)}>Task</th>
                        <th {...stylex.attrs(s.th)}>2025 Unseen (24)</th>
                        <th {...stylex.attrs(s.th)}>2026 Reg-Shift (22)</th>
                        <th {...stylex.attrs(s.th)}>Verdict</th>
                      </tr>
                    </thead>
                    <tbody id="benchmark-body">
                      <For each={manifest()?.models ?? []}>
                        {(m) => (
                          <tr>
                            <td {...stylex.attrs(s.td)}>
                              <strong>{m.model_id}</strong>
                            </td>
                            <td {...stylex.attrs(s.td)}>{m.task}</td>
                            <td {...stylex.attrs(s.td)} class="mono">
                              {m.split_2025}
                            </td>
                            <td {...stylex.attrs(s.td)} class="mono">
                              {m.split_2026}
                            </td>
                            <td {...stylex.attrs(s.td)} class="mono">
                              {m.verdict}
                            </td>
                          </tr>
                        )}
                      </For>
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          </section>
        </>
      </Show>

      <For each={GLOSSARY}>
        {(item) => (
          <div id={item.id} popover="auto" {...stylex.attrs(s.popover)}>
            <strong style={{ display: "block", "margin-bottom": "6px", "font-size": "14px" }}>
              {item.term}
            </strong>
            <p style={{ margin: 0, "font-size": "13px", opacity: 0.9 }}>{item.body}</p>
          </div>
        )}
      </For>
    </div>
  );
}
