import * as stylex from "@stylexjs/stylex";
import { createEffect, createMemo, For, onSettled } from "solid-js";
import { getTeamColor, getTrackProfile } from "../data/circuits";
import { tokens } from "../styles/tokens.stylex";
import type { CaseStudyAuditBundle, CaseStudyIndexEntry } from "../types";

export interface HeroTelemetryStageProps {
  cases: CaseStudyIndexEntry[];
  activeSlug: string;
  bundle: CaseStudyAuditBundle | null;
  onSelectCase: (slug: string) => void;
  onInspectTrack: () => void;
}

const s = stylex.create({
  hero: {
    position: "relative",
    overflow: "hidden",
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    backgroundColor: tokens.bgCanvas,
  },
  inner: {
    position: "relative",
    maxWidth: "1440px",
    margin: "0 auto",
    padding: "24px 28px 18px",
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.15fr) minmax(0, 0.85fr)",
    gap: "24px",
    alignItems: "center",
    zIndex: 2,
    "@media (max-width: 960px)": {
      gridTemplateColumns: "1fr",
      padding: "18px 16px 16px",
      gap: "16px",
    },
  },
  leftCol: {
    display: "flex",
    flexDirection: "column",
    gap: "14px",
    minWidth: 0,
  },
  metaLine: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "10px",
    fontSize: "12px",
    fontWeight: 600,
    color: tokens.textMuted,
  },
  driverChip: {
    display: "inline-flex",
    alignItems: "center",
    gap: "7px",
    padding: "4px 10px",
    borderRadius: "2px",
    backgroundColor: tokens.bgSurface,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    color: tokens.textPrimary,
    fontSize: "12px",
    fontWeight: 700,
  },
  title: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "clamp(2.75rem, 6.2vw, 5.4rem)",
    fontWeight: 800,
    lineHeight: 0.94,
    letterSpacing: "-0.02em",
    color: tokens.textPrimary,
  },
  subtitle: {
    margin: 0,
    maxWidth: "62ch",
    fontSize: "15.5px",
    lineHeight: 1.5,
    color: tokens.textMuted,
  },
  kpiStrip: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
    gap: "1px",
    backgroundColor: tokens.borderSubtle,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    borderRadius: "3px",
    overflow: "hidden",
    maxWidth: "640px",
  },
  kpiCell: {
    padding: "10px 12px",
    backgroundColor: tokens.bgPanel,
    display: "flex",
    flexDirection: "column",
    gap: "3px",
  },
  kpiLabel: {
    fontSize: "11px",
    color: tokens.textSubtle,
  },
  kpiVal: {
    fontSize: "16px",
    fontWeight: 700,
    color: tokens.textPrimary,
  },
  actions: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "10px",
    marginTop: "4px",
  },
  primaryBtn: {
    padding: "10px 18px",
    borderRadius: "3px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.accentRed,
    backgroundColor: tokens.accentRed,
    color: "#ffffff",
    fontSize: "13px",
    fontWeight: 700,
    cursor: "pointer",
  },
  secondaryBtn: {
    padding: "10px 14px",
    borderRadius: "3px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderStrong,
    backgroundColor: tokens.bgSurface,
    color: tokens.accentCyan,
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
  },
  circuitStage: {
    position: "relative",
    minWidth: 0,
    padding: "14px",
    borderRadius: "4px",
    backgroundColor: tokens.bgSurface,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
  },
  circuitSvg: {
    width: "100%",
    height: "auto",
    display: "block",
  },
  circuitFoot: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: "10px",
    marginTop: "8px",
    paddingTop: "8px",
    borderTopWidth: "1px",
    borderTopStyle: "solid",
    borderTopColor: tokens.borderSubtle,
    fontSize: "12px",
    color: tokens.textMuted,
  },
  railWrap: {
    maxWidth: "1440px",
    margin: "0 auto",
    padding: "0 28px 18px",
    "@media (max-width: 960px)": {
      padding: "0 16px 14px",
    },
  },
  tabRow: {
    display: "grid",
    gridTemplateColumns: "repeat(4, minmax(0, 1fr))",
    gap: "8px",
    "@media (max-width: 820px)": {
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    },
    "@media (max-width: 480px)": {
      gridTemplateColumns: "1fr",
    },
  },
  raceTab: {
    textAlign: "left",
    padding: "10px 12px",
    borderRadius: "3px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    borderBottomWidth: "3px",
    borderBottomColor: tokens.borderSubtle,
    backgroundColor: tokens.bgSurface,
    color: tokens.textMuted,
    fontSize: "13px",
    fontWeight: 600,
    cursor: "pointer",
    transition: "border-color 140ms ease, color 140ms ease, background-color 140ms ease",
  },
  raceTabActive: {
    borderColor: tokens.borderStrong,
    borderBottomColor: tokens.accentRed,
    backgroundColor: tokens.bgElevated,
    color: tokens.textPrimary,
  },
});

export function HeroTelemetryStage(props: HeroTelemetryStageProps) {
  let heroRoot: HTMLElement | undefined;
  let racingPathRef: SVGPathElement | undefined;

  const profile = createMemo(() => getTrackProfile(props.activeSlug));

  const projectedTrack = createMemo(() => {
    const pts = profile().spline.points;
    if (pts.length === 0) return { pathD: "", startPt: { x: 450, y: 220 } };
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (-p.y < minY) minY = -p.y;
      if (-p.y > maxY) maxY = -p.y;
    }
    const W = 900;
    const H = 440;
    const pad = 42;
    const spanX = Math.max(1e-3, maxX - minX);
    const spanY = Math.max(1e-3, maxY - minY);
    const scale = Math.min((W - 2 * pad) / spanX, (H - 2 * pad) / spanY);
    const ox = (W - spanX * scale) * 0.5;
    const oy = (H - spanY * scale) * 0.5;
    const mapped = pts.map((p) => ({
      x: ox + (p.x - minX) * scale,
      y: oy + (-p.y - minY) * scale,
    }));
    const d = `M ${mapped.map((m) => `${m.x.toFixed(1)},${m.y.toFixed(1)}`).join(" L ")} Z`;
    return { pathD: d, startPt: mapped[0] };
  });

  onSettled(() => {
    if (
      typeof window === "undefined" ||
      !heroRoot ||
      !window.matchMedia("(prefers-reduced-motion: no-preference)").matches
    ) {
      return;
    }
    let cleanup: (() => void) | undefined;
    void import("gsap").then(({ gsap }) => {
      if (!heroRoot) return;
      const ctx = gsap.context(() => {
        gsap.from("[data-hero-stagger]", {
          y: 16,
          opacity: 0,
          duration: 0.55,
          stagger: 0.06,
          ease: "power3.out",
          clearProps: "transform,opacity",
        });
      }, heroRoot);
      cleanup = () => ctx.revert();
    });
    return () => {
      cleanup?.();
    };
  });

  createEffect(
    () => props.activeSlug,
    () => {
      if (
        typeof window === "undefined" ||
        !racingPathRef ||
        !window.matchMedia("(prefers-reduced-motion: no-preference)").matches
      ) {
        return;
      }
      const pathEl = racingPathRef;
      const len = pathEl.getTotalLength();
      if (!Number.isFinite(len) || len <= 0) return;
      void import("gsap").then(({ gsap }) => {
        gsap.killTweensOf(pathEl);
        gsap.set(pathEl, { strokeDasharray: len, strokeDashoffset: len });
        gsap.to(pathEl, {
          strokeDashoffset: 0,
          duration: 1.05,
          ease: "power2.out",
        });
      });
    },
  );

  const activeTeamColor = createMemo(() =>
    props.bundle ? getTeamColor(props.bundle.target_team_name) : "#ff1e2d",
  );

  return (
    <section
      id="hero-stage"
      ref={(el) => {
        heroRoot = el;
      }}
      {...stylex.attrs(s.hero)}
    >
      <div {...stylex.attrs(s.inner)}>
        <div {...stylex.attrs(s.leftCol)}>
          <div data-hero-stagger="" {...stylex.attrs(s.metaLine)}>
            <span {...stylex.attrs(s.driverChip)}>
              <span
                style={{
                  width: "8px",
                  height: "8px",
                  "border-radius": "1px",
                  "background-color": activeTeamColor(),
                  display: "inline-block",
                }}
              />
              {props.bundle
                ? `${props.bundle.target_driver_code} #${props.bundle.target_driver_number} · ${props.bundle.target_team_name}`
                : "86-race benchmark suite"}
            </span>
            <span class="mono">
              {props.bundle ? `${props.bundle.year} ${props.bundle.circuit}` : "2023-2026 OpenF1"}
            </span>
          </div>

          <h2 data-hero-stagger="" {...stylex.attrs(s.title)}>
            {props.bundle ? props.bundle.title : "Causal F1 Pit-Wall Strategy Studio"}
          </h2>

          <p data-hero-stagger="" {...stylex.attrs(s.subtitle)}>
            {props.bundle
              ? props.bundle.subtitle
              : "Online Kalman tyre degradation, delayed-feedback conformal bands, and coupled 20-car Monte Carlo sweeps compiled to Rust WebAssembly."}
          </p>

          <div data-hero-stagger="" {...stylex.attrs(s.kpiStrip)}>
            <div {...stylex.attrs(s.kpiCell)}>
              <span {...stylex.attrs(s.kpiLabel)}>Decision lap</span>
              <span class="mono" {...stylex.attrs(s.kpiVal)}>
                L{props.bundle?.decision_lap ?? "-"} / {props.bundle?.total_laps ?? "-"}
              </span>
            </div>
            <div {...stylex.attrs(s.kpiCell)}>
              <span {...stylex.attrs(s.kpiLabel)}>Actual pit / finish</span>
              <span class="mono" {...stylex.attrs(s.kpiVal)}>
                L{props.bundle?.actual_pit_lap ?? "-"} · P
                {props.bundle?.actual_finish_position ?? "-"}
              </span>
            </div>
            <div {...stylex.attrs(s.kpiCell)}>
              <span {...stylex.attrs(s.kpiLabel)}>Ex-ante H+5 MAE</span>
              <span class="mono" {...stylex.attrs(s.kpiVal)}>
                {(props.bundle?.scored_h5_summary.mae_hybrid_s ?? 0).toFixed(3)}s
              </span>
            </div>
            <div {...stylex.attrs(s.kpiCell)}>
              <span {...stylex.attrs(s.kpiLabel)}>80% ACI coverage</span>
              <span class="mono" {...stylex.attrs(s.kpiVal)}>
                {((props.bundle?.scored_h5_summary.aci_cov80 ?? 0) * 100).toFixed(1)}%
              </span>
            </div>
          </div>

          <div data-hero-stagger="" {...stylex.attrs(s.actions)}>
            <button
              type="button"
              {...stylex.attrs(s.primaryBtn)}
              onClick={() => props.onInspectTrack()}
            >
              Inspect 3D track
            </button>
            <button
              type="button"
              popovertarget="gloss-strictly-causal"
              {...stylex.attrs(s.secondaryBtn)}
            >
              ? Strictly causal guarantee
            </button>
          </div>
        </div>

        <div
          data-hero-stagger=""
          class="parallax-circuit-backdrop"
          {...stylex.attrs(s.circuitStage)}
          style={{
            background: `radial-gradient(circle at 50% 45%, ${activeTeamColor()}18 0%, transparent 70%)`,
          }}
        >
          <svg
            viewBox="0 0 900 440"
            {...stylex.attrs(s.circuitSvg)}
            role="img"
            aria-label={`${profile().name} circuit silhouette`}
          >
            <defs>
              <linearGradient id="heroTrackGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stop-color="#ff1e2d" />
                <stop offset="60%" stop-color="#ff8000" />
                <stop offset="100%" stop-color="#00d2be" />
              </linearGradient>
            </defs>
            <path
              d={projectedTrack().pathD}
              fill="none"
              stroke="rgba(149, 159, 177, 0.22)"
              stroke-width="11"
              stroke-linejoin="round"
              stroke-linecap="round"
            />
            <path
              ref={(el) => {
                racingPathRef = el;
              }}
              d={projectedTrack().pathD}
              fill="none"
              stroke="url(#heroTrackGrad)"
              stroke-width="3.8"
              stroke-linejoin="round"
              stroke-linecap="round"
            />
            <circle
              cx={projectedTrack().startPt.x}
              cy={projectedTrack().startPt.y}
              r="7"
              fill="#ff1e2d"
              stroke="#ffffff"
              stroke-width="2"
            />
          </svg>
          <div {...stylex.attrs(s.circuitFoot)}>
            <span style={{ "font-weight": 700 }}>{profile().name}</span>
            <span class="mono">
              {profile().lengthKm} · {profile().turns} corners · Ref {profile().refLapS.toFixed(1)}s
              · Pit loss {profile().pitLossS.toFixed(1)}s
            </span>
          </div>
        </div>
      </div>

      <div {...stylex.attrs(s.railWrap)}>
        <div
          id="case-tablist"
          role="tablist"
          aria-label="Grand Prix case studies"
          {...stylex.attrs(s.tabRow)}
        >
          <For each={props.cases}>
            {(cs) => (
              <button
                type="button"
                role="tab"
                aria-selected={props.activeSlug === cs.slug ? "true" : "false"}
                {...stylex.attrs(s.raceTab, props.activeSlug === cs.slug && s.raceTabActive)}
                onClick={() => props.onSelectCase(cs.slug)}
              >
                {cs.title}
              </button>
            )}
          </For>
        </div>
      </div>
    </section>
  );
}
