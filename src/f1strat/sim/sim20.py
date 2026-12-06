"""Vectorized coupled 20-car Monte Carlo counterfactual race simulator.

Combines strictly causal M1-v2 team-clustered pace posteriors, calibrated ML-2 rival
pit-trigger and dry compound policies, ML-3 overtaking and blocked-lap traffic delay,
regularized ML-4 SC/VSC hazard, and FIA race-control penalty tracking.
"""

from __future__ import annotations

import math
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field, field_validator
from threadpoolctl import threadpool_limits

from f1strat.core.events import LapEvent, RaceControlEvent, WeatherEvent
from f1strat.core.penalties import CausalPenaltyTracker
from f1strat.core.types import DRY_COMPOUNDS, LapRecord, RaceData
from f1strat.ingest.loader import build_event_stream
from f1strat.ingest.practice import load_practice_priors
from f1strat.models.overtake import OvertakeModelBundle
from f1strat.models.pace_bayes import HierarchicalOnlineForecaster, PriorParams
from f1strat.models.pit_policy import (
    DEFAULT_FIELD_HARD_PIT_SHARE,
    DEFAULT_FIELD_MEDIUM_PIT_SHARE,
    DRY_COMPOUND_CLASSES,
    TWO_COMPOUND_FINAL_STOP_LAPS,
    DryCompound,
    PitPolicyBundle,
)
from f1strat.models.sc_hazard import SCHazardModelBundle, prob_to_per_lap_hazard

FIA_POINTS_TABLE: tuple[float, ...] = (25.0, 18.0, 15.0, 12.0, 10.0, 8.0, 6.0, 4.0, 2.0, 1.0)
_COMPOUND_TO_CODE: dict[str, int] = {"SOFT": 0, "MEDIUM": 1, "HARD": 2, "INTERMEDIATE": 3, "WET": 4}
_CODE_TO_DRY: tuple[DryCompound, ...] = DRY_COMPOUND_CLASSES
_THREAD_SWITCH_ROWS = 2000
_SC_PACE_ADD_S = 35.0
_VSC_PACE_ADD_S = 24.0
_SC_PIT_DISCOUNT = 0.58
_MIN_BLOCKED_GAP_S = 0.35
_DRIVE_THROUGH_UNSERVED_PENALTY_S = 20.0
_DEFAULT_ST_SPEED_KPH = 315.0


class SimCarInitialState(BaseModel):
    """Strictly causal per-car state at the simulation decision cutoff."""

    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    driver_number: int = Field(ge=1, le=99)
    driver_code: str = Field(min_length=1, max_length=8)
    team_name: str = Field(min_length=1)
    lap_number: int = Field(ge=1)
    cum_time_s: float = Field(allow_inf_nan=False)
    compound: str = Field(min_length=1)
    tyre_age: int = Field(ge=0)
    stint_number: int = Field(ge=1)
    stops_completed: int = Field(ge=0)
    used_soft: bool
    used_medium: bool
    used_hard: bool
    start_compound: str = Field(min_length=1)
    alpha_mean: float = Field(gt=30.0, lt=200.0, allow_inf_nan=False)
    alpha_std: float = Field(ge=0.0, allow_inf_nan=False)
    beta_mean: float = Field(ge=-0.2, le=0.6, allow_inf_nan=False)
    beta_std: float = Field(ge=0.0, allow_inf_nan=False)
    alpha_beta_cov: float = Field(allow_inf_nan=False)
    unserved_penalty_s: float = Field(ge=0.0, allow_inf_nan=False)
    has_unserved_drive_through: bool = False
    st_speed_kph: float = Field(default=_DEFAULT_ST_SPEED_KPH, gt=150.0, lt=400.0)
    pace_drop_last_3: float = Field(default=0.0, allow_inf_nan=False)
    stuck_in_traffic_laps: int = Field(default=0, ge=0)
    last_pit_lap: int = -99


class SimInitialGrid(BaseModel):
    """Strictly causal full-field snapshot used to seed coupled 20-car rollouts."""

    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    session_key: int = Field(ge=1)
    year: int = Field(ge=2018, le=2035)
    circuit: str = Field(min_length=1)
    decision_lap: int = Field(ge=1)
    total_laps: int = Field(ge=2)
    track_temp: float = Field(ge=-20.0, le=90.0, allow_inf_nan=False)
    rainfall: int = Field(ge=0, le=1)
    is_neutralized_now: bool = False
    laps_since_neutralized: int = Field(default=0, ge=0)
    circuit_overtake_rate: float = Field(default=0.08, ge=0.0, le=1.0, allow_inf_nan=False)
    circuit_sc_rate: float = Field(default=0.03, ge=0.0, le=1.0, allow_inf_nan=False)
    pit_lane_loss_s: float = Field(gt=5.0, lt=60.0, allow_inf_nan=False)
    out_lap_penalty_s: float = Field(ge=-2.0, le=15.0, allow_inf_nan=False)
    pit_stop_std_s: float = Field(ge=0.0, le=10.0, allow_inf_nan=False)
    out_lap_penalty_std_s: float = Field(ge=0.0, le=10.0, allow_inf_nan=False)
    fuel_burn_s_per_lap: float = Field(ge=0.0, le=0.3, allow_inf_nan=False)
    obs_std_s: float = Field(gt=0.0, le=5.0, allow_inf_nan=False)
    sc_base_per_lap: float = Field(default=0.025, ge=0.0, le=0.5, allow_inf_nan=False)
    field_hard_pit_share: float = Field(
        default=DEFAULT_FIELD_HARD_PIT_SHARE, ge=0.0, le=1.0, allow_inf_nan=False
    )
    field_medium_pit_share: float = Field(
        default=DEFAULT_FIELD_MEDIUM_PIT_SHARE, ge=0.0, le=1.0, allow_inf_nan=False
    )
    compound_offset_vs_medium: dict[str, float]
    pooled_compound_slope_mean: dict[str, float]
    pooled_compound_slope_std: dict[str, float]
    cars: list[SimCarInitialState] = Field(min_length=2)


class TargetPitAction(BaseModel):
    """Forced counterfactual pit action for one target car (or multiple explicit overrides)."""

    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    driver_number: int = Field(ge=1, le=99)
    pit_lap: int | None = Field(default=None, ge=1)
    next_compound: DryCompound | None = None
    label: Literal["ACTUAL_PIT_LAP_SIMULATED", "SIMULATED_COUNTERFACTUAL"] = (
        "SIMULATED_COUNTERFACTUAL"
    )


class SimRolloutSummary(BaseModel):
    """Aggregated distribution metrics across N coupled 20-car Monte Carlo rollouts."""

    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    driver_number: int = Field(ge=1, le=99)
    driver_code: str = Field(min_length=1, max_length=8)
    action_label: Literal["ACTUAL_PIT_LAP_SIMULATED", "SIMULATED_COUNTERFACTUAL"]
    candidate_pit_lap: int | None = Field(default=None, ge=1)
    next_compound: DryCompound | None = None
    n_rollouts: int = Field(ge=1)
    horizon_end_lap: int = Field(ge=1)
    runtime_ms: float = Field(ge=0.0, allow_inf_nan=False)
    expected_finish_pos: float = Field(ge=1.0, le=25.0, allow_inf_nan=False)
    p10_finish_pos: float = Field(ge=1.0, le=25.0, allow_inf_nan=False)
    p50_finish_pos: float = Field(ge=1.0, le=25.0, allow_inf_nan=False)
    p90_finish_pos: float = Field(ge=1.0, le=25.0, allow_inf_nan=False)
    expected_points: float = Field(ge=0.0, le=25.0, allow_inf_nan=False)
    prob_win: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    prob_podium: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    prob_points: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    finish_pos_probs: dict[int, float]
    expected_gap_to_winner_s: float = Field(ge=0.0, allow_inf_nan=False)
    expected_traffic_delay_s: float = Field(ge=0.0, allow_inf_nan=False)
    prob_sc_pit_discount: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    rival_cover_rate: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)

    @field_validator("finish_pos_probs")
    @classmethod
    def _validate_pos_probs(cls, value: dict[int, float]) -> dict[int, float]:
        if not value:
            raise ValueError("finish_pos_probs must not be empty")
        total = 0.0
        for pos, prob in value.items():
            if pos < 1 or pos > 25 or not math.isfinite(prob) or not (0.0 <= prob <= 1.0):
                raise ValueError(f"Invalid finish_pos_probs entry {pos}: {prob}")
            total += prob
        if abs(total - 1.0) > 1e-4:
            raise ValueError(f"finish_pos_probs must sum to 1.0 within 1e-4, got {total:.6f}")
        return value


class SensitivityEntry(BaseModel):
    """Effect of perturbing one unobserved strategy assumption on optimal pit lap and points."""

    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    perturbation: str = Field(min_length=1)
    best_pit_lap: int | None
    best_expected_points: float = Field(ge=0.0, le=25.0, allow_inf_nan=False)
    delta_best_points_vs_baseline: float = Field(allow_inf_nan=False)
    optimal_lap_shift: int


class PitWindowRegretCurve(BaseModel):
    """Full pit-window counterfactual sweep with CRN regret and sensitivity decomposition."""

    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    session_key: int = Field(ge=1)
    year: int = Field(ge=2018, le=2035)
    circuit: str = Field(min_length=1)
    driver_number: int = Field(ge=1, le=99)
    driver_code: str = Field(min_length=1, max_length=8)
    decision_lap: int = Field(ge=1)
    actual_pit_lap: int | None = Field(default=None, ge=1)
    horizon_end_lap: int = Field(ge=1)
    n_rollouts: int = Field(ge=1)
    best_pit_lap: int | None
    best_expected_points: float = Field(ge=0.0, le=25.0, allow_inf_nan=False)
    options: list[SimRolloutSummary] = Field(min_length=1)
    regret_points_by_option: list[float]
    prob_better_pos_than_actual_by_option: list[float]
    sensitivity: list[SensitivityEntry] = Field(default_factory=list)


@dataclass(frozen=True)
class SimModelBundle:
    """Optional fitted ML bundles wired into coupled 20-car rollouts."""

    pit_policy: PitPolicyBundle | None = None
    overtake: OvertakeModelBundle | None = None
    sc_hazard: SCHazardModelBundle | None = None


@dataclass(frozen=True)
class SimPerturbation:
    """Knobs for sensitivity decomposition over unobserved assumptions."""

    compound_offset_shift_s: float = 0.0
    sc_hazard_multiplier: float = 1.0
    rival_pit_multiplier: float = 1.0
    stop_std_multiplier: float = 1.0


@dataclass(frozen=True)
class _CRNWorkspace:
    """Pre-sampled common random numbers shared across candidate counterfactual pit actions."""

    alpha_draws: np.ndarray  # (N, C)
    beta_init_draws: np.ndarray  # (N, C)
    beta_new_draws: np.ndarray  # (N, C, 3) for SOFT/MEDIUM/HARD
    lap_noise: np.ndarray  # (N, L, C)
    pit_noise: np.ndarray  # (N, L, C)
    out_lap_noise: np.ndarray  # (N, L, C)
    u_pit: np.ndarray  # (N, L, C)
    u_comp: np.ndarray  # (N, L, C)
    u_pass: np.ndarray  # (N, L, C)
    u_sc: np.ndarray  # (N, L)
    u_sc_kind: np.ndarray  # (N, L)
    u_sc_dur: np.ndarray  # (N, L)


def _predict_batched_pit_proba(bundle: PitPolicyBundle, x_mat: np.ndarray) -> np.ndarray:
    """Dispatch calibrated PM2 inference with 1 thread for small batches and MT for large."""
    if len(x_mat) == 0:
        return np.empty(0, dtype=float)
    if len(x_mat) <= _THREAD_SWITCH_ROWS:
        return bundle.predict_pit_proba_full(x_mat)
    # Large batches (> 4000 rows) amortize OpenMP spin-up and run ~2.3x faster multi-threaded.
    raw = np.asarray(bundle.pit_model.predict_proba(x_mat)[:, 1], dtype=float)
    p_clip = np.clip(raw, 1e-6, 1.0 - 1e-6)
    logits = np.log(p_clip / (1.0 - p_clip))
    z = np.clip(bundle.pit_logit_scale * logits + bundle.pit_logit_bias, -30.0, 30.0)
    return np.asarray(np.clip(1.0 / (1.0 + np.exp(-z)), 0.0, 1.0), dtype=float)


def _predict_batched_overtake(
    bundle: OvertakeModelBundle,
    x_mat: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """Dispatch OM1 pass probability and DM1 blocked-delay predictions with optimal threading."""
    if len(x_mat) == 0:
        return np.empty(0, dtype=float), np.empty(0, dtype=float)
    if len(x_mat) <= _THREAD_SWITCH_ROWS:
        with threadpool_limits(limits=1, user_api="openmp"):
            p_pass = np.asarray(
                np.clip(bundle.pass_model.predict_proba(x_mat)[:, 1], 0.0, 1.0), dtype=float
            )
            delay = np.asarray(bundle.delay_model.predict(x_mat), dtype=float)
        return p_pass, delay
    p_pass = np.asarray(
        np.clip(bundle.pass_model.predict_proba(x_mat)[:, 1], 0.0, 1.0), dtype=float
    )
    delay = np.asarray(bundle.delay_model.predict(x_mat), dtype=float)
    return p_pass, delay


def _compound_code(compound: str) -> int:
    return _COMPOUND_TO_CODE.get(compound.upper(), 1)


def build_sim_grid_at_lap(
    race: RaceData,
    priors: PriorParams,
    decision_lap: int,
    *,
    target_driver: int | None = None,
    data_dir: Path | None = None,
    circuit_overtake_rate: float = 0.08,
    circuit_sc_rate: float = 0.03,
    use_practice_priors: bool = True,
) -> SimInitialGrid:
    """Rewind a race strictly causally to decision_lap and emit a validated SimInitialGrid.

    All features, posteriors, penalties, and car positions are derived exclusively from
    events with event_ts <= cutoff_ts (zero look-ahead leakage).
    """
    lap_map = {(lp.driver_number, lp.lap_number): lp for lp in race.laps}
    if target_driver is not None:
        anchor = lap_map.get((target_driver, decision_lap))
        if anchor is None:
            raise ValueError(
                f"Driver {target_driver} has no lap {decision_lap} "
                f"in {race.spec.year} {race.circuit}"
            )
        cutoff_ts = anchor.finish_ts
    else:
        lap_recs = [lp for lp in race.laps if lp.lap_number == decision_lap]
        if not lap_recs:
            raise ValueError(
                f"No car completed lap {decision_lap} in {race.spec.year} {race.circuit}"
            )
        cutoff_ts = min(lp.finish_ts for lp in lap_recs)

    stream = build_event_stream(race, data_dir)
    m1 = HierarchicalOnlineForecaster(priors, pooling_mode="team_adaptive")
    m1.reset(race.circuit)
    penalties = CausalPenaltyTracker()

    latest_lap: dict[int, LapRecord] = {}
    last_durs: dict[int, dict[int, float]] = {}
    dry_comps_used: dict[int, set[str]] = {}
    start_comp: dict[int, str] = {}
    stops_completed: dict[int, int] = {}
    last_pit_lap: dict[int, int] = {}
    stuck_laps: dict[int, int] = {}
    st_speeds: dict[int, list[float]] = {}
    counted_pit_stints: set[tuple[int, int]] = set()
    field_dry_pits_total = 0
    field_dry_pits_hard = 0
    field_dry_pits_medium = 0
    track_temp = 30.0
    rainfall = 0
    is_neutralized_now = False
    last_neut_end_lap = 0

    for ev in stream:
        if ev.event_ts > cutoff_ts:
            break
        penalties.observe(ev)
        if isinstance(ev, WeatherEvent):
            track_temp = float(ev.track_temp)
            rainfall = int(ev.rainfall)
        elif isinstance(ev, RaceControlEvent):
            msg_u = ev.message.upper()
            if (
                "SAFETY CAR DEPLOYED" in msg_u
                or "VIRTUAL SAFETY CAR DEPLOYED" in msg_u
                or "RED FLAG" in msg_u
            ):
                is_neutralized_now = True
            elif (
                "TRACK CLEAR" in msg_u
                or "GREEN LIGHT" in msg_u
                or "VIRTUAL SAFETY CAR ENDING" in msg_u
                or "SAFETY CAR IN THIS LAP" in msg_u
            ):
                if is_neutralized_now and ev.lap_number is not None:
                    last_neut_end_lap = max(last_neut_end_lap, ev.lap_number)
                is_neutralized_now = False
        elif isinstance(ev, LapEvent):
            lp = ev.lap
            m1.observe(lp)
            dn = lp.driver_number
            latest_lap[dn] = lp
            last_durs.setdefault(dn, {})[lp.lap_number] = lp.lap_duration
            track_temp = float(lp.track_temp)
            rainfall = int(lp.rainfall)
            if dn not in start_comp and lp.stint_number == 1:
                start_comp[dn] = lp.compound
            if lp.compound in DRY_COMPOUNDS:
                dry_comps_used.setdefault(dn, set()).add(lp.compound)
            stops_completed[dn] = max(stops_completed.get(dn, 0), max(0, lp.stint_number - 1))
            if lp.is_pit_in:
                last_pit_lap[dn] = lp.lap_number
            if lp.stint_number > 1 and (dn, lp.stint_number) not in counted_pit_stints:
                counted_pit_stints.add((dn, lp.stint_number))
                if lp.compound in DRY_COMPOUNDS:
                    field_dry_pits_total += 1
                    if lp.compound == "HARD":
                        field_dry_pits_hard += 1
                    elif lp.compound == "MEDIUM":
                        field_dry_pits_medium += 1
            if lp.gap_ahead_finish < 1.5 and not lp.is_pit_in and not lp.is_pit_out:
                stuck_laps[dn] = min(stuck_laps.get(dn, 0) + 1, 15)
            else:
                stuck_laps[dn] = 0
            if lp.st_speed is not None and 180.0 <= lp.st_speed <= 380.0:
                st_speeds.setdefault(dn, []).append(float(lp.st_speed))

    prac = (
        load_practice_priors(race.spec, data_dir, priors)
        if (use_practice_priors and data_dir is not None)
        else None
    )
    comp_offsets: dict[str, float] = {
        comp: float(
            (
                prac.compound_offset_vs_medium
                if prac is not None
                else priors.compound_pace_offset_vs_medium
            ).get(comp, 0.0)
        )
        for comp in DRY_COMPOUND_CLASSES
    }
    pooled_slope_mean: dict[str, float] = {}
    pooled_slope_std: dict[str, float] = {}
    for comp in DRY_COMPOUND_CLASSES:
        sm, sv = m1._pooled_compound_prior(comp, exclude_key=(-1, -1))
        pooled_slope_mean[comp] = float(np.clip(sm, -0.05, 0.35))
        pooled_slope_std[comp] = float(np.sqrt(max(sv, 1e-6)))

    max_seen_lap = max((lp.lap_number for lp in latest_lap.values()), default=decision_lap)
    active_cars: list[SimCarInitialState] = []
    # Retain active runners within 2 laps of decision_lap (excludes earlier retirements causally).
    min_active_lap = max(1, min(decision_lap, max_seen_lap) - 2)
    fallback_lap_s = float(np.clip(race.median_clean_lap, 60.0, 140.0))

    for dn, lp in sorted(latest_lap.items()):
        if lp.lap_number < min_active_lap:
            continue
        post = m1.posterior(dn)
        if post is not None:
            mean_v, cov_m = post
            alpha_m = float(np.clip(mean_v[0], 45.0, 180.0))
            beta_m = float(np.clip(mean_v[1], -0.15, 0.45))
            alpha_s = float(np.sqrt(max(float(cov_m[0, 0]), 1e-6)))
            beta_s = float(np.sqrt(max(float(cov_m[1, 1]), 1e-6)))
            ab_cov = float(cov_m[0, 1])
        else:
            alpha_m = float(
                np.clip(lp.lap_duration + priors.fuel_burn_s_per_lap * lp.lap_number, 45.0, 180.0)
            )
            beta_m = float(priors.global_compound_slope_mean.get(lp.compound, 0.06))
            alpha_s = 0.8
            beta_s = 0.04
            ab_cov = 0.0

        # Synchronize cars still on lap < decision_lap causally onto decision_lap crossing time.
        laps_behind = decision_lap - lp.lap_number
        if laps_behind <= 0:
            cum_t = float(lp.finish_ts - cutoff_ts)
            eff_age = int(lp.tyre_age)
        else:
            est_lap_dur = float(
                np.clip(
                    alpha_m
                    + beta_m * float(lp.tyre_age + 1)
                    - priors.fuel_burn_s_per_lap * float(decision_lap),
                    60.0,
                    150.0,
                )
            )
            cum_t = float(lp.finish_ts + laps_behind * est_lap_dur - cutoff_ts)
            # Car has not yet crossed decision_lap by cutoff_ts, so keep it strictly behind 0.0.
            if cum_t < 0.05:
                cum_t = 0.05 + 0.02 * float(laps_behind)
            eff_age = int(lp.tyre_age + laps_behind)

        d_map = last_durs.get(dn, {})
        p3 = d_map.get(lp.lap_number - 3)
        pace_drop_3 = (
            float(np.clip(lp.lap_duration - p3, -4.0, 6.0))
            if p3 is not None and lp.stint_lap >= 4
            else 0.0
        )
        used = dry_comps_used.get(dn, set())
        spd_hist = st_speeds.get(dn)
        st_kph = (
            float(np.mean(spd_hist[-5:]))
            if spd_hist is not None and len(spd_hist) > 0
            else _DEFAULT_ST_SPEED_KPH
        )

        active_cars.append(
            SimCarInitialState(
                driver_number=dn,
                driver_code=lp.driver_code,
                team_name=lp.team_name,
                lap_number=decision_lap,
                cum_time_s=cum_t,
                compound=lp.compound,
                tyre_age=eff_age,
                stint_number=lp.stint_number,
                stops_completed=stops_completed.get(dn, 0),
                used_soft="SOFT" in used,
                used_medium="MEDIUM" in used,
                used_hard="HARD" in used,
                start_compound=start_comp.get(dn, lp.compound),
                alpha_mean=alpha_m if math.isfinite(alpha_m) else fallback_lap_s,
                alpha_std=alpha_s,
                beta_mean=beta_m,
                beta_std=beta_s,
                alpha_beta_cov=ab_cov,
                unserved_penalty_s=penalties.unserved_seconds(dn),
                has_unserved_drive_through=penalties.has_unserved_drive_through(dn),
                st_speed_kph=st_kph,
                pace_drop_last_3=pace_drop_3,
                stuck_in_traffic_laps=stuck_laps.get(dn, 0),
                last_pit_lap=last_pit_lap.get(dn, -99),
            )
        )

    active_cars.sort(key=lambda c: (c.cum_time_s, c.driver_number))
    pit_lane_loss = float(
        priors.pit_lane_median_by_circuit.get(race.circuit, priors.pit_lane_global_median)
    )
    field_hard_share = (
        float(field_dry_pits_hard / field_dry_pits_total)
        if field_dry_pits_total > 0
        else DEFAULT_FIELD_HARD_PIT_SHARE
    )
    field_medium_share = (
        float(field_dry_pits_medium / field_dry_pits_total)
        if field_dry_pits_total > 0
        else DEFAULT_FIELD_MEDIUM_PIT_SHARE
    )
    return SimInitialGrid(
        session_key=race.spec.session_key,
        year=race.spec.year,
        circuit=race.circuit,
        decision_lap=decision_lap,
        total_laps=race.total_laps,
        track_temp=float(np.clip(track_temp, -20.0, 90.0)),
        rainfall=1 if rainfall > 0 else 0,
        is_neutralized_now=is_neutralized_now,
        laps_since_neutralized=max(0, decision_lap - last_neut_end_lap),
        circuit_overtake_rate=float(np.clip(circuit_overtake_rate, 0.0, 1.0)),
        circuit_sc_rate=float(np.clip(circuit_sc_rate, 0.0, 1.0)),
        pit_lane_loss_s=float(np.clip(pit_lane_loss, 10.0, 45.0)),
        out_lap_penalty_s=float(np.clip(priors.out_lap_penalty_s, -1.0, 12.0)),
        pit_stop_std_s=float(np.clip(priors.pit_stop_std, 0.1, 5.0)),
        out_lap_penalty_std_s=float(np.clip(priors.out_lap_penalty_std, 0.1, 5.0)),
        fuel_burn_s_per_lap=float(np.clip(priors.fuel_burn_s_per_lap, 0.0, 0.25)),
        obs_std_s=float(np.sqrt(max(priors.obs_var, 0.01))),
        sc_base_per_lap=float(
            np.clip(priors.sc_hazard_per_lap + priors.vsc_hazard_per_lap, 0.0, 0.3)
        ),
        field_hard_pit_share=field_hard_share,
        field_medium_pit_share=field_medium_share,
        compound_offset_vs_medium=comp_offsets,
        pooled_compound_slope_mean=pooled_slope_mean,
        pooled_compound_slope_std=pooled_slope_std,
        cars=active_cars,
    )


def _sample_crn_workspace(
    grid: SimInitialGrid,
    n_rollouts: int,
    n_laps: int,
    seed: int,
    perturbation: SimPerturbation,
) -> _CRNWorkspace:
    rng = np.random.default_rng(seed)
    n_cars = len(grid.cars)

    alpha_draws = np.empty((n_rollouts, n_cars), dtype=float)
    beta_init_draws = np.empty((n_rollouts, n_cars), dtype=float)
    for c_idx, car in enumerate(grid.cars):
        var_a = max(car.alpha_std**2, 1e-6)
        var_b = max(car.beta_std**2, 1e-6)
        max_cov = 0.95 * math.sqrt(var_a * var_b)
        cov_ab = float(np.clip(car.alpha_beta_cov, -max_cov, max_cov))
        cov_mat = np.array([[var_a, cov_ab], [cov_ab, var_b]], dtype=float)
        draws = rng.multivariate_normal(
            np.array([car.alpha_mean, car.beta_mean], dtype=float),
            cov_mat,
            size=n_rollouts,
        )
        alpha_draws[:, c_idx] = draws[:, 0]
        beta_init_draws[:, c_idx] = np.clip(draws[:, 1], -0.05, 0.35)

    beta_new_draws = np.empty((n_rollouts, n_cars, 3), dtype=float)
    between_car_sd = 0.025
    for comp_idx, comp in enumerate(DRY_COMPOUND_CLASSES):
        sm = grid.pooled_compound_slope_mean.get(comp, 0.06)
        total_var = grid.pooled_compound_slope_std.get(comp, 0.03) ** 2
        car_var = min(between_car_sd**2, 0.35 * total_var)
        shared_sd = math.sqrt(max(total_var - car_var, 1e-6))
        car_sd = math.sqrt(max(car_var, 1e-6))
        # Decompose unseen compound slope uncertainty into shared track factor + car residual
        # matching the hierarchical M1-v2 generative model.
        shared_draw = rng.normal(sm, shared_sd, size=(n_rollouts, 1))
        car_resid = rng.normal(0.0, car_sd, size=(n_rollouts, n_cars))
        beta_new_draws[:, :, comp_idx] = np.clip(shared_draw + car_resid, -0.05, 0.35)

    pit_sd = grid.pit_stop_std_s * perturbation.stop_std_multiplier
    out_sd = grid.out_lap_penalty_std_s * perturbation.stop_std_multiplier
    return _CRNWorkspace(
        alpha_draws=alpha_draws,
        beta_init_draws=beta_init_draws,
        beta_new_draws=beta_new_draws,
        lap_noise=rng.normal(0.0, grid.obs_std_s, size=(n_rollouts, n_laps, n_cars)),
        pit_noise=rng.normal(0.0, pit_sd, size=(n_rollouts, n_laps, n_cars)),
        out_lap_noise=rng.normal(0.0, out_sd, size=(n_rollouts, n_laps, n_cars)),
        u_pit=rng.random((n_rollouts, n_laps, n_cars), dtype=np.float32),
        u_comp=rng.random((n_rollouts, n_laps, n_cars), dtype=np.float32),
        u_pass=rng.random((n_rollouts, n_laps, n_cars), dtype=np.float32),
        u_sc=rng.random((n_rollouts, n_laps), dtype=np.float32),
        u_sc_kind=rng.random((n_rollouts, n_laps), dtype=np.float32),
        u_sc_dur=rng.random((n_rollouts, n_laps), dtype=np.float32),
    )


def _sc_per_lap_hazard(
    grid: SimInitialGrid,
    models: SimModelBundle,
    lap_num: int,
    perturbation: SimPerturbation,
) -> float:
    """Compute per-lap SC/VSC deployment hazard using regularized SCB1 when available."""
    if perturbation.sc_hazard_multiplier <= 0.0:
        return 0.0
    if models.sc_hazard is not None:
        is_open = 1.0 if lap_num <= 3 else 0.0
        x_base = np.array([[grid.circuit_sc_rate, is_open, float(grid.rainfall)]], dtype=float)
        prob_h = float(
            np.clip(models.sc_hazard.baseline_logistic.predict_proba(x_base)[0, 1], 0.0, 1.0)
        )
        base = prob_to_per_lap_hazard(prob_h, models.sc_hazard.horizon)
    else:
        base = grid.sc_base_per_lap
    return float(np.clip(base * perturbation.sc_hazard_multiplier, 0.0, 0.4))


def _fallback_rival_pit_prob(
    tyre_age: np.ndarray,
    comp_code: np.ndarray,
    used_two: np.ndarray,
    laps_rem: float,
    is_neut: np.ndarray,
) -> np.ndarray:
    """Simple parametric pit-trigger hazard used only when PitPolicyBundle is omitted."""
    age_center = np.where(comp_code == 0, 16.0, np.where(comp_code == 1, 23.0, 32.0))
    z = -4.2 + 0.16 * (tyre_age - age_center) + 1.1 * (1.0 - used_two) * (laps_rem <= 20.0)
    z = z + 0.8 * is_neut * (tyre_age >= 8.0)
    return np.asarray(1.0 / (1.0 + np.exp(-np.clip(z, -20.0, 20.0))), dtype=float)


def _fallback_overtake(
    gap_start: np.ndarray,
    pace_delta: np.ndarray,
    tyre_age_delta: np.ndarray,
    circuit_rate: float,
    in_drs_train: np.ndarray,
) -> tuple[np.ndarray, np.ndarray]:
    """Simple physics-anchored overtake & traffic delay used when OvertakeModelBundle is omitted."""
    base_logit = math.log(max(circuit_rate, 1e-3) / max(1.0 - circuit_rate, 1e-3))
    z = (
        base_logit
        - 1.3 * (gap_start - 0.8)
        + 1.6 * pace_delta
        - 0.04 * tyre_age_delta
        - 0.65 * in_drs_train
    )
    p_pass = np.asarray(1.0 / (1.0 + np.exp(-np.clip(z, -20.0, 20.0))), dtype=float)
    delay = np.asarray(np.clip(0.25 + 0.45 * np.maximum(pace_delta, 0.0), 0.05, 1.8), dtype=float)
    return p_pass, delay


def _run_coupled_rollouts_raw(
    grid: SimInitialGrid,
    forced_actions: dict[int, tuple[int | None, DryCompound | None]],
    target_driver: int,
    models: SimModelBundle,
    crn: _CRNWorkspace,
    horizon_end_lap: int,
    perturbation: SimPerturbation,
    allow_subsequent_stops: bool = True,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Run vectorized (N, C) coupled rollouts; return ranks, final_time, traffic, sc, cover."""
    n_rollouts, n_cars = crn.alpha_draws.shape
    n_laps = horizon_end_lap - grid.decision_lap

    dn_to_idx = {car.driver_number: idx for idx, car in enumerate(grid.cars)}
    if target_driver not in dn_to_idx:
        raise ValueError(f"Target driver {target_driver} is not in SimInitialGrid")
    target_idx = dn_to_idx[target_driver]

    # Map forced actions onto car column indices.
    forced_pit_lap = np.full(n_cars, -1, dtype=int)
    forced_next_comp = np.full(n_cars, -1, dtype=int)
    is_forced_car = np.zeros(n_cars, dtype=bool)
    for dn, (plap, ncomp) in forced_actions.items():
        if dn not in dn_to_idx:
            continue
        c_i = dn_to_idx[dn]
        is_forced_car[c_i] = True
        if plap is not None:
            forced_pit_lap[c_i] = plap
            forced_next_comp[c_i] = _compound_code(ncomp) if ncomp is not None else 2

    # Per-car static metadata arrays (C,).
    team_ids_map: dict[str, int] = {}
    team_id = np.empty(n_cars, dtype=int)
    st_speed = np.empty(n_cars, dtype=float)
    start_comp_code = np.empty(n_cars, dtype=int)
    pace_drop_init = np.empty(n_cars, dtype=float)
    comp_off_arr = np.array(
        [
            grid.compound_offset_vs_medium.get("SOFT", -0.35),
            grid.compound_offset_vs_medium.get("MEDIUM", 0.0),
            grid.compound_offset_vs_medium.get("HARD", 0.35),
            0.0,
            0.0,
        ],
        dtype=float,
    )
    comp_off_shifted = comp_off_arr.copy()
    comp_off_shifted[:3] += perturbation.compound_offset_shift_s

    for c_i, car in enumerate(grid.cars):
        if car.team_name not in team_ids_map:
            team_ids_map[car.team_name] = len(team_ids_map)
        team_id[c_i] = team_ids_map[car.team_name]
        st_speed[c_i] = car.st_speed_kph
        start_comp_code[c_i] = _compound_code(car.start_compound)
        pace_drop_init[c_i] = car.pace_drop_last_3

    # Dynamic rollout state tensors of shape (N, C).
    cum_time = np.broadcast_to(
        np.array([c.cum_time_s for c in grid.cars], dtype=float), (n_rollouts, n_cars)
    ).copy()
    comp_code = np.broadcast_to(
        np.array([_compound_code(c.compound) for c in grid.cars], dtype=int), (n_rollouts, n_cars)
    ).copy()
    tyre_age = np.broadcast_to(
        np.array([c.tyre_age for c in grid.cars], dtype=float), (n_rollouts, n_cars)
    ).copy()
    stint_num = np.broadcast_to(
        np.array([c.stint_number for c in grid.cars], dtype=float), (n_rollouts, n_cars)
    ).copy()
    stint_lap = np.maximum(tyre_age + 1.0, 1.0)
    used_soft = np.broadcast_to(
        np.array([c.used_soft for c in grid.cars], dtype=bool), (n_rollouts, n_cars)
    ).copy()
    used_med = np.broadcast_to(
        np.array([c.used_medium for c in grid.cars], dtype=bool), (n_rollouts, n_cars)
    ).copy()
    used_hard = np.broadcast_to(
        np.array([c.used_hard for c in grid.cars], dtype=bool), (n_rollouts, n_cars)
    ).copy()
    last_pit = np.broadcast_to(
        np.array([c.last_pit_lap for c in grid.cars], dtype=int), (n_rollouts, n_cars)
    ).copy()
    unserved_pen = np.broadcast_to(
        np.array([c.unserved_penalty_s for c in grid.cars], dtype=float), (n_rollouts, n_cars)
    ).copy()
    unserved_dt = np.broadcast_to(
        np.array([c.has_unserved_drive_through for c in grid.cars], dtype=bool),
        (n_rollouts, n_cars),
    ).copy()
    stuck_cnt = np.broadcast_to(
        np.array([c.stuck_in_traffic_laps for c in grid.cars], dtype=float), (n_rollouts, n_cars)
    ).copy()
    has_pitted_ever = stint_num > 1.5

    # Active car pace parameters: alpha_curr adjusts by compound shift when tyres change.
    alpha_base = crn.alpha_draws.copy()
    init_comp_off = comp_off_arr[comp_code]
    alpha_curr = alpha_base.copy()
    beta_curr = crn.beta_init_draws.copy()
    just_pitted_prev = np.zeros((n_rollouts, n_cars), dtype=bool)
    prev_gap_ahead = np.full((n_rollouts, n_cars), 15.0, dtype=float)

    # Neutralized state per rollout: 0 = green, 1 = VSC, 2 = SC.
    neut_rem = np.full(n_rollouts, 2 if grid.is_neutralized_now else 0, dtype=int)
    neut_kind = np.full(n_rollouts, 2 if grid.is_neutralized_now else 0, dtype=int)

    # Diagnostics for target car.
    target_traffic_delay = np.zeros(n_rollouts, dtype=float)
    target_sc_pit_discount = np.zeros(n_rollouts, dtype=bool)
    rival_covered_target = np.zeros(n_rollouts, dtype=bool)
    target_forced_lap = int(forced_pit_lap[target_idx])

    row_arange = np.arange(n_rollouts)[:, None]
    dry_mask_base = np.ones((n_rollouts, n_cars), dtype=bool)

    for step in range(n_laps):
        ln = grid.decision_lap + 1 + step
        lap_frac = float(np.clip(ln / float(max(grid.total_laps, 1)), 0.0, 1.0))
        laps_rem = float(max(grid.total_laps - ln, 0))

        # 1. Track neutralization update (SC/VSC).
        green_now = neut_rem == 0
        if np.any(green_now):
            p_sc = _sc_per_lap_hazard(grid, models, ln, perturbation)
            new_neut = green_now & (crn.u_sc[:, step] < p_sc)
            if np.any(new_neut):
                dur = np.where(
                    crn.u_sc_dur[:, step] < 0.5, 2, np.where(crn.u_sc_dur[:, step] < 0.85, 3, 4)
                )
                neut_rem = np.where(new_neut, dur, neut_rem)
                neut_kind = np.where(
                    new_neut, np.where(crn.u_sc_kind[:, step] < 0.55, 2, 1), neut_kind
                )
        is_neut_lap = neut_rem > 0
        is_sc_lap = (neut_rem > 0) & (neut_kind == 2)

        # 2. Lap-start track ordering and gaps (N, C).
        order = np.argsort(cum_time, axis=1)
        sorted_t = np.take_along_axis(cum_time, order, axis=1)
        inv_order = np.empty_like(order)
        inv_order[row_arange, order] = np.arange(n_cars)[None, :]

        gap_ahead_sorted = np.full((n_rollouts, n_cars), 30.0, dtype=float)
        gap_ahead_sorted[:, 1:] = np.clip(sorted_t[:, 1:] - sorted_t[:, :-1], 0.0, 30.0)
        gap_behind_sorted = np.full((n_rollouts, n_cars), 15.0, dtype=float)
        gap_behind_sorted[:, :-1] = np.clip(sorted_t[:, 1:] - sorted_t[:, :-1], 0.0, 15.0)

        gap_ahead = np.take_along_axis(gap_ahead_sorted, inv_order, axis=1)
        gap_behind = np.take_along_axis(gap_behind_sorted, inv_order, axis=1)
        race_pos = inv_order.astype(float) + 1.0

        # 3. Determine pit stops on lap ln (forced actions + calibrated ML-2 rivals).
        pits_this_lap = np.zeros((n_rollouts, n_cars), dtype=bool)
        for c_i in range(n_cars):
            if forced_pit_lap[c_i] == ln:
                pits_this_lap[:, c_i] = True

        # Serve mandatory drive-through within 2 laps of cutoff.
        serve_dt_now = unserved_dt & (step == 1) & (~pits_this_lap)

        used_two_dry = (used_soft.astype(int) + used_med.astype(int) + used_hard.astype(int)) >= 2
        if laps_rem >= 2.0:
            # Forced cars stay pinned through their forced pit lap; after that stop completes,
            # they can take natural subsequent stops on multi-stop races when enabled.
            if allow_subsequent_stops:
                forced_locked = is_forced_car & ((forced_pit_lap < 0) | (ln <= forced_pit_lap + 5))
            else:
                forced_locked = is_forced_car
            min_age_ok = np.where(is_neut_lap[:, None], tyre_age >= 5.0, tyre_age >= 9.0)
            not_late_compliant = ~((laps_rem <= 4.0) & used_two_dry & (~is_neut_lap[:, None]))
            rival_eligible = (
                (~forced_locked[None, :])
                & (~just_pitted_prev)
                & (stint_num <= 3.5)
                & min_age_ok
                & not_late_compliant
                & (~serve_dt_now)
            )
            if np.any(rival_eligible):
                if models.pit_policy is not None:
                    # Build 25-column ALL_FEATURES matrix for eligible (rollout, car) pairs.
                    r_idx, c_idx = np.nonzero(rival_eligible)
                    n_el = len(r_idx)
                    c_code_el = comp_code[r_idx, c_idx]
                    gap_a_el = gap_ahead[r_idx, c_idx]
                    gap_b_el = gap_behind[r_idx, c_idx]
                    gap_delta_el = gap_a_el - prev_gap_ahead[r_idx, c_idx]

                    # Causal neighbor pit triggers (rival ahead/behind pitted on ln-1 or ln-2).
                    pos_s = inv_order[r_idx, c_idx]
                    ahead_pos = np.maximum(pos_s - 1, 0)
                    behind_pos = np.minimum(pos_s + 1, n_cars - 1)
                    ahead_car = order[r_idx, ahead_pos]
                    behind_car = order[r_idx, behind_pos]
                    rival_ahead_pitted = (
                        (pos_s > 0) & ((ln - last_pit[r_idx, ahead_car]) <= 2)
                    ).astype(float)
                    rival_behind_pitted = (
                        (pos_s < n_cars - 1)
                        & (gap_b_el <= 4.5)
                        & ((ln - last_pit[r_idx, behind_car]) <= 2)
                    ).astype(float)

                    # Field fraction pitted (approximated by global pitted share).
                    field_pit_frac_r = np.mean(has_pitted_ever, axis=1)[r_idx]

                    x_pit = np.empty((n_el, 25), dtype=float)
                    x_pit[:, 0] = tyre_age[r_idx, c_idx]
                    x_pit[:, 1] = stint_lap[r_idx, c_idx]
                    x_pit[:, 2] = stint_num[r_idx, c_idx]
                    x_pit[:, 3] = lap_frac
                    x_pit[:, 4] = laps_rem
                    x_pit[:, 5] = (c_code_el == 0).astype(float)
                    x_pit[:, 6] = (c_code_el == 1).astype(float)
                    x_pit[:, 7] = (c_code_el == 2).astype(float)
                    x_pit[:, 8] = (c_code_el >= 3).astype(float)
                    x_pit[:, 9] = used_two_dry[r_idx, c_idx].astype(float)
                    x_pit[:, 10] = beta_curr[r_idx, c_idx]
                    x_pit[:, 11] = pace_drop_init[c_idx]
                    x_pit[:, 12] = is_neut_lap[r_idx].astype(float)
                    x_pit[:, 13] = float(grid.rainfall)
                    x_pit[:, 14] = grid.track_temp
                    x_pit[:, 15] = race_pos[r_idx, c_idx]
                    x_pit[:, 16] = gap_a_el
                    x_pit[:, 17] = gap_delta_el
                    x_pit[:, 18] = stuck_cnt[r_idx, c_idx]
                    x_pit[:, 19] = gap_b_el
                    x_pit[:, 20] = rival_ahead_pitted
                    x_pit[:, 21] = rival_behind_pitted
                    x_pit[:, 22] = 0.0  # teammate recent pit approximated conservatively
                    x_pit[:, 23] = field_pit_frac_r
                    x_pit[:, 24] = 0.0  # rejoin_traffic_cars

                    p_pit_el = np.clip(
                        _predict_batched_pit_proba(models.pit_policy, x_pit)
                        * perturbation.rival_pit_multiplier,
                        0.0,
                        1.0,
                    )
                    pit_draw = crn.u_pit[r_idx, step, c_idx] < p_pit_el
                    pits_this_lap[r_idx[pit_draw], c_idx[pit_draw]] = True
                else:
                    p_pit_all = np.clip(
                        _fallback_rival_pit_prob(
                            tyre_age,
                            comp_code,
                            used_two_dry.astype(float),
                            laps_rem,
                            is_neut_lap[:, None].astype(float),
                        )
                        * perturbation.rival_pit_multiplier,
                        0.0,
                        1.0,
                    )
                    pits_this_lap |= rival_eligible & (crn.u_pit[:, step, :] < p_pit_all)

        # Record rival cover events within 1..2 laps after target car pits.
        if target_forced_lap > 0 and (target_forced_lap + 1 <= ln <= target_forced_lap + 2):
            rival_mask = dry_mask_base.copy()
            rival_mask[:, target_idx] = False
            near_target = np.abs(cum_time - cum_time[:, target_idx : target_idx + 1]) <= 6.0
            rival_covered_target |= np.any(pits_this_lap & rival_mask & near_target, axis=1)

        # 4. Clean-air lap times (N, C).
        fuel_term = grid.fuel_burn_s_per_lap * float(ln)
        clean_lap = alpha_curr + beta_curr * tyre_age - fuel_term + crn.lap_noise[:, step, :]
        clean_lap = np.clip(clean_lap, 55.0, 180.0)

        # Add out-lap penalty for cars that exited pit lane at end of previous lap.
        lap_dur = clean_lap + np.where(
            just_pitted_prev,
            np.maximum(grid.out_lap_penalty_s + crn.out_lap_noise[:, step, :], 0.0),
            0.0,
        )

        # Add neutralized pace addition uniformly under SC/VSC.
        neut_add = np.where(is_sc_lap, _SC_PACE_ADD_S, np.where(is_neut_lap, _VSC_PACE_ADD_S, 0.0))
        lap_dur = lap_dur + neut_add[:, None]

        # Add pit-in time + stop execution + unserved time penalties for pitting cars.
        if np.any(pits_this_lap):
            pit_base = grid.pit_lane_loss_s + crn.pit_noise[:, step, :]
            pit_cost = np.where(is_neut_lap[:, None], pit_base * _SC_PIT_DISCOUNT, pit_base)
            pit_cost = np.maximum(pit_cost, 8.0) + unserved_pen
            lap_dur = np.where(pits_this_lap, lap_dur + pit_cost, lap_dur)
            target_sc_pit_discount |= pits_this_lap[:, target_idx] & is_neut_lap
            unserved_pen = np.where(pits_this_lap, 0.0, unserved_pen)

        if np.any(serve_dt_now):
            dt_cost = np.maximum(grid.pit_lane_loss_s - 2.5, 10.0)
            lap_dur = np.where(serve_dt_now, lap_dur + dt_cost, lap_dur)
            unserved_dt = np.where(serve_dt_now, False, unserved_dt)

        # 5. Coupled overtaking & traffic-rejoin blocking on green-flag laps (ML-3).
        cand_finish = cum_time + lap_dur
        if np.any(~is_neut_lap):
            green_rows = ~is_neut_lap
            # Sort candidate finishes in lap-start track order (N, C).
            s_start_t = sorted_t
            s_fin = np.take_along_axis(cand_finish, order, axis=1)
            s_clean = np.take_along_axis(clean_lap, order, axis=1)
            s_pit = np.take_along_axis(pits_this_lap | serve_dt_now, order, axis=1)
            s_age = np.take_along_axis(tyre_age, order, axis=1)
            s_comp = np.take_along_axis(comp_code, order, axis=1)
            s_speed = st_speed[order]

            gap_pairs = s_start_t[:, 1:] - s_start_t[:, :-1]  # (N, C-1)
            pace_delta_pairs = s_clean[:, :-1] - s_clean[:, 1:]  # >0 => attacker faster
            # Battle occurs in DRS range (<=1.0s), closing within 1.8s, or crossing defender.
            would_cross = s_fin[:, 1:] < (s_fin[:, :-1] + _MIN_BLOCKED_GAP_S)
            battle_mask = (
                green_rows[:, None]
                & (~s_pit[:, :-1])
                & (~s_pit[:, 1:])
                & (
                    (gap_pairs <= 1.0)
                    | would_cross
                    | ((gap_pairs <= 1.8) & (pace_delta_pairs > 0.1))
                )
            )
            if np.any(battle_mask):
                br, bp = np.nonzero(battle_mask)
                gap_b = np.clip(gap_pairs[br, bp], 0.05, 4.0)
                pace_b = np.clip(pace_delta_pairs[br, bp], -4.0, 4.0)
                age_d_b = s_age[br, bp + 1] - s_age[br, bp]
                comp_d_b = comp_off_arr[s_comp[br, bp]] - comp_off_arr[s_comp[br, bp + 1]]
                spd_d_b = s_speed[br, bp + 1] - s_speed[br, bp]

                def_gap_ahead = np.full(len(br), 10.0, dtype=float)
                has_ahead = bp > 0
                if np.any(has_ahead):
                    def_gap_ahead[has_ahead] = np.clip(
                        gap_pairs[br[has_ahead], bp[has_ahead] - 1], 0.0, 15.0
                    )
                def_drs_train = (def_gap_ahead <= 1.0).astype(float)

                if models.overtake is not None:
                    x_ov = np.empty((len(br), 11), dtype=float)
                    x_ov[:, 0] = gap_b
                    x_ov[:, 1] = pace_b
                    x_ov[:, 2] = age_d_b
                    x_ov[:, 3] = comp_d_b
                    x_ov[:, 4] = spd_d_b
                    x_ov[:, 5] = def_drs_train
                    x_ov[:, 6] = def_gap_ahead
                    x_ov[:, 7] = (gap_b <= 1.0).astype(float)
                    x_ov[:, 8] = grid.circuit_overtake_rate
                    x_ov[:, 9] = lap_frac
                    x_ov[:, 10] = float(grid.rainfall)
                    p_pass_b, delay_b = _predict_batched_overtake(models.overtake, x_ov)
                else:
                    p_pass_b, delay_b = _fallback_overtake(
                        gap_b, pace_b, age_d_b, grid.circuit_overtake_rate, def_drs_train
                    )

                pass_mat = np.ones((n_rollouts, n_cars - 1), dtype=bool)
                delay_mat = np.zeros((n_rollouts, n_cars - 1), dtype=float)
                att_cars = order[br, bp + 1]
                passed_b = crn.u_pass[br, step, att_cars] < p_pass_b
                pass_mat[br, bp] = passed_b
                delay_mat[br, bp] = np.clip(delay_b, 0.0, 2.2)

                # Propagate traffic blocking from front to back so DRS trains hold up trailing cars.
                for p in range(n_cars - 1):
                    blk = battle_mask[:, p] & (~pass_mat[:, p])
                    if not np.any(blk):
                        continue
                    before_fin = s_fin[blk, p + 1]
                    min_behind = s_fin[blk, p] + _MIN_BLOCKED_GAP_S
                    with_delay = np.maximum(before_fin + delay_mat[blk, p], min_behind)
                    added = np.maximum(with_delay - before_fin, 0.0)
                    s_fin[blk, p + 1] = with_delay

                    # Attribute traffic delay to target car when target is the blocked attacker.
                    att_is_target = order[blk, p + 1] == target_idx
                    if np.any(att_is_target):
                        blk_rows = np.nonzero(blk)[0]
                        target_traffic_delay[blk_rows[att_is_target]] += added[att_is_target]

            # Map updated sorted finishes back to car column order.
            cand_finish = np.take_along_axis(s_fin, inv_order, axis=1)

        # Compress gaps toward leader under full Safety Car.
        if np.any(is_sc_lap):
            sc_rows = np.nonzero(is_sc_lap)[0]
            sc_ord = np.argsort(cand_finish[sc_rows], axis=1)
            sc_fin = np.take_along_axis(cand_finish[sc_rows], sc_ord, axis=1)
            # Compress inter-car gaps > 0.8s by 45% per SC lap.
            gaps = np.diff(sc_fin, axis=1)
            compressed = np.where(gaps > 0.8, 0.8 + 0.55 * (gaps - 0.8), gaps)
            sc_fin[:, 1:] = sc_fin[:, 0:1] + np.cumsum(compressed, axis=1)
            inv_sc = np.empty_like(sc_ord)
            inv_sc[np.arange(len(sc_rows))[:, None], sc_ord] = np.arange(n_cars)[None, :]
            cand_finish[sc_rows] = np.take_along_axis(sc_fin, inv_sc, axis=1)

        cum_time = cand_finish
        prev_gap_ahead = gap_ahead
        stuck_cnt = np.where(
            (gap_ahead < 1.5) & (~pits_this_lap) & (~just_pitted_prev),
            np.minimum(stuck_cnt + 1.0, 15.0),
            0.0,
        )

        # 6. Apply tyre compound switches for all cars that pitted on lap ln.
        if np.any(pits_this_lap):
            pr, pc = np.nonzero(pits_this_lap)
            new_c = np.full(len(pr), 2, dtype=int)  # default HARD

            # Apply forced compound overrides only on the forced pit lap itself.
            is_f_pit = (forced_pit_lap[pc] == ln) & (forced_next_comp[pc] >= 0)
            new_c[is_f_pit] = forced_next_comp[pc[is_f_pit]]

            # Sample rival next compounds via calibrated CM1 (with FIA dry rule on late stops).
            riv_mask = ~is_f_pit
            if np.any(riv_mask):
                rr, rc = pr[riv_mask], pc[riv_mask]
                cc_r = comp_code[rr, rc]
                if models.pit_policy is not None:
                    x_cm = np.empty((len(rr), 14), dtype=float)
                    x_cm[:, 0] = (cc_r == 0).astype(float)
                    x_cm[:, 1] = (cc_r == 1).astype(float)
                    x_cm[:, 2] = (cc_r == 2).astype(float)
                    x_cm[:, 3] = laps_rem
                    x_cm[:, 4] = lap_frac
                    x_cm[:, 5] = stint_num[rr, rc]
                    x_cm[:, 6] = used_two_dry[rr, rc].astype(float)
                    x_cm[:, 7] = used_soft[rr, rc].astype(float)
                    x_cm[:, 8] = used_med[rr, rc].astype(float)
                    x_cm[:, 9] = used_hard[rr, rc].astype(float)
                    x_cm[:, 10] = beta_curr[rr, rc]
                    x_cm[:, 11] = grid.track_temp
                    x_cm[:, 12] = grid.field_hard_pit_share
                    x_cm[:, 13] = grid.field_medium_pit_share
                    probs_c = models.pit_policy.predict_compound_proba_ml(x_cm)
                else:
                    probs_c = np.broadcast_to(
                        np.array([0.20, 0.35, 0.45], dtype=float), (len(rr), 3)
                    ).copy()

                # Enforce FIA dry two-compound rule on late dry stops for rivals.
                if grid.rainfall == 0 and laps_rem <= TWO_COMPOUND_FINAL_STOP_LAPS:
                    need_rule = (~used_two_dry[rr, rc]) & (cc_r <= 2)
                    if np.any(need_rule):
                        nr_idx = np.nonzero(need_rule)[0]
                        probs_c[nr_idx, cc_r[nr_idx]] = 0.0
                        rsum = probs_c[nr_idx].sum(axis=1, keepdims=True)
                        ok = rsum[:, 0] > 0.0
                        probs_c[nr_idx[ok]] /= rsum[ok]

                u_c = crn.u_comp[rr, step, rc]
                chosen = np.where(
                    u_c < probs_c[:, 0], 0, np.where(u_c < probs_c[:, 0] + probs_c[:, 1], 1, 2)
                )
                new_c[riv_mask] = chosen

            comp_code[pr, pc] = new_c
            tyre_age[pr, pc] = 0.0
            stint_lap[pr, pc] = 1.0
            stint_num[pr, pc] += 1.0
            last_pit[pr, pc] = ln
            has_pitted_ever[pr, pc] = True
            used_soft[pr, pc] |= new_c == 0
            used_med[pr, pc] |= new_c == 1
            used_hard[pr, pc] |= new_c == 2

            # Shift alpha by new-vs-initial compound offset and switch slope to new compound draw.
            alpha_curr[pr, pc] = alpha_base[pr, pc] + (
                comp_off_shifted[new_c] - init_comp_off[pr, pc]
            )
            beta_curr[pr, pc] = crn.beta_new_draws[pr, pc, new_c]

        # Increment age for non-pitting cars.
        stay_mask = ~pits_this_lap
        tyre_age = np.where(stay_mask, tyre_age + 1.0, 0.0)
        stint_lap = np.where(stay_mask, stint_lap + 1.0, 1.0)
        just_pitted_prev = pits_this_lap
        neut_rem = np.maximum(neut_rem - 1, 0)
        neut_kind = np.where(neut_rem == 0, 0, neut_kind)

    # End-of-horizon settlement: apply any unserved penalties to final race time.
    final_time = (
        cum_time + unserved_pen + np.where(unserved_dt, _DRIVE_THROUGH_UNSERVED_PENALTY_S, 0.0)
    )
    final_order = np.argsort(final_time, axis=1)
    final_ranks = np.empty_like(final_order)
    final_ranks[row_arange, final_order] = np.arange(1, n_cars + 1)[None, :]
    return (
        final_ranks,
        final_time,
        target_traffic_delay,
        target_sc_pit_discount,
        rival_covered_target,
    )


def _positions_to_points(positions: np.ndarray) -> np.ndarray:
    pts = np.zeros(len(positions), dtype=float)
    for rank, score in enumerate(FIA_POINTS_TABLE, start=1):
        pts[positions == rank] = score
    return pts


def simulate_20car_rollouts(
    grid: SimInitialGrid,
    action: TargetPitAction,
    models: SimModelBundle | None = None,
    *,
    horizon_end_lap: int | None = None,
    n_rollouts: int = 1000,
    seed: int = 42,
    perturbation: SimPerturbation | None = None,
    extra_forced_actions: dict[int, tuple[int | None, DryCompound | None]] | None = None,
) -> SimRolloutSummary:
    """Run N coupled 20-car Monte Carlo rollouts for one counterfactual target pit action."""
    if n_rollouts < 1:
        raise ValueError("n_rollouts must be >= 1")
    end_lap = grid.total_laps if horizon_end_lap is None else min(horizon_end_lap, grid.total_laps)
    if end_lap <= grid.decision_lap:
        raise ValueError("horizon_end_lap must be > grid.decision_lap")

    t0 = time.perf_counter()
    pert = perturbation if perturbation is not None else SimPerturbation()
    bundle = models if models is not None else SimModelBundle()
    n_laps = end_lap - grid.decision_lap
    crn = _sample_crn_workspace(grid, n_rollouts, n_laps, seed, pert)

    forced: dict[int, tuple[int | None, DryCompound | None]] = (
        dict(extra_forced_actions) if extra_forced_actions is not None else {}
    )
    forced[action.driver_number] = (action.pit_lap, action.next_compound)

    ranks, final_time, traffic, sc_disc, cover = _run_coupled_rollouts_raw(
        grid=grid,
        forced_actions=forced,
        target_driver=action.driver_number,
        models=bundle,
        crn=crn,
        horizon_end_lap=end_lap,
        perturbation=pert,
    )
    runtime_ms = (time.perf_counter() - t0) * 1000.0
    target_idx = next(i for i, c in enumerate(grid.cars) if c.driver_number == action.driver_number)
    pos = ranks[:, target_idx]
    gap_w = np.maximum(final_time[:, target_idx] - np.min(final_time, axis=1), 0.0)

    car = next(c for c in grid.cars if c.driver_number == action.driver_number)
    points = _positions_to_points(pos)
    unique_pos, counts = np.unique(pos, return_counts=True)
    pos_probs = {int(p): float(cnt / n_rollouts) for p, cnt in zip(unique_pos, counts, strict=True)}

    return SimRolloutSummary(
        driver_number=car.driver_number,
        driver_code=car.driver_code,
        action_label=action.label,
        candidate_pit_lap=action.pit_lap,
        next_compound=action.next_compound,
        n_rollouts=n_rollouts,
        horizon_end_lap=end_lap,
        runtime_ms=round(runtime_ms, 2),
        expected_finish_pos=float(np.mean(pos)),
        p10_finish_pos=float(np.percentile(pos, 10)),
        p50_finish_pos=float(np.percentile(pos, 50)),
        p90_finish_pos=float(np.percentile(pos, 90)),
        expected_points=float(np.mean(points)),
        prob_win=float(np.mean(pos == 1)),
        prob_podium=float(np.mean(pos <= 3)),
        prob_points=float(np.mean(pos <= 10)),
        finish_pos_probs=pos_probs,
        expected_gap_to_winner_s=float(np.mean(gap_w)),
        expected_traffic_delay_s=float(np.mean(traffic)),
        prob_sc_pit_discount=float(np.mean(sc_disc)),
        rival_cover_rate=float(np.mean(cover)),
    )


def sweep_pit_window_regret(
    grid: SimInitialGrid,
    driver_number: int,
    candidate_pit_laps: list[int | None],
    next_compound: DryCompound,
    *,
    actual_pit_lap: int | None = None,
    models: SimModelBundle | None = None,
    horizon_end_lap: int | None = None,
    n_rollouts: int = 1000,
    seed: int = 42,
    include_sensitivity: bool = True,
) -> PitWindowRegretCurve:
    """Evaluate candidate pit laps under Common Random Numbers and sensitivity perturbations."""
    end_lap = grid.total_laps if horizon_end_lap is None else min(horizon_end_lap, grid.total_laps)
    if end_lap <= grid.decision_lap:
        raise ValueError("horizon_end_lap must be > grid.decision_lap")
    valid_cands = [
        pl for pl in candidate_pit_laps if pl is None or (grid.decision_lap < pl < end_lap)
    ]
    if not valid_cands:
        raise ValueError("No valid candidate_pit_laps inside (decision_lap, horizon_end_lap)")

    bundle = models if models is not None else SimModelBundle()
    n_laps = end_lap - grid.decision_lap

    def _run_sweep(
        pert: SimPerturbation,
        n_mc: int,
    ) -> tuple[list[SimRolloutSummary], list[np.ndarray]]:
        crn = _sample_crn_workspace(grid, n_mc, n_laps, seed, pert)
        car = next(c for c in grid.cars if c.driver_number == driver_number)
        summaries: list[SimRolloutSummary] = []
        pos_arrays: list[np.ndarray] = []
        for pl in valid_cands:
            t0 = time.perf_counter()
            label: Literal["ACTUAL_PIT_LAP_SIMULATED", "SIMULATED_COUNTERFACTUAL"] = (
                "ACTUAL_PIT_LAP_SIMULATED"
                if (actual_pit_lap is not None and pl == actual_pit_lap)
                else "SIMULATED_COUNTERFACTUAL"
            )
            ranks, final_time, traffic, sc_disc, cover = _run_coupled_rollouts_raw(
                grid=grid,
                forced_actions={driver_number: (pl, next_compound if pl is not None else None)},
                target_driver=driver_number,
                models=bundle,
                crn=crn,
                horizon_end_lap=end_lap,
                perturbation=pert,
            )
            rt_ms = (time.perf_counter() - t0) * 1000.0
            target_idx = next(
                i for i, c in enumerate(grid.cars) if c.driver_number == driver_number
            )
            pos = ranks[:, target_idx]
            gap_w = np.maximum(final_time[:, target_idx] - np.min(final_time, axis=1), 0.0)
            pts = _positions_to_points(pos)
            u_p, cnts = np.unique(pos, return_counts=True)
            pos_probs = {int(p): float(cnt / n_mc) for p, cnt in zip(u_p, cnts, strict=True)}
            summaries.append(
                SimRolloutSummary(
                    driver_number=car.driver_number,
                    driver_code=car.driver_code,
                    action_label=label,
                    candidate_pit_lap=pl,
                    next_compound=next_compound if pl is not None else None,
                    n_rollouts=n_mc,
                    horizon_end_lap=end_lap,
                    runtime_ms=round(rt_ms, 2),
                    expected_finish_pos=float(np.mean(pos)),
                    p10_finish_pos=float(np.percentile(pos, 10)),
                    p50_finish_pos=float(np.percentile(pos, 50)),
                    p90_finish_pos=float(np.percentile(pos, 90)),
                    expected_points=float(np.mean(pts)),
                    prob_win=float(np.mean(pos == 1)),
                    prob_podium=float(np.mean(pos <= 3)),
                    prob_points=float(np.mean(pos <= 10)),
                    finish_pos_probs=pos_probs,
                    expected_gap_to_winner_s=float(np.mean(gap_w)),
                    expected_traffic_delay_s=float(np.mean(traffic)),
                    prob_sc_pit_discount=float(np.mean(sc_disc)),
                    rival_cover_rate=float(np.mean(cover)),
                )
            )
            pos_arrays.append(pos)
        return summaries, pos_arrays

    options, pos_arrays = _run_sweep(SimPerturbation(), n_rollouts)
    best_idx = max(
        range(len(options)),
        key=lambda i: (options[i].expected_points, -options[i].expected_finish_pos),
    )
    best_opt = options[best_idx]
    regret = [max(0.0, best_opt.expected_points - opt.expected_points) for opt in options]

    actual_idx = next(
        (
            i
            for i, pl in enumerate(valid_cands)
            if actual_pit_lap is not None and pl == actual_pit_lap
        ),
        best_idx,
    )
    actual_pos_arr = pos_arrays[actual_idx]
    prob_better = [float(np.mean(arr < actual_pos_arr)) for arr in pos_arrays]

    sensitivity: list[SensitivityEntry] = []
    if include_sensitivity:
        sens_n = min(n_rollouts, 400)
        pert_specs: tuple[tuple[str, SimPerturbation], ...] = (
            ("new_compound_0.25s_slower", SimPerturbation(compound_offset_shift_s=+0.25)),
            ("new_compound_0.25s_faster", SimPerturbation(compound_offset_shift_s=-0.25)),
            ("sc_vsc_hazard_disabled", SimPerturbation(sc_hazard_multiplier=0.0)),
            ("rival_pit_aggression_1.35x", SimPerturbation(rival_pit_multiplier=1.35)),
            ("pit_stop_variance_1.5x", SimPerturbation(stop_std_multiplier=1.5)),
        )
        for name, pert in pert_specs:
            p_opts, _ = _run_sweep(pert, sens_n)
            p_best = max(p_opts, key=lambda o: (o.expected_points, -o.expected_finish_pos))
            shift = (
                (p_best.candidate_pit_lap - best_opt.candidate_pit_lap)
                if (p_best.candidate_pit_lap is not None and best_opt.candidate_pit_lap is not None)
                else 0
            )
            sensitivity.append(
                SensitivityEntry(
                    perturbation=name,
                    best_pit_lap=p_best.candidate_pit_lap,
                    best_expected_points=p_best.expected_points,
                    delta_best_points_vs_baseline=p_best.expected_points - best_opt.expected_points,
                    optimal_lap_shift=shift,
                )
            )

    car = next(c for c in grid.cars if c.driver_number == driver_number)
    return PitWindowRegretCurve(
        session_key=grid.session_key,
        year=grid.year,
        circuit=grid.circuit,
        driver_number=car.driver_number,
        driver_code=car.driver_code,
        decision_lap=grid.decision_lap,
        actual_pit_lap=actual_pit_lap,
        horizon_end_lap=end_lap,
        n_rollouts=n_rollouts,
        best_pit_lap=best_opt.candidate_pit_lap,
        best_expected_points=best_opt.expected_points,
        options=options,
        regret_points_by_option=regret,
        prob_better_pos_than_actual_by_option=prob_better,
        sensitivity=sensitivity,
    )


def simulate_undercut_pair_probability(
    grid: SimInitialGrid,
    driver_b: int,
    driver_a: int,
    pit_lap_b: int,
    pit_lap_a: int,
    comp_b_new: DryCompound,
    comp_a_new: DryCompound | None = None,
    *,
    models: SimModelBundle | None = None,
    n_rollouts: int = 250,
    seed: int = 19,
) -> tuple[float, float]:
    """Simulate P(driver_b ahead of driver_a) and expected post-gap using full 20-car coupling."""
    eval_lap = min(pit_lap_a + 1, grid.total_laps)
    if eval_lap <= grid.decision_lap:
        raise ValueError("eval_lap must be > grid.decision_lap")
    dn_to_idx = {car.driver_number: idx for idx, car in enumerate(grid.cars)}
    if driver_b not in dn_to_idx or driver_a not in dn_to_idx:
        raise ValueError("Both driver_b and driver_a must be present in SimInitialGrid")

    bundle = models if models is not None else SimModelBundle()
    # Disable random SC/VSC inside green-flag undercut evaluation window so comparison is clean.
    pert = SimPerturbation(sc_hazard_multiplier=0.0)
    n_laps = eval_lap - grid.decision_lap
    crn = _sample_crn_workspace(grid, n_rollouts, n_laps, seed, pert)

    idx_b = dn_to_idx[driver_b]
    idx_a = dn_to_idx[driver_a]
    ranks, final_time, _, _, _ = _run_coupled_rollouts_raw(
        grid=grid,
        forced_actions={
            driver_b: (pit_lap_b, comp_b_new),
            driver_a: (pit_lap_a, comp_a_new),
        },
        target_driver=driver_b,
        models=bundle,
        crn=crn,
        horizon_end_lap=eval_lap,
        perturbation=pert,
        allow_subsequent_stops=False,
    )
    # Laplace smoothing (k + 1) / (N + 2) prevents finite-sample 0/N Monte Carlo zeros
    # from incurring infinite LogLoss penalties under proper scoring rules.
    n_wins = float(np.sum(ranks[:, idx_b] < ranks[:, idx_a]))
    prob_b_ahead = (n_wins + 1.0) / float(n_rollouts + 2)
    exp_post_gap = float(np.mean(final_time[:, idx_b] - final_time[:, idx_a]))
    return prob_b_ahead, exp_post_gap
