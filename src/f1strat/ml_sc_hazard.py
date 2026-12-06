"""Workstream 4: Strictly causal dynamic Safety Car and VSC hazard model."""

from __future__ import annotations

import bisect
from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, assert_never

import numpy as np
from pydantic import BaseModel, ConfigDict, Field
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

from f1strat.data import LapRecord, RaceData
from f1strat.events import (
    LapEvent,
    PitEvent,
    RaceControlEvent,
    RaceEvent,
    WeatherEvent,
    build_event_stream,
)
from f1strat.undercut import brier_score, log_loss_score

SC_FEATURE_NAMES: tuple[str, ...] = (
    "lap_number",
    "lap_fraction",
    "is_opening_phase",
    "is_late_phase",
    "pack_compression_1_5s",
    "pack_compression_1_0s",
    "yellow_flags_recent",
    "track_limits_recent",
    "rainfall",
    "track_temp",
    "track_temp_delta_10m",
    "is_wet_tyres_active",
    "circuit_sc_rate",
    "laps_since_neutralized",
)

SC_BASELINE_FEATURES: tuple[str, ...] = (
    "circuit_sc_rate",
    "is_opening_phase",
    "rainfall",
)

_SC_BASELINE_IDX: tuple[int, ...] = tuple(
    SC_FEATURE_NAMES.index(name) for name in SC_BASELINE_FEATURES
)

_WET_COMPOUNDS: frozenset[str] = frozenset({"INTERMEDIATE", "WET"})
_YELLOW_FLAGS: frozenset[str] = frozenset({"YELLOW", "DOUBLE YELLOW"})
_YELLOW_WINDOW_S = 300.0
_TRACK_LIMITS_WINDOW_S = 450.0
_TEMP_DELTA_WINDOW_S = 600.0
_ACTIVE_CAR_LAP_LAG = 2
_DEFAULT_TRACK_TEMP_C = 30.0
_DEFAULT_GLOBAL_SC_RATE = 0.03

SCHazardModelMode = Literal["constant", "logistic", "gbdt"]


class SCHazardFeatures(BaseModel):
    """Strictly causal field-level feature vector for SC/VSC hazard prediction."""

    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    lap_number: float = Field(ge=1.0, allow_inf_nan=False)
    lap_fraction: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    is_opening_phase: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    is_late_phase: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    pack_compression_1_5s: float = Field(ge=0.0, allow_inf_nan=False)
    pack_compression_1_0s: float = Field(ge=0.0, allow_inf_nan=False)
    yellow_flags_recent: float = Field(ge=0.0, allow_inf_nan=False)
    track_limits_recent: float = Field(ge=0.0, allow_inf_nan=False)
    rainfall: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    track_temp: float = Field(allow_inf_nan=False)
    track_temp_delta_10m: float = Field(allow_inf_nan=False)
    is_wet_tyres_active: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    circuit_sc_rate: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    laps_since_neutralized: float = Field(ge=0.0, allow_inf_nan=False)

    def to_array(self) -> np.ndarray:
        """Return feature values ordered by SC_FEATURE_NAMES."""
        dumped = self.model_dump()
        return np.array([float(dumped[name]) for name in SC_FEATURE_NAMES], dtype=float)


class SCHazardPrediction(BaseModel):
    """Validated multi-lap SC/VSC deployment probability and implied per-lap hazard."""

    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    prob_sc_vsc_next_h: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    per_lap_hazard: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)


@dataclass(frozen=True)
class SCHazardObservation:
    race_label: str
    circuit: str
    split: str
    lap_number: int
    cutoff_ts: float
    features: SCHazardFeatures
    y_sc_vsc_starts_in_h: int


def _is_yellow_flag_event(ev: RaceControlEvent) -> bool:
    flag_u = ev.flag.strip().upper()
    if flag_u in _YELLOW_FLAGS:
        return True
    if flag_u:
        return False
    msg_u = ev.message.strip().upper()
    return msg_u.startswith(("YELLOW IN ", "DOUBLE YELLOW IN "))


def _is_track_limits_event(ev: RaceControlEvent) -> bool:
    return "TRACK LIMITS" in ev.message.upper()


class _CausalFieldState:
    """Strictly causal rolling field state updated only from events with event_ts <= cutoff_ts."""

    def __init__(self) -> None:
        self.latest_lap_by_driver: dict[int, LapRecord] = {}
        self.leader_finish_ts_by_lap: dict[int, float] = {}
        self.leader_laps_seen: list[tuple[float, int]] = []
        self.yellow_ts: deque[float] = deque()
        self.track_limits_ts: deque[float] = deque()
        self.weather_ts: list[float] = []
        self.weather_temps: list[float] = []
        self.weather_rain: list[int] = []
        self.lap_weather_ts: list[float] = []
        self.lap_weather_temps: list[float] = []
        self.lap_weather_rain: list[int] = []
        self.wet_tyres_seen = False

    def ingest(self, ev: RaceEvent) -> None:
        if isinstance(ev, RaceControlEvent):
            if _is_yellow_flag_event(ev):
                self.yellow_ts.append(ev.event_ts)
            if _is_track_limits_event(ev):
                self.track_limits_ts.append(ev.event_ts)
        elif isinstance(ev, WeatherEvent):
            self.weather_ts.append(ev.event_ts)
            self.weather_temps.append(float(ev.track_temp))
            self.weather_rain.append(int(ev.rainfall))
        elif isinstance(ev, PitEvent):
            if ev.pit.compound_after.upper() in _WET_COMPOUNDS:
                self.wet_tyres_seen = True
        elif isinstance(ev, LapEvent):
            lp = ev.lap
            self.latest_lap_by_driver[lp.driver_number] = lp
            if lp.lap_number not in self.leader_finish_ts_by_lap:
                self.leader_finish_ts_by_lap[lp.lap_number] = ev.event_ts
                self.leader_laps_seen.append((ev.event_ts, lp.lap_number))
            if lp.compound.upper() in _WET_COMPOUNDS:
                self.wet_tyres_seen = True
            self.lap_weather_ts.append(ev.event_ts)
            self.lap_weather_temps.append(float(lp.track_temp))
            self.lap_weather_rain.append(int(lp.rainfall))
        else:
            assert_never(ev)

    def _causal_weather(self, cutoff_ts: float) -> tuple[float, float, float]:
        if self.weather_ts:
            ts_list = self.weather_ts
            temp_list = self.weather_temps
            rain_list = self.weather_rain
        elif self.lap_weather_ts:
            ts_list = self.lap_weather_ts
            temp_list = self.lap_weather_temps
            rain_list = self.lap_weather_rain
        else:
            return (0.0, _DEFAULT_TRACK_TEMP_C, 0.0)

        rainfall = 1.0 if rain_list[-1] > 0 else 0.0
        track_temp = temp_list[-1]
        idx_10m = bisect.bisect_right(ts_list, cutoff_ts - _TEMP_DELTA_WINDOW_S) - 1
        delta_10m = float(track_temp - temp_list[idx_10m]) if idx_10m >= 0 else 0.0
        return (rainfall, track_temp, delta_10m)

    def _laps_since_neutralized(self, lap_number: int, last_ended_ts: float | None) -> float:
        if last_ended_ts is None:
            return float(lap_number)
        last_end_lap = 0
        for leader_ts, leader_lap in self.leader_laps_seen:
            if leader_ts <= last_ended_ts:
                last_end_lap = max(last_end_lap, leader_lap)
            else:
                break
        return float(max(0, lap_number - last_end_lap))

    def snapshot_features(
        self,
        *,
        lap_number: int,
        total_laps: int,
        cutoff_ts: float,
        circuit_sc_rate: float,
        last_ended_neutralized_ts: float | None,
    ) -> SCHazardFeatures:
        lap_frac = float(np.clip(lap_number / float(max(total_laps, 1)), 0.0, 1.0))
        is_opening = 1.0 if lap_number <= 3 else 0.0
        is_late = 1.0 if lap_frac >= 0.75 else 0.0

        min_active_lap = lap_number - _ACTIVE_CAR_LAP_LAG
        pack_1_5 = 0
        pack_1_0 = 0
        for lp in self.latest_lap_by_driver.values():
            if lp.lap_number < min_active_lap:
                continue
            if lp.gap_ahead_finish < 1.5:
                pack_1_5 += 1
                if lp.gap_ahead_finish < 1.0:
                    pack_1_0 += 1

        yellow_cutoff = cutoff_ts - _YELLOW_WINDOW_S
        while self.yellow_ts and self.yellow_ts[0] <= yellow_cutoff:
            self.yellow_ts.popleft()

        limits_cutoff = cutoff_ts - _TRACK_LIMITS_WINDOW_S
        while self.track_limits_ts and self.track_limits_ts[0] <= limits_cutoff:
            self.track_limits_ts.popleft()

        rainfall, track_temp, temp_delta_10m = self._causal_weather(cutoff_ts)
        laps_since_neut = self._laps_since_neutralized(lap_number, last_ended_neutralized_ts)

        return SCHazardFeatures(
            lap_number=float(lap_number),
            lap_fraction=lap_frac,
            is_opening_phase=is_opening,
            is_late_phase=is_late,
            pack_compression_1_5s=float(pack_1_5),
            pack_compression_1_0s=float(pack_1_0),
            yellow_flags_recent=float(len(self.yellow_ts)),
            track_limits_recent=float(len(self.track_limits_ts)),
            rainfall=rainfall,
            track_temp=track_temp,
            track_temp_delta_10m=temp_delta_10m,
            is_wet_tyres_active=1.0 if self.wet_tyres_seen else 0.0,
            circuit_sc_rate=float(np.clip(circuit_sc_rate, 0.0, 1.0)),
            laps_since_neutralized=laps_since_neut,
        )


def fit_circuit_sc_rates(
    train_races: list[RaceData],
    shrink_k: float = 150.0,
) -> tuple[dict[str, float], float]:
    """Fit Empirical-Bayes shrunk per-lap SC/VSC rates strictly on training races."""
    if shrink_k < 0.0:
        raise ValueError("shrink_k must be >= 0")

    circuit_events: dict[str, int] = {}
    circuit_laps: dict[str, int] = {}
    total_events = 0
    total_laps = 0

    for race in train_races:
        n_laps = max(race.total_laps, 0)
        n_sc_vsc = sum(1 for iv in race.neutralized if iv.kind in ("SC", "VSC"))
        circuit_events[race.circuit] = circuit_events.get(race.circuit, 0) + n_sc_vsc
        circuit_laps[race.circuit] = circuit_laps.get(race.circuit, 0) + n_laps
        total_events += n_sc_vsc
        total_laps += n_laps

    raw_global = float(total_events / total_laps) if total_laps > 0 else _DEFAULT_GLOBAL_SC_RATE
    global_rate = float(np.clip(raw_global, 0.0, 1.0))

    circuit_rates: dict[str, float] = {}
    for circuit, n_laps in circuit_laps.items():
        n_ev = circuit_events.get(circuit, 0)
        denom = float(n_laps) + shrink_k
        shrunk = (float(n_ev) + shrink_k * global_rate) / denom if denom > 0.0 else global_rate
        circuit_rates[circuit] = float(np.clip(shrunk, 0.0, 1.0))

    return circuit_rates, global_rate


def _leader_finish_timestamps(race: RaceData) -> dict[int, float]:
    leader_ts: dict[int, float] = {}
    for lp in race.laps:
        prev = leader_ts.get(lp.lap_number)
        if prev is None or lp.finish_ts < prev:
            leader_ts[lp.lap_number] = lp.finish_ts
    return leader_ts


def extract_sc_hazard_observations(
    races: list[RaceData],
    data_dir: Path | None,
    circuit_rates: dict[str, float],
    global_rate: float,
    horizon: int = 5,
) -> list[SCHazardObservation]:
    """Replay races strictly chronologically and emit green-flag SC/VSC hazard observations."""
    if horizon < 1:
        raise ValueError("horizon must be >= 1")

    observations: list[SCHazardObservation] = []

    for race in races:
        if race.total_laps <= horizon or not race.laps:
            continue

        leader_ts_by_lap = _leader_finish_timestamps(race)
        events = build_event_stream(race, data_dir)
        state = _CausalFieldState()
        race_label = f"{race.spec.year}_{race.spec.circuit}"
        circ_rate = float(np.clip(circuit_rates.get(race.circuit, global_rate), 0.0, 1.0))

        ev_idx = 0
        n_events = len(events)
        max_eval_lap = race.total_laps - horizon

        for lap_num in range(1, max_eval_lap + 1):
            cutoff_ts = leader_ts_by_lap.get(lap_num)
            horizon_end_ts = leader_ts_by_lap.get(lap_num + horizon)
            if cutoff_ts is None or horizon_end_ts is None:
                continue

            while ev_idx < n_events and events[ev_idx].event_ts <= cutoff_ts:
                state.ingest(events[ev_idx])
                ev_idx += 1

            is_active_neut = any(iv.start_ts <= cutoff_ts <= iv.end_ts for iv in race.neutralized)
            if is_active_neut:
                continue

            ended_ts = [iv.end_ts for iv in race.neutralized if iv.end_ts < cutoff_ts]
            last_ended_ts = max(ended_ts) if ended_ts else None

            features = state.snapshot_features(
                lap_number=lap_num,
                total_laps=race.total_laps,
                cutoff_ts=cutoff_ts,
                circuit_sc_rate=circ_rate,
                last_ended_neutralized_ts=last_ended_ts,
            )

            starts_in_h = any(
                iv.kind in ("SC", "VSC") and cutoff_ts < iv.start_ts <= horizon_end_ts
                for iv in race.neutralized
            )

            observations.append(
                SCHazardObservation(
                    race_label=race_label,
                    circuit=race.circuit,
                    split=race.spec.split,
                    lap_number=lap_num,
                    cutoff_ts=cutoff_ts,
                    features=features,
                    y_sc_vsc_starts_in_h=1 if starts_in_h else 0,
                )
            )

    return observations


def observations_to_matrix(observations: list[SCHazardObservation]) -> np.ndarray:
    """Stack SCHazardFeatures into a 2D (N, 14) float64 feature matrix."""
    if not observations:
        return np.empty((0, len(SC_FEATURE_NAMES)), dtype=float)
    return np.vstack([obs.features.to_array() for obs in observations])


def prob_to_per_lap_hazard(prob_next_h: float, horizon: int) -> float:
    """Convert H-lap deployment probability into constant per-lap hazard rate."""
    if horizon < 1:
        raise ValueError("horizon must be >= 1")
    p = float(np.clip(prob_next_h, 0.0, 1.0))
    hazard = 1.0 - (1.0 - p) ** (1.0 / float(horizon))
    return float(np.clip(hazard, 0.0, 1.0))


@dataclass(frozen=True)
class SCHazardModelBundle:
    """Fitted constant-rate, logistic baseline, and GBDT dynamic SC/VSC hazard models."""

    train_pos_rate: float
    baseline_logistic: Pipeline
    gbdt_model: HistGradientBoostingClassifier
    horizon: int
    circuit_sc_rates: dict[str, float]
    global_sc_rate: float

    @classmethod
    def fit(
        cls,
        train_observations: list[SCHazardObservation],
        horizon: int = 5,
        circuit_sc_rates: dict[str, float] | None = None,
        global_sc_rate: float | None = None,
    ) -> SCHazardModelBundle:
        """Fit SCB0, SCB1, and SCM1 strictly on training observations."""
        if horizon < 1:
            raise ValueError("horizon must be >= 1")
        if not train_observations:
            raise ValueError("train_observations must not be empty")

        x_full = observations_to_matrix(train_observations)
        y = np.array([obs.y_sc_vsc_starts_in_h for obs in train_observations], dtype=int)
        if np.unique(y).size < 2:
            raise ValueError("train_observations must contain both positive and negative outcomes")

        x_base = x_full[:, _SC_BASELINE_IDX]
        # Strong L2 shrinkage (C=0.01) avoids rare-event overfitting across ~120 SC/VSC windows.
        baseline_logistic = Pipeline(
            [
                ("scale", StandardScaler()),
                ("clf", LogisticRegression(C=0.01, max_iter=500)),
            ]
        )
        baseline_logistic.fit(x_base, y)

        min_leaf = min(25, max(5, len(y) // 10))
        gbdt_model = HistGradientBoostingClassifier(
            max_depth=3,
            min_samples_leaf=min_leaf,
            learning_rate=0.03,
            max_iter=100,
            l2_regularization=5.0,
            random_state=42,
        )
        gbdt_model.fit(x_full, y)

        pos_rate = float(np.clip(np.mean(y), 0.0, 1.0))
        return cls(
            train_pos_rate=pos_rate,
            baseline_logistic=baseline_logistic,
            gbdt_model=gbdt_model,
            horizon=horizon,
            circuit_sc_rates=dict(circuit_sc_rates) if circuit_sc_rates is not None else {},
            global_sc_rate=(
                prob_to_per_lap_hazard(pos_rate, horizon)
                if global_sc_rate is None
                else float(np.clip(global_sc_rate, 0.0, 1.0))
            ),
        )

    @classmethod
    def fit_from_races(
        cls,
        train_races: list[RaceData],
        data_dir: Path | None = None,
        horizon: int = 5,
        shrink_k: float = 150.0,
    ) -> SCHazardModelBundle:
        """Fit circuit SC rates and all hazard models strictly on training races."""
        circ_rates, global_rate = fit_circuit_sc_rates(train_races, shrink_k=shrink_k)
        train_obs = extract_sc_hazard_observations(
            train_races, data_dir, circ_rates, global_rate, horizon=horizon
        )
        return cls.fit(
            train_obs,
            horizon=horizon,
            circuit_sc_rates=circ_rates,
            global_sc_rate=global_rate,
        )

    def predict(
        self,
        features: SCHazardFeatures,
        model: SCHazardModelMode = "logistic",
    ) -> SCHazardPrediction:
        """Predict next-H-lap SC/VSC probability and implied per-lap hazard.

        Defaults to the regularized 3-feature logistic baseline ('logistic') rather than
        the 14-feature GBDT ('gbdt'), because the GBDT failed proper scoring rules against
        the constant-rate baseline on the 86-race benchmark.
        """
        x_row = features.to_array().reshape(1, -1)
        if model == "constant":
            prob = float(np.clip(self.train_pos_rate, 0.0, 1.0))
        elif model == "logistic":
            prob = float(self.predict_proba_scb1(x_row)[0])
        elif model == "gbdt":
            prob = float(self.predict_proba_scm1(x_row)[0])
        else:
            assert_never(model)
        return SCHazardPrediction(
            prob_sc_vsc_next_h=prob,
            per_lap_hazard=prob_to_per_lap_hazard(prob, self.horizon),
        )

    def predict_proba_scb0(self, x_full: np.ndarray) -> np.ndarray:
        """Predict SCB0_ConstantRate probabilities."""
        return np.full(len(x_full), self.train_pos_rate, dtype=float)

    def predict_proba_scb1(self, x_full: np.ndarray) -> np.ndarray:
        """Predict SCB1_SimpleLogistic probabilities."""
        if len(x_full) == 0:
            return np.empty(0, dtype=float)
        probs = self.baseline_logistic.predict_proba(x_full[:, _SC_BASELINE_IDX])[:, 1]
        return np.asarray(np.clip(probs, 0.0, 1.0), dtype=float)

    def predict_proba_scm1(self, x_full: np.ndarray) -> np.ndarray:
        """Predict SCM1_DynamicHazardGBDT probabilities."""
        if len(x_full) == 0:
            return np.empty(0, dtype=float)
        with threadpool_limits(limits=1, user_api="openmp"):
            probs = self.gbdt_model.predict_proba(x_full)[:, 1]
        return np.asarray(np.clip(probs, 0.0, 1.0), dtype=float)


def score_sc_predictions(y_true: np.ndarray, probs: np.ndarray) -> dict[str, float]:
    """Compute probabilistic and ranking metrics for SC/VSC hazard models."""
    if len(y_true) == 0:
        return {
            "n": 0.0,
            "pos_rate": 0.0,
            "brier": 0.0,
            "logloss": 0.0,
            "pr_auc": 0.0,
            "roc_auc": 0.5,
        }
    has_both_classes = np.unique(y_true).size >= 2
    pr_auc = float(average_precision_score(y_true, probs)) if has_both_classes else 0.0
    roc_auc = float(roc_auc_score(y_true, probs)) if has_both_classes else 0.5
    return {
        "n": float(len(y_true)),
        "pos_rate": float(np.mean(y_true)),
        "brier": brier_score(y_true, probs),
        "logloss": log_loss_score(y_true, probs),
        "pr_auc": pr_auc,
        "roc_auc": roc_auc,
    }


def bootstrap_sc_diff(
    observations: list[SCHazardObservation],
    y_true: np.ndarray,
    p_a: np.ndarray,
    p_b: np.ndarray,
    n_boot: int = 1000,
    seed: int = 19,
) -> dict[str, float]:
    """Race-clustered 95% bootstrap CI for (model_a - model_b) on LogLoss and Brier."""
    clusters: dict[str, list[int]] = {}
    for idx, obs in enumerate(observations):
        clusters.setdefault(obs.race_label, []).append(idx)
    c_indices = list(clusters.values())
    m = len(c_indices)
    if m == 0:
        return {
            "logloss_diff": 0.0,
            "logloss_ci95_lo": 0.0,
            "logloss_ci95_hi": 0.0,
            "brier_diff": 0.0,
            "brier_ci95_lo": 0.0,
            "brier_ci95_hi": 0.0,
            "n_clusters": 0.0,
        }

    rng = np.random.default_rng(seed)
    pa_c = np.clip(p_a, 1e-6, 1.0 - 1e-6)
    pb_c = np.clip(p_b, 1e-6, 1.0 - 1e-6)
    ll_diff = -(y_true * np.log(pa_c) + (1.0 - y_true) * np.log(1.0 - pa_c)) + (
        y_true * np.log(pb_c) + (1.0 - y_true) * np.log(1.0 - pb_c)
    )
    br_diff = (pa_c - y_true) ** 2 - (pb_c - y_true) ** 2

    c_ll = np.array([float(np.sum(ll_diff[ix])) for ix in c_indices], dtype=float)
    c_br = np.array([float(np.sum(br_diff[ix])) for ix in c_indices], dtype=float)
    c_n = np.array([float(len(ix)) for ix in c_indices], dtype=float)

    ll_boots = np.empty(n_boot, dtype=float)
    br_boots = np.empty(n_boot, dtype=float)
    for b in range(n_boot):
        draw = rng.integers(0, m, size=m)
        denom = float(np.sum(c_n[draw]))
        ll_boots[b] = float(np.sum(c_ll[draw]) / denom)
        br_boots[b] = float(np.sum(c_br[draw]) / denom)

    return {
        "logloss_diff": float(np.mean(ll_diff)),
        "logloss_ci95_lo": float(np.percentile(ll_boots, 2.5)),
        "logloss_ci95_hi": float(np.percentile(ll_boots, 97.5)),
        "brier_diff": float(np.mean(br_diff)),
        "brier_ci95_lo": float(np.percentile(br_boots, 2.5)),
        "brier_ci95_hi": float(np.percentile(br_boots, 97.5)),
        "n_clusters": float(m),
    }


def evaluate_sc_hazard_benchmark(
    train_races: list[RaceData],
    eval_splits: dict[str, list[RaceData]],
    data_dir: Path | None = None,
    horizon: int = 5,
    shrink_k: float = 150.0,
) -> tuple[SCHazardModelBundle, dict[str, object]]:
    """Train strictly on train_races and evaluate dynamic SC/VSC hazard on unseen splits."""
    circ_rates, global_rate = fit_circuit_sc_rates(train_races, shrink_k=shrink_k)
    train_obs = extract_sc_hazard_observations(
        train_races, data_dir, circ_rates, global_rate, horizon=horizon
    )
    bundle = SCHazardModelBundle.fit(
        train_obs,
        horizon=horizon,
        circuit_sc_rates=circ_rates,
        global_sc_rate=global_rate,
    )

    splits_out: dict[str, dict[str, object]] = {}
    for split_name, races in eval_splits.items():
        te_obs = extract_sc_hazard_observations(
            races, data_dir, circ_rates, global_rate, horizon=horizon
        )
        x_te = observations_to_matrix(te_obs)
        y_te_int = np.array([obs.y_sc_vsc_starts_in_h for obs in te_obs], dtype=int)
        y_te = y_te_int.astype(float)

        p_scb0 = bundle.predict_proba_scb0(x_te)
        p_scb1 = bundle.predict_proba_scb1(x_te)
        p_scm1 = bundle.predict_proba_scm1(x_te)

        if len(te_obs) > 0:
            has_both = np.unique(y_te_int).size >= 2
            perm_scoring = "average_precision" if has_both else "neg_brier_score"
            perm = permutation_importance(
                bundle.gbdt_model,
                x_te,
                y_te_int,
                scoring=perm_scoring,
                n_repeats=5,
                random_state=42,
            )
            perm_top = sorted(
                zip(SC_FEATURE_NAMES, perm.importances_mean.tolist(), strict=True),
                key=lambda item: item[1],
                reverse=True,
            )
        else:
            perm_top = [(name, 0.0) for name in SC_FEATURE_NAMES]

        splits_out[split_name] = {
            "models": {
                "SCB0_ConstantRate": score_sc_predictions(y_te, p_scb0),
                "SCB1_SimpleLogistic": score_sc_predictions(y_te, p_scb1),
                "SCM1_DynamicHazardGBDT": score_sc_predictions(y_te, p_scm1),
            },
            "boot_scb1_minus_scb0": bootstrap_sc_diff(te_obs, y_te, p_scb1, p_scb0),
            "boot_scm1_minus_scb0": bootstrap_sc_diff(te_obs, y_te, p_scm1, p_scb0),
            "boot_scm1_minus_scb1": bootstrap_sc_diff(te_obs, y_te, p_scm1, p_scb1),
            "permutation_importance": [
                {"feature": name, "importance": round(val, 5)} for name, val in perm_top
            ],
        }

    report: dict[str, object] = {
        "horizon": horizon,
        "shrink_k": shrink_k,
        "n_train_laps": len(train_obs),
        "train_pos_rate": bundle.train_pos_rate,
        "global_sc_rate": global_rate,
        "circuit_sc_rates": circ_rates,
        "splits": splits_out,
    }
    return bundle, report
