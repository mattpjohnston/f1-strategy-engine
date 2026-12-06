import * as stylex from "@stylexjs/stylex";
import { Link } from "@tanstack/solid-router";
import type { JSX } from "@solidjs/web";
import { tokens } from "../styles/tokens.stylex";

export interface F1TopBarProps {
  activeRoute: "story" | "pitwall";
  isLightTheme: boolean;
  onToggleTheme: () => void;
  extraControls?: JSX.Element;
  scrollProgressRef?: (el: HTMLDivElement) => void;
}

const s = stylex.create({
  header: {
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: tokens.borderSubtle,
    backgroundColor: tokens.bgPanel,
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
    gap: "10px",
  },
  brandWrap: {
    display: "flex",
    alignItems: "center",
    gap: "10px",
  },
  badge: {
    display: "inline-flex",
    alignItems: "center",
    padding: "2px 8px",
    borderRadius: "2px",
    backgroundColor: tokens.accentRed,
    color: "#ffffff",
    fontFamily: "var(--font-display)",
    fontSize: "13px",
    fontWeight: 800,
    letterSpacing: "0.06em",
    textDecoration: "none",
  },
  title: {
    margin: 0,
    fontFamily: "var(--font-display)",
    fontSize: "19px",
    fontWeight: 800,
    letterSpacing: "0.01em",
    color: tokens.textPrimary,
    textDecoration: "none",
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
    padding: "4px 12px",
    borderRadius: "999px",
    color: tokens.textMuted,
    fontSize: "12px",
    fontWeight: 600,
    textDecoration: "none",
  },
  navLinkActive: {
    backgroundColor: tokens.bgElevated,
    color: tokens.textPrimary,
  },
  btnOutline: {
    padding: "5px 11px",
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
    <header class="flagship-header" {...stylex.attrs(s.header)}>
      <div
        id="scroll-progress"
        ref={(el) => {
          props.scrollProgressRef?.(el);
        }}
        aria-hidden="true"
      />
      <div {...stylex.attrs(s.inner)}>
        <div {...stylex.attrs(s.brandWrap)}>
          <Link to="/" {...stylex.attrs(s.badge)}>
            APEX WALL
          </Link>
          <Link to="/" {...stylex.attrs(s.title)}>
            Causal F1 Strategy Studio
          </Link>
        </div>

        <nav {...stylex.attrs(s.controlsRow)} aria-label="Primary studio navigation">
          <div {...stylex.attrs(s.navGroup)}>
            <Link
              to="/"
              id="nav-story"
              {...stylex.attrs(s.navLink, props.activeRoute === "story" && s.navLinkActive)}
            >
              Story &amp; Lab
            </Link>
            <Link
              to="/pit-wall"
              id="nav-pitwall"
              {...stylex.attrs(s.navLink, props.activeRoute === "pitwall" && s.navLinkActive)}
            >
              Live Pit Wall
            </Link>
          </div>

          {props.extraControls}

          <button
            type="button"
            id="theme-toggle"
            {...stylex.attrs(s.btnOutline)}
            onClick={() => props.onToggleTheme()}
          >
            {props.isLightTheme ? "Dark pit wall" : "Light sheet"}
          </button>
        </nav>
      </div>
    </header>
  );
}
