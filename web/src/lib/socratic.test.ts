import { describe, expect, it } from "vitest";
import { createLocalProgressStore, type StorageLike } from "./progressStore";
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

  it("persists decisions across loads, increments attempts, and ignores malformed storage JSON", async () => {
    const storage = createMemoryStorage();
    const store = createLocalProgressStore("principia-progress-v1:f1-strategy-lab", storage);

    await store.recordDecision("pf-bahrain-2023", "box-l14");
    const updated = await store.recordDecision("pf-bahrain-2023", "extend-l18");
    expect(updated.decisions["pf-bahrain-2023"]?.attempts).toBe(2);
    expect(updated.decisions["pf-bahrain-2023"]?.chosenOption).toBe("extend-l18");

    const reloaded = await createLocalProgressStore(
      "principia-progress-v1:f1-strategy-lab",
      storage,
    ).load();
    expect(reloaded.decisions["pf-bahrain-2023"]?.chosenOption).toBe("extend-l18");

    const corruptStore = createLocalProgressStore(
      "principia-progress-v1:f1-strategy-lab",
      createMemoryStorage({ "principia-progress-v1:f1-strategy-lab": "{broken" }),
    );
    const safe = await corruptStore.load();
    expect(safe.decisions).toEqual({});
  });
});
