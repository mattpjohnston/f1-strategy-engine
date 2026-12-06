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
  /** Zero-copy Int32Array buffer transferred from the main thread when present. */
  candidatePitLapsBuf?: Int32Array<ArrayBuffer>;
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
  /** Zero-copy Float64Array (stride 6: lap, evPts, expPos, regret, probPodium, trafficDelayS). */
  packedCurve: Float64Array<ArrayBuffer>;
  joint: JointStrategyOption[];
}

export interface WasmSweepError {
  requestId: number;
  ok: false;
  error: string;
}

let initPromise: Promise<void> | null = null;
let cachedGridKey = "";
let cachedGridJson = "";

async function ensureReady(): Promise<void> {
  if (!initPromise) {
    initPromise = init({ module_or_path: wasmUrl }).then(() => undefined);
  }
  await initPromise;
}

function packCurveBuffer(curve: PitWindowRegretCurve): Float64Array<ArrayBuffer> {
  const n = curve.options.length;
  const stride = 6;
  const buf = new Float64Array(n * stride);
  for (let i = 0; i < n; i++) {
    const opt = curve.options[i];
    const base = i * stride;
    buf[base] = opt.candidate_pit_lap ?? -1;
    buf[base + 1] = opt.expected_points;
    buf[base + 2] = opt.expected_finish_pos;
    buf[base + 3] = curve.regret_points_by_option[i] ?? 0;
    buf[base + 4] = opt.prob_podium;
    buf[base + 5] = opt.expected_traffic_delay_s;
  }
  return buf;
}

self.onmessage = async (ev: MessageEvent<WasmSweepRequest>) => {
  const req = ev.data;
  try {
    await ensureReady();
    const gridKey = `${req.grid.session_key}:${req.grid.decision_lap}:${req.grid.cars.length}:${req.grid.track_temp}`;
    if (gridKey !== cachedGridKey) {
      cachedGridKey = gridKey;
      cachedGridJson = JSON.stringify(req.grid);
    }
    const gridJson = cachedGridJson;
    const candidateLaps = req.candidatePitLapsBuf
      ? Array.from(req.candidatePitLapsBuf)
      : req.candidatePitLaps;
    const pertJson = JSON.stringify(req.perturbation);
    const t0 = performance.now();
    const curveJson = sweep_pit_window_json(
      gridJson,
      req.driverNumber,
      JSON.stringify(candidateLaps),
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
        JSON.stringify(candidateLaps.slice(0, 3)),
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
    const curve = JSON.parse(curveJson) as PitWindowRegretCurve;
    const packedCurve = packCurveBuffer(curve);
    const msg: WasmSweepResponse = {
      requestId: req.requestId,
      ok: true,
      elapsedMs,
      curve,
      packedCurve,
      joint,
    };
    self.postMessage(msg, { transfer: [packedCurve.buffer] });
  } catch (err) {
    const msg: WasmSweepError = {
      requestId: req.requestId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(msg);
  }
};
