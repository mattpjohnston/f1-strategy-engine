import { describe, expect, it } from "vitest";
import {
  createLocalProgressStore,
  mergeProgressSnapshots,
  migrateLegacyDecisions,
  type StorageLike,
} from "./progressStore";
import {
  F1_CROSS_LAB_LINKS,
  F1_SOURCES,
  PIT_WALL_SCENARIOS,
  exportSocraticMarkdown,
  type SocraticContextPacket,
} from "./socratic";

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
}

describe("F1 Socratic Context & Pit-Wall Scenarios", () => {
  it("keeps all 4 bundled races covered by Pit-Wall Productive Failure scenarios", () => {
    expect(PIT_WALL_SCENARIOS).toHaveLength(4);
    for (const sc of PIT_WALL_SCENARIOS) {
      expect(sc.options.some((o) => o.id === sc.recommendedId)).toBe(true);
    }
  });

  it("redacts ground truth before decision commit and includes CrossLabLink bridges", () => {
    const packet: SocraticContextPacket = {
      labId: "f1-strategy-lab",
      missionId: PIT_WALL_SCENARIOS[0].id,
      activeLens: "ds_ml",
      productiveFailureCommitted: false,
      learnerPrediction: { chosen_option: "box-l14" },
      simulationState: { frozen_lap: 11 },
      groundTruth: { best_e_pts: 22.52 },
      subskills: [
        {
          subskillId: "F1.1",
          label: "Causal boundaries & lap_end leakage prevention",
          level: 3,
          lens: "ds_ml",
        },
      ],
      sources: F1_SOURCES,
      crossLabLinks: F1_CROSS_LAB_LINKS,
      promptQuestion: PIT_WALL_SCENARIOS[0].socraticQuestion,
    };

    const locked = exportSocraticMarkdown(packet);
    expect(locked).toContain("LOCKED until learner commits a decision");
    expect(locked).not.toContain("22.52");
    expect(locked).toContain("space-physics-lab");

    const unlocked = exportSocraticMarkdown({
      ...packet,
      productiveFailureCommitted: true,
    });
    expect(unlocked).toContain("22.52");
  });

  it("migrates legacy mastery keys, merges deterministically, and round-trips JSON export/import", async () => {
    const storage = createMemoryStorage({
      "f1strat-mastery-v1": JSON.stringify({ "pf-bahrain-2023": "box-l14" }),
    });
    const store = createLocalProgressStore("f1-strategy-lab", {
      legacyKey: "f1strat-mastery-v1",
      storage,
    });

    const loaded = await store.load();
    expect(loaded.schemaVersion).toBe(1);
    expect(loaded.decisions["pf-bahrain-2023"]?.chosenOption).toBe("box-l14");

    await store.recordDecision("pf-silverstone-2024", "box-inter-l27");
    const exported = await store.exportJson();

    const remoteSnap = migrateLegacyDecisions(
      "f1-strategy-lab",
      JSON.stringify({ "pf-las-vegas-2024": "extend-hard" }),
      "2026-12-06T20:00:00.000Z",
    );
    expect(remoteSnap).not.toBeNull();
    const merged = mergeProgressSnapshots(await store.load(), remoteSnap!);
    expect(merged.decisions["pf-bahrain-2023"]?.chosenOption).toBe("box-l14");
    expect(merged.decisions["pf-silverstone-2024"]?.chosenOption).toBe("box-inter-l27");
    expect(merged.decisions["pf-las-vegas-2024"]?.chosenOption).toBe("extend-hard");

    const secondStore = createLocalProgressStore("f1-strategy-lab", {
      storage: createMemoryStorage(),
    });
    const imported = await secondStore.importJson(exported);
    expect(imported.decisions["pf-silverstone-2024"]?.chosenOption).toBe("box-inter-l27");
  });
});
