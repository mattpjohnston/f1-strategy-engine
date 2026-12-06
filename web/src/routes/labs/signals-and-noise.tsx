import * as stylex from "@stylexjs/stylex";
import { createFileRoute } from "@tanstack/solid-router";
import { createSignal, onSettled } from "solid-js";
import { F1TopBar } from "../../components/F1TopBar";
import { SignalsNoiseLab } from "../../components/SignalsNoiseLab";
import { fetchCaseStudyBundle } from "../../lib/raceBundles";
import { isLightTheme, toggleTheme } from "../../lib/theme";
import { lightTheme, tokens } from "../../styles/tokens.stylex";
import type { CaseStudyAuditBundle } from "../../types";

export const Route = createFileRoute("/labs/signals-and-noise")({
  component: SignalsNoiseRoute,
});

const s = stylex.create({
  page: {
    minHeight: "100vh",
    backgroundColor: tokens.bgCanvas,
    color: tokens.textPrimary,
  },
});

function SignalsNoiseRoute() {
  const [bundle, setBundle] = createSignal<CaseStudyAuditBundle | null>(null);

  onSettled(() => {
    void fetchCaseStudyBundle("2025_sakhir", null)
      .then((b) => setBundle(b))
      .catch(() => undefined);
  });

  return (
    <div {...stylex.attrs(s.page, isLightTheme() && lightTheme)}>
      <F1TopBar activeRoute="lab1" isLightTheme={isLightTheme()} onToggleTheme={toggleTheme} />
      <main>
        <SignalsNoiseLab caseBundle={bundle()} />
      </main>
    </div>
  );
}
