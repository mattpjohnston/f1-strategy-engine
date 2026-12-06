import type {
  DryCompound,
  JointStrategyOption,
  PitWindowRegretCurve,
  SimInitialGrid,
  SimPerturbation,
} from "../types";
import init, {
  sweep_joint_strategies_json,
  sweep_pit_window_json,
} from "../wasm/f1strat_sim_core.js";
import wasmUrl from "../wasm/f1strat_sim_core_bg.wasm?url";

export interface WasmSweepRequest {
  requestId: number;
  grid: SimInitialGrid;
  driverNumber: number;
  candidatePitLaps: number[];
  nextCompound: DryCompound;
  actualPitLap: number | null;
  stop2Laps: number[] | null;
  stop2Compounds: DryCompound[] | null;
  perturbation: SimPerturbation;
  nRollouts: number;
  seed: number;
}

export interface WasmSweepResponse {
  requestId: number;
  ok: true;
  elapsedMs: number;
  curve: PitWindowRegretCurve;
  joint: JointStrategyOption[];
}

export interface WasmSweepError {
  requestId: number;
  ok: false;
  error: string;
}

let initPromise: Promise<void> | null = null;

async function ensureReady(): Promise<void> {
  if (!initPromise) {
    initPromise = init({ module_or_path: wasmUrl }).then(() => undefined);
  }
  await initPromise;
}

self.onmessage = async (ev: MessageEvent<WasmSweepRequest>) => {
  const req = ev.data;
  try {
    await ensureReady();
    const gridJson = JSON.stringify(req.grid);
    const pertJson = JSON.stringify(req.perturbation);
    const t0 = performance.now();
    const curveJson = sweep_pit_window_json(
      gridJson,
      req.driverNumber,
      JSON.stringify(req.candidatePitLaps),
      req.nextCompound,
      req.actualPitLap ?? undefined,
      pertJson,
      req.nRollouts,
      req.seed,
      true,
    );
    let joint: JointStrategyOption[] = [];
    if (req.grid.rainfall === 0 && req.grid.total_laps - req.grid.decision_lap >= 20) {
      const jointJson = sweep_joint_strategies_json(
        gridJson,
        req.driverNumber,
        JSON.stringify(req.candidatePitLaps.slice(0, 3)),
        JSON.stringify(["MEDIUM", "HARD"]),
        req.stop2Laps ? JSON.stringify(req.stop2Laps) : undefined,
        req.stop2Compounds ? JSON.stringify(req.stop2Compounds) : undefined,
        pertJson,
        Math.min(req.nRollouts, 300),
        req.seed,
        6,
      );
      joint = JSON.parse(jointJson) as JointStrategyOption[];
    }
    const elapsedMs = Math.round((performance.now() - t0) * 10) / 10;
    const msg: WasmSweepResponse = {
      requestId: req.requestId,
      ok: true,
      elapsedMs,
      curve: JSON.parse(curveJson) as PitWindowRegretCurve,
      joint,
    };
    self.postMessage(msg);
  } catch (err) {
    const msg: WasmSweepError = {
      requestId: req.requestId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(msg);
  }
};
