import type { BenchmarkManifestBundle, CaseStudyAuditBundle } from "../types";

export async function fetchManifestBundle(): Promise<BenchmarkManifestBundle> {
  const resp = await fetch("/bundles/benchmark_manifest.json");
  if (!resp.ok) throw new Error(`HTTP ${resp.status} loading benchmark_manifest.json`);
  return (await resp.json()) as BenchmarkManifestBundle;
}

export async function fetchCaseStudyBundle(
  slug: string,
  manifest: BenchmarkManifestBundle | null,
): Promise<CaseStudyAuditBundle> {
  const entry = manifest?.case_studies.find((c) => c.slug === slug);
  const filename = entry?.filename ?? `case_${slug}.json`;
  const resp = await fetch(`/bundles/${filename}`);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${filename}`);
  return (await resp.json()) as CaseStudyAuditBundle;
}

export async function probeLiveReplayServer(): Promise<number | null> {
  try {
    const meta = document.querySelector('meta[name="f1strat-live-server"][content="true"]');
    if (!meta) return null;
    const hResp = await fetch("/api/health");
    if (!hResp.ok) return null;
    const hJson = (await hResp.json()) as { status?: string; cached_races?: number };
    return hJson.status === "ok" ? (hJson.cached_races ?? 0) : null;
  } catch {
    return null;
  }
}
