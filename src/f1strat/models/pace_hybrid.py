"""Hybrid residual GBDT pace forecaster and delayed-feedback Online ACI."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass

import numpy as np
from scipy.stats import norm
from sklearn.ensemble import HistGradientBoostingRegressor
from threadpoolctl import threadpool_limits

from f1strat.core.types import LapRecord, RaceData
from f1strat.metrics import HORIZONS, ScoredPoint, cluster_bootstrap_diff, summarize_points
from f1strat.models.pace_bayes import HierarchicalOnlineForecaster, PoolingMode, PriorParams

COMPOUND_TO_ID: dict[str, float] = {
    "SOFT": 0.0,
    "MEDIUM": 1.0,
    "HARD": 2.0,
    "INTERMEDIATE": 3.0,
    "WET": 4.0,
}

FEATURE_NAMES: tuple[str, ...] = (
    "m1_slope_mean",
    "m1_slope_std",
    "m1_pred_std",
    "last_resid_1",
    "last_resid_2",
    "ewma_resid_3",
    "last_lap_delta",
    "s1_drift",
    "s2_drift",
    "s3_drift",
    "st_speed_delta",
    "field_pace_trend",
    "field_clean_resid",
    "stint_lap",
    "tyre_age",
    "lap_fraction",
    "compound_id",
    "is_wet_compound",
    "rainfall",
    "track_temp",
    "track_temp_delta",
    "gap_ahead_finish",
    "gap_ahead_delta",
    "in_drs",
)


@dataclass
class _DriverTracker:
    stint_number: int = -1
    last_clean_dur: float | None = None
    first_s1: float | None = None
    first_s2: float | None = None
    first_s3: float | None = None
    st_speeds: list[float] | None = None
    resids: list[float] | None = None
    ewma_resid: float = 0.0
    lap_durs_by_num: dict[int, float] | None = None

    def reset_stint(self, stint_number: int) -> None:
        self.stint_number = stint_number
        self.last_clean_dur = None
        self.first_s1 = None
        self.first_s2 = None
        self.first_s3 = None
        self.st_speeds = []
        self.resids = []
        self.ewma_resid = 0.0


class CausalFeatureStream:
    """Forward-only causal feature extractor aligned strictly to lap finish_ts."""

    def __init__(self, priors: PriorParams, pooling_mode: PoolingMode = "team_adaptive") -> None:
        self.priors = priors
        self.m1 = HierarchicalOnlineForecaster(priors, pooling_mode=pooling_mode)
        self._total_laps = 55
        self._race_start_temp: float | None = None
        self._trackers: dict[int, _DriverTracker] = {}
        # Recent causal field deltas: (finish_ts, driver_number, pace_trend_per_lap)
        self._field_trends: deque[tuple[float, int, float]] = deque()
        # Recent causal 1-step M1 residuals across the field: (finish_ts, driver_number, resid)
        self._field_resids: deque[tuple[float, int, float]] = deque()

    def reset(self, circuit: str, total_laps: int) -> None:
        self.m1.reset(circuit)
        self._total_laps = max(total_laps, 1)
        self._race_start_temp = None
        self._trackers = {}
        self._field_trends.clear()
        self._field_resids.clear()

    def observe(self, lp: LapRecord) -> None:
        if self._race_start_temp is None:
            self._race_start_temp = lp.track_temp

        # Capture strictly causal 1-step-ahead prediction BEFORE observing lp!
        pre_fc = self.m1.predict(lp.driver_number, 1)
        self.m1.observe(lp)

        tr = self._trackers.get(lp.driver_number)
        if tr is None:
            tr = _DriverTracker(lap_durs_by_num={})
            self._trackers[lp.driver_number] = tr
        if tr.stint_number != lp.stint_number:
            tr.reset_stint(lp.stint_number)
        if tr.lap_durs_by_num is None:
            tr.lap_durs_by_num = {}

        # Only update clean-lap trackers on physically valid green-flag laps (strictly causal)
        is_causal_valid = (
            lp.lap_number > 1
            and not lp.is_pit_in
            and not lp.is_pit_out
            and not lp.is_neutralized
            and 55.0 <= lp.lap_duration <= 135.0
        )
        if not is_causal_valid:
            return

        if tr.first_s1 is None and lp.duration_s1 is not None:
            tr.first_s1 = lp.duration_s1
        if tr.first_s2 is None and lp.duration_s2 is not None:
            tr.first_s2 = lp.duration_s2
        if tr.first_s3 is None and lp.duration_s3 is not None:
            tr.first_s3 = lp.duration_s3
        if lp.st_speed is not None and tr.st_speeds is not None:
            tr.st_speeds.append(lp.st_speed)

        if pre_fc is not None and tr.resids is not None:
            resid = float(np.clip(lp.lap_duration - pre_fc.mean, -6.0, 6.0))
            tr.resids.append(resid)
            tr.ewma_resid = 0.55 * resid + 0.45 * tr.ewma_resid
            self._field_resids.append((lp.finish_ts, lp.driver_number, resid))

        # 3-lap within-stint pace trend for field-wide drying/rubbering signal
        prev3 = tr.lap_durs_by_num.get(lp.lap_number - 3)
        if prev3 is not None and lp.stint_lap >= 4:
            trend = float(np.clip((lp.lap_duration - prev3) / 3.0, -4.0, 4.0))
            self._field_trends.append((lp.finish_ts, lp.driver_number, trend))

        tr.lap_durs_by_num[lp.lap_number] = lp.lap_duration
        tr.last_clean_dur = lp.lap_duration

        # Prune field deques to last 240s strictly <= lp.finish_ts
        cutoff_trend = lp.finish_ts - 240.0
        while self._field_trends and self._field_trends[0][0] < cutoff_trend:
            self._field_trends.popleft()
        cutoff_res = lp.finish_ts - 180.0
        while self._field_resids and self._field_resids[0][0] < cutoff_res:
            self._field_resids.popleft()

    def build_features(self, lp: LapRecord, horizon: int) -> tuple[np.ndarray, float, float] | None:
        fc = self.m1.predict(lp.driver_number, horizon)
        post = self.m1.posterior(lp.driver_number)
        tr = self._trackers.get(lp.driver_number)
        if fc is None or post is None or tr is None:
            return None

        mean_vec, cov_mat = post
        resids = tr.resids or []
        r1 = resids[-1] if len(resids) >= 1 else 0.0
        r2 = resids[-2] if len(resids) >= 2 else r1

        prev1 = (
            tr.lap_durs_by_num.get(lp.lap_number - 1) if tr.lap_durs_by_num is not None else None
        )
        lap_delta = float(np.clip(lp.lap_duration - prev1, -4.0, 4.0)) if prev1 is not None else 0.0

        s1_d = (
            float(np.clip(lp.duration_s1 - tr.first_s1, -5.0, 5.0))
            if lp.duration_s1 is not None and tr.first_s1 is not None
            else 0.0
        )
        s2_d = (
            float(np.clip(lp.duration_s2 - tr.first_s2, -5.0, 5.0))
            if lp.duration_s2 is not None and tr.first_s2 is not None
            else 0.0
        )
        s3_d = (
            float(np.clip(lp.duration_s3 - tr.first_s3, -5.0, 5.0))
            if lp.duration_s3 is not None and tr.first_s3 is not None
            else 0.0
        )

        st_delta = 0.0
        if lp.st_speed is not None and tr.st_speeds is not None and len(tr.st_speeds) >= 2:
            st_delta = float(lp.st_speed - float(np.median(tr.st_speeds)))

        other_trends = [v for _, dn, v in self._field_trends if dn != lp.driver_number]
        field_trend = float(np.median(other_trends)) if len(other_trends) >= 3 else 0.0

        other_resids = [v for _, dn, v in self._field_resids if dn != lp.driver_number]
        field_resid = float(np.median(other_resids)) if len(other_resids) >= 3 else 0.0

        t0 = self._race_start_temp if self._race_start_temp is not None else lp.track_temp
        comp_id = COMPOUND_TO_ID.get(lp.compound, 1.0)
        is_wet = 1.0 if lp.compound in ("INTERMEDIATE", "WET") else 0.0

        vec = np.array(
            [
                float(mean_vec[1]),
                float(np.sqrt(max(cov_mat[1, 1], 1e-8))),
                fc.std,
                r1,
                r2,
                tr.ewma_resid,
                lap_delta,
                s1_d,
                s2_d,
                s3_d,
                st_delta,
                field_trend,
                field_resid,
                float(lp.stint_lap),
                float(lp.tyre_age),
                float(lp.lap_number) / float(self._total_laps),
                comp_id,
                is_wet,
                float(lp.rainfall),
                lp.track_temp,
                lp.track_temp - t0,
                lp.gap_ahead_finish,
                lp.gap_ahead_finish - lp.gap_ahead_start,
                1.0 if lp.gap_ahead_finish < 1.0 else 0.0,
            ],
            dtype=float,
        )
        return vec, fc.mean, fc.std


class OnlineACI:
    """Strictly causal Horizon-Scaled Delayed-Feedback Adaptive Conformal Inference.

    Scales step size inversely with forecast horizon H (`base_step / H`) so delayed
    multi-lap feedback waves at H=5..10 do not oscillate or inflate interval widths.
    """

    def __init__(
        self,
        alpha: float,
        step_size: float = 0.04,
        horizon: int = 1,
        wet_step_mult: float = 3.0,
    ) -> None:
        self.alpha = alpha
        self.horizon = max(horizon, 1)
        self.step_size = step_size / float(self.horizon)
        self.wet_step_mult = max(wet_step_mult, 1.0)
        self.q = float(norm.ppf(1.0 - alpha / 2.0))
        self._pending: dict[tuple[int, int], tuple[float, float, float]] = {}

    def register(
        self,
        driver_number: int,
        target_lap: int,
        pred_mean: float,
        pred_std: float,
    ) -> float:
        half_width = self.q * max(pred_std, 1e-4)
        self._pending[(driver_number, target_lap)] = (pred_mean, pred_std, half_width)
        return half_width

    def resolve_if_present(self, lp: LapRecord) -> None:
        """Update conformal multiplier strictly AFTER target lap lp has actually finished."""
        key = (lp.driver_number, lp.lap_number)
        item = self._pending.pop(key, None)
        if item is None:
            return
        if not lp.is_clean:
            return
        pred_mean, _, issued_hw = item
        miss = 1.0 if abs(lp.lap_duration - pred_mean) > issued_hw else 0.0
        # Symmetric wet-regime step boost speeds up rain-transition adaptation while keeping
        # stationary coverage at exact 1 - alpha and leaving dry races untouched.
        is_wet = lp.rainfall > 0 or lp.compound in ("INTERMEDIATE", "WET")
        eff_step = self.step_size * self.wet_step_mult if is_wet else self.step_size
        q_max = 3.5 if is_wet else 2.8
        self.q = float(np.clip(self.q + eff_step * (miss - self.alpha), 0.65, q_max))


@dataclass
class HybridPaceBundle:
    models: dict[int, HistGradientBoostingRegressor]


def fit_hybrid_residual_models(
    train_races: list[RaceData],
    priors: PriorParams,
) -> HybridPaceBundle:
    """Fit regularized residual GBDT per horizon strictly on training races."""
    x_by_h: dict[int, list[np.ndarray]] = {h: [] for h in HORIZONS}
    y_by_h: dict[int, list[float]] = {h: [] for h in HORIZONS}

    for race in train_races:
        stream = CausalFeatureStream(priors)
        stream.reset(race.circuit, race.total_laps)
        by_dl = {(lp.driver_number, lp.lap_number): lp for lp in race.laps}

        for lp in race.laps:
            stream.observe(lp)
            if not lp.is_clean:
                continue
            for h in HORIZONS:
                fut = by_dl.get((lp.driver_number, lp.lap_number + h))
                if fut is None or not fut.is_clean or fut.stint_number != lp.stint_number:
                    continue
                built = stream.build_features(lp, h)
                if built is None:
                    continue
                vec, m1_mean, _ = built
                resid = float(np.clip(fut.lap_duration - m1_mean, -4.5, 4.5))
                x_by_h[h].append(vec)
                y_by_h[h].append(resid)

    models: dict[int, HistGradientBoostingRegressor] = {}
    for h in HORIZONS:
        x_arr = np.vstack(x_by_h[h])
        y_arr = np.asarray(y_by_h[h], dtype=float)
        reg = HistGradientBoostingRegressor(
            loss="squared_error",
            max_depth=4,
            min_samples_leaf=40,
            learning_rate=0.04,
            max_iter=120,
            l2_regularization=4.0,
            random_state=42 + h,
        )
        reg.fit(x_arr, y_arr)
        models[h] = reg

    return HybridPaceBundle(models=models)


@dataclass
class ACISummary:
    cov80: float
    cov90: float
    mean_hw80: float
    mean_hw90: float
    n: int


def evaluate_hybrid_pace(
    races: list[RaceData],
    priors: PriorParams,
    bundle: HybridPaceBundle,
) -> tuple[
    dict[str, list[ScoredPoint]],
    dict[int, ACISummary],
    dict[str, dict[int, ACISummary]],
]:
    """Compare M1_HierarchicalPool vs Hybrid_ML (Gaussian & Online ACI) strictly causally."""
    m1_pts: list[ScoredPoint] = []
    hyb_pts: list[ScoredPoint] = []
    hyb_aci_pts: list[ScoredPoint] = []

    aci_hits80: dict[int, list[float]] = {h: [] for h in HORIZONS}
    aci_hits90: dict[int, list[float]] = {h: [] for h in HORIZONS}
    aci_hw80: dict[int, list[float]] = {h: [] for h in HORIZONS}
    aci_hw90: dict[int, list[float]] = {h: [] for h in HORIZONS}
    aci_by_race: dict[
        str, dict[int, tuple[list[float], list[float], list[float], list[float]]]
    ] = {}

    for race in races:
        stream = CausalFeatureStream(priors)
        stream.reset(race.circuit, race.total_laps)
        by_dl = {(lp.driver_number, lp.lap_number): lp for lp in race.laps}
        race_label = f"{race.spec.year}_{race.spec.circuit}"
        aci_by_race[race_label] = {h: ([], [], [], []) for h in HORIZONS}

        # Pass 1: strictly causal feature extraction in lap order (independent of GBDT outputs).
        built_rows: dict[tuple[int, int], tuple[float, float]] = {}
        vecs_by_h: dict[int, list[np.ndarray]] = {h: [] for h in HORIZONS}
        keys_by_h: dict[int, list[tuple[int, int]]] = {h: [] for h in HORIZONS}

        for lp_idx, lp in enumerate(race.laps):
            stream.observe(lp)
            if not lp.is_clean:
                continue
            for h in HORIZONS:
                built = stream.build_features(lp, h)
                if built is None:
                    continue
                vec, m1_mean, m1_std = built
                built_rows[(lp_idx, h)] = (m1_mean, m1_std)
                vecs_by_h[h].append(vec)
                keys_by_h[h].append((lp_idx, h))

        # Batch GBDT predictions per race+horizon with 1 OpenMP thread to avoid ~7ms spin-up/row.
        resid_map: dict[tuple[int, int], float] = {}
        with threadpool_limits(limits=1, user_api="openmp"):
            for h in HORIZONS:
                if not vecs_by_h[h]:
                    continue
                preds = bundle.models[h].predict(np.vstack(vecs_by_h[h]))
                for key, val in zip(keys_by_h[h], preds, strict=True):
                    resid_map[key] = float(val)

        # Pass 2: exact chronological OnlineACI registration and delayed resolution.
        aci80 = {h: OnlineACI(alpha=0.20, step_size=0.04, horizon=h) for h in HORIZONS}
        aci90 = {h: OnlineACI(alpha=0.10, step_size=0.04, horizon=h) for h in HORIZONS}

        for lp_idx, lp in enumerate(race.laps):
            for h in HORIZONS:
                aci80[h].resolve_if_present(lp)
                aci90[h].resolve_if_present(lp)

            if not lp.is_clean:
                continue

            stint_key = f"{race.spec.session_key}_{lp.driver_number}_{lp.stint_number}"
            is_dry = lp.compound in ("SOFT", "MEDIUM", "HARD")

            for h in HORIZONS:
                item = built_rows.get((lp_idx, h))
                if item is None:
                    continue
                m1_mean, m1_std = item
                hyb_mean = m1_mean + resid_map[(lp_idx, h)]

                # Register causally with Online ACI BEFORE looking at future outcome
                hw80 = aci80[h].register(lp.driver_number, lp.lap_number + h, hyb_mean, m1_std)
                hw90 = aci90[h].register(lp.driver_number, lp.lap_number + h, hyb_mean, m1_std)

                fut = by_dl.get((lp.driver_number, lp.lap_number + h))
                if fut is None or not fut.is_clean or fut.stint_number != lp.stint_number:
                    continue

                m1_pts.append(
                    ScoredPoint(
                        race_label=race_label,
                        circuit=race.circuit,
                        year=race.spec.year,
                        split=race.spec.split,
                        driver_code=lp.driver_code,
                        compound=lp.compound,
                        stint_lap=lp.stint_lap,
                        stint_key=stint_key,
                        horizon=h,
                        actual=fut.lap_duration,
                        pred_mean=m1_mean,
                        pred_std=m1_std,
                        has_rain=race.has_rain,
                        is_dry_compound=is_dry,
                    )
                )
                hyb_pts.append(
                    ScoredPoint(
                        race_label=race_label,
                        circuit=race.circuit,
                        year=race.spec.year,
                        split=race.spec.split,
                        driver_code=lp.driver_code,
                        compound=lp.compound,
                        stint_lap=lp.stint_lap,
                        stint_key=stint_key,
                        horizon=h,
                        actual=fut.lap_duration,
                        pred_mean=hyb_mean,
                        pred_std=m1_std,
                        has_rain=race.has_rain,
                        is_dry_compound=is_dry,
                    )
                )
                # Equivalent Gaussian std implied by ACI 80% half-width for CRPS/NLL audit
                aci_equiv_std = hw80 / 1.28155
                hyb_aci_pts.append(
                    ScoredPoint(
                        race_label=race_label,
                        circuit=race.circuit,
                        year=race.spec.year,
                        split=race.spec.split,
                        driver_code=lp.driver_code,
                        compound=lp.compound,
                        stint_lap=lp.stint_lap,
                        stint_key=stint_key,
                        horizon=h,
                        actual=fut.lap_duration,
                        pred_mean=hyb_mean,
                        pred_std=aci_equiv_std,
                        has_rain=race.has_rain,
                        is_dry_compound=is_dry,
                    )
                )
                hit80 = 1.0 if abs(fut.lap_duration - hyb_mean) <= hw80 else 0.0
                hit90 = 1.0 if abs(fut.lap_duration - hyb_mean) <= hw90 else 0.0
                aci_hits80[h].append(hit80)
                aci_hits90[h].append(hit90)
                aci_hw80[h].append(hw80)
                aci_hw90[h].append(hw90)
                r80, r90, rhw80, rhw90 = aci_by_race[race_label][h]
                r80.append(hit80)
                r90.append(hit90)
                rhw80.append(hw80)
                rhw90.append(hw90)

    overall_aci: dict[int, ACISummary] = {}
    for h in HORIZONS:
        overall_aci[h] = ACISummary(
            cov80=float(np.mean(aci_hits80[h])) if aci_hits80[h] else 0.0,
            cov90=float(np.mean(aci_hits90[h])) if aci_hits90[h] else 0.0,
            mean_hw80=float(np.mean(aci_hw80[h])) if aci_hw80[h] else 0.0,
            mean_hw90=float(np.mean(aci_hw90[h])) if aci_hw90[h] else 0.0,
            n=len(aci_hits80[h]),
        )

    race_aci: dict[str, dict[int, ACISummary]] = {}
    for rl, hmap in aci_by_race.items():
        race_aci[rl] = {}
        for h, (r80, r90, rhw80, rhw90) in hmap.items():
            race_aci[rl][h] = ACISummary(
                cov80=float(np.mean(r80)) if r80 else 0.0,
                cov90=float(np.mean(r90)) if r90 else 0.0,
                mean_hw80=float(np.mean(rhw80)) if rhw80 else 0.0,
                mean_hw90=float(np.mean(rhw90)) if rhw90 else 0.0,
                n=len(r80),
            )

    return (
        {
            "M1_HierarchicalPool": m1_pts,
            "Hybrid_ML_RawStd": hyb_pts,
            "Hybrid_ML_OnlineACI": hyb_aci_pts,
        },
        overall_aci,
        race_aci,
    )


def summarize_hybrid_pace(
    results: dict[str, list[ScoredPoint]],
    aci_summary: dict[int, ACISummary],
) -> dict[str, dict[str, dict[str, float]]]:
    out: dict[str, dict[str, dict[str, float]]] = {}
    for h in HORIZONS:
        m1_h = [p for p in results["M1_HierarchicalPool"] if p.horizon == h]
        hyb_h = [p for p in results["Hybrid_ML_RawStd"] if p.horizon == h]
        aci_h = [p for p in results["Hybrid_ML_OnlineACI"] if p.horizon == h]
        out[f"H{h}"] = {
            "M1_HierarchicalPool": summarize_points(m1_h),
            "Hybrid_ML_RawStd": summarize_points(hyb_h),
            "Hybrid_ML_OnlineACI": summarize_points(aci_h),
            "aci_exact": {
                "cov80": aci_summary[h].cov80,
                "cov90": aci_summary[h].cov90,
                "mean_hw80_s": aci_summary[h].mean_hw80,
                "mean_hw90_s": aci_summary[h].mean_hw90,
            },
            "boot_hyb_minus_m1_mae": cluster_bootstrap_diff(hyb_h, m1_h, "mae"),
            "boot_hyb_minus_m1_crps": cluster_bootstrap_diff(hyb_h, m1_h, "crps"),
            "boot_aci_minus_m1_crps": cluster_bootstrap_diff(aci_h, m1_h, "crps"),
        }
    return out
