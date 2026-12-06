import * as stylex from "@stylexjs/stylex";
import { createFileRoute } from "@tanstack/solid-router";
import { createSignal, onSettled } from "solid-js";
import { F1TopBar } from "../../components/F1TopBar";
import { PitStrategyLab } from "../../components/PitStrategyLab";
import { fetchCaseStudyBundle, fetchManifestBundle } from "../../lib/raceBundles";
import { isLightTheme, toggleTheme } from "../../lib/theme";
import { lightTheme, tokens } from "../../styles/tokens.stylex";
import type { BenchmarkManifestBundle, CaseStudyAuditBundle } from "../../types";

export const Route = createFileRoute("/labs/pit-strategy")({
  component: PitStrategyLabRoute,
});

const s = stylex.create({
  page: {
    minHeight: "100vh",
    backgroundColor: tokens.bgCanvas,
    color: tokens.textPrimary,
  },
});

function PitStrategyLabRoute() {
  const [manifest, setManifest] = createSignal<BenchmarkManifestBundle | null>(null);
  const [activeSlug, setActiveSlug] = createSignal("2025_sakhir");
  const [bundle, setBundle] = createSignal<CaseStudyAuditBundle | null>(null);

  const loadSlug = async (slug: string, currentManifest: BenchmarkManifestBundle | null) => {
    setActiveSlug(slug);
    try {
      const b = await fetchCaseStudyBundle(slug, currentManifest);
      setBundle(b);
    } catch {
      // Static bundle errors are surfaced in interactive controls when null
    }
  };

  onSettled(() => {
    void fetchManifestBundle()
      .then((m) => {
        setManifest(m);
        return loadSlug(activeSlug(), m);
      })
      .catch(() => loadSlug("2025_sakhir", null));
  });

  return (
    <div {...stylex.attrs(s.page, isLightTheme() && lightTheme)}>
      <F1TopBar activeRoute="lab1" isLightTheme={isLightTheme()} onToggleTheme={toggleTheme} />
      <main>
        <PitStrategyLab
          activeBundle={bundle()}
          manifest={manifest()}
          onSelectRaceSlug={(slug) => void loadSlug(slug, manifest())}
        />
      </main>
    </div>
  );
}
