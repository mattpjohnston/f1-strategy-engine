import * as stylex from "@stylexjs/stylex";
import type { JSX } from "@solidjs/web";
import { Link } from "@tanstack/solid-router";
import { tokens } from "../styles/tokens.stylex";

export interface F1TopBarProps {
  activeRoute: "home" | "lab1" | "pitwall";
  isLightTheme: boolean;
  onToggleTheme: () => void;
  extraControls?: JSX.Element;
}

const ROUTE_SUBTITLES: Record<F1TopBarProps["activeRoute"], string> = {
  home: "Curriculum Guide",
  lab1: "Unit 1 Signals, Noise & Outliers",
  pitwall: "Grand Prix Pit Wall",
};

const s = stylex.create({
  header: {
    position: "sticky",
    top: 0,
    zIndex: 40,
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
    backdropFilter: "blur(14px)",
    padding: "9px 24px",
    "@media (max-width: 720px)": {
      padding: "8px 14px",
    },
  },
  inner: {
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
    alignItems: "baseline",
    gap: "12px",
  },
  title: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "22px",
    fontWeight: 700,
    letterSpacing: "-0.01em",
    color: tokens.textPrimary,
    textDecoration: "none",
  },
  sub: {
    fontSize: "12.5px",
    color: tokens.textMuted,
  },
  controlsRow: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
    alignItems: "center",
  },
  navGroup: {
    display: "inline-flex",
    padding: "2px",
    borderRadius: "999px",
    backgroundColor: tokens.bgSurface,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: tokens.borderSubtle,
    gap: "2px",
  },
  navLink: {
    padding: "5px 12px",
    borderRadius: "999px",
    color: tokens.textMuted,
    fontSize: "12.5px",
    fontWeight: 600,
    textDecoration: "none",
  },
  navLinkActive: {
    backgroundColor: tokens.bgElevated,
    color: tokens.textPrimary,
  },
  btnOutline: {
    padding: "5px 12px",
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
});

export function F1TopBar(props: F1TopBarProps) {
  return (
    <header {...stylex.attrs(s.header)}>
      <div {...stylex.attrs(s.inner)}>
        <div {...stylex.attrs(s.brandWrap)}>
          <Link to="/" {...stylex.attrs(s.title)}>
            Apex Wall
          </Link>
          <span {...stylex.attrs(s.sub)}>{ROUTE_SUBTITLES[props.activeRoute]}</span>
        </div>

        <nav aria-label="Studio navigation" {...stylex.attrs(s.controlsRow)}>
          <div {...stylex.attrs(s.navGroup)}>
            <Link
              id="nav-home"
              to="/"
              aria-current={props.activeRoute === "home" ? "page" : undefined}
              {...stylex.attrs(s.navLink, props.activeRoute === "home" && s.navLinkActive)}
            >
              Guide
            </Link>
            <Link
              id="nav-lab1"
              to="/labs/signals-and-noise"
              aria-current={props.activeRoute === "lab1" ? "page" : undefined}
              {...stylex.attrs(s.navLink, props.activeRoute === "lab1" && s.navLinkActive)}
            >
              Unit 1 Signals
            </Link>
            <Link
              id="nav-pitwall"
              to="/pit-wall"
              aria-current={props.activeRoute === "pitwall" ? "page" : undefined}
              {...stylex.attrs(s.navLink, props.activeRoute === "pitwall" && s.navLinkActive)}
            >
              Pit Wall
            </Link>
          </div>

          {props.extraControls}

          <button
            id="theme-toggle"
            type="button"
            {...stylex.attrs(s.btnOutline)}
            onClick={() => props.onToggleTheme()}
          >
            {props.isLightTheme ? "Dark Slate" : "Paddock Paper"}
          </button>
        </nav>
      </div>
    </header>
  );
}
