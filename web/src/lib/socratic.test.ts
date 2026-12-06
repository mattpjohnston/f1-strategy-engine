import { describe, expect, it } from "vitest";
import {
  F1_CROSS_LAB_LINKS,
  F1_SOURCES,
  PIT_WALL_SCENARIOS,
  exportSocraticMarkdown,
  type SocraticContextPacket,
} from "./socratic";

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
          subskillId: "F1.6",
          label: "Counterfactual CRN pit-window sweeps",
          level: 3,
          lens: "simulation",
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
});
