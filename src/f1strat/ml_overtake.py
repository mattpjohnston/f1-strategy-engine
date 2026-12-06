"""Workstream 3: Strictly causal overtaking probability and traffic-delay ML models."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from pydantic import BaseModel, ConfigDict, Field
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

from f1strat.data import LapRecord, RaceData
from f1strat.models import HierarchicalOnlineForecaster, PriorParams
from f1strat.undercut import brier_score, log_loss_score

BATTLE_FEATURE_NAMES: tuple[str, ...] = (
    "gap_start_s",
    "clean_pace_delta_s",
    "tyre_age_delta",
    "compound_pace_delta_s",
    "st_speed_delta_kph",
    "defender_in_drs_train",
    "defender_gap_ahead_s",
    "in_drs_range",
    "circuit_overtake_rate",
    "lap_fraction",
    "rainfall",
)

PASS_BASELINE_FEATURES: tuple[str, ...] = (
    "gap_start_s",
    "clean_pace_delta_s",
    "tyre_age_delta",
)

DELAY_BASELINE_FEATURES: tuple[str, ...] = (
    "gap_start_s",
    "clean_pace_delta_s",
)

_PASS_BASELINE_IDX: tuple[int, ...] = tuple(
    BATTLE_FEATURE_NAMES.index(name) for name in PASS_BASELINE_FEATURES
)
_DELAY_BASELINE_IDX: tuple[int, ...] = tuple(
    BATTLE_FEATURE_NAMES.index(name) for name in DELAY_BASELINE_FEATURES
)

DELAY_TRAIN_CLIP_LO = -3.0
DELAY_TRAIN_CLIP_HI = 6.0


class BattleFeatures(BaseModel):
    """Strictly causal pre-lap feature vector for an attacker-defender battle."""

    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    gap_start_s: float = Field(ge=0.0, allow_inf_nan=False)
    clean_pace_delta_s: float = Field(allow_inf_nan=False)
    tyre_age_delta: float = Field(allow_inf_nan=False)
    compound_pace_delta_s: float = Field(allow_inf_nan=False)
    st_speed_delta_kph: float = Field(allow_inf_nan=False)
    defender_in_drs_train: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    defender_gap_ahead_s: float = Field(ge=0.0, allow_inf_nan=False)
    in_drs_range: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    circuit_overtake_rate: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    lap_fraction: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    rainfall: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)

    def to_array(self) -> np.ndarray:
        """Return feature values ordered by BATTLE_FEATURE_NAMES."""
        dumped = self.model_dump()
        return np.array([float(dumped[name]) for name in BATTLE_FEATURE_NAMES], dtype=float)


class OvertakePrediction(BaseModel):
    """Validated per-lap pass probability and expected blocked-lap delay."""

    model_config = ConfigDict(frozen=True, extra="forbid", allow_inf_nan=False)

    pass_prob: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    expected_blocked_delay_s: float = Field(allow_inf_nan=False)


@dataclass(frozen=True)
class BattleObservation:
    race_label: str
    circuit: str
    split: str
    lap_number: int
    attacker_code: str
    defender_code: str
    pair_cluster_key: str
    features: BattleFeatures
    overtook: int
    attacker_delay_s: float


def _is_eligible_battle_lap(lp: LapRecord) -> bool:
    return (
        lp.lap_number >= 3
        and not lp.is_pit_in
        and not lp.is_pit_out
        and not lp.is_neutralized
        and lp.is_clean
    )


def _group_laps_by_number(laps: list[LapRecord]) -> dict[int, list[LapRecord]]:
    by_lap: dict[int, list[LapRecord]] = {}
    for lp in laps:
        by_lap.setdefault(lp.lap_number, []).append(lp)
    return by_lap


def _clean_air_pred_for_lap(
    m1: HierarchicalOnlineForecaster,
    priors: PriorParams,
    driver_number: int,
    target_lap: LapRecord,
    prev_lap: LapRecord | None,
    race_start_temp: float | None,
) -> float | None:
    """Predict clean-air lap duration for target_lap from M1-v2 posterior through lap t-1."""
    if prev_lap is None or prev_lap.stint_number != target_lap.stint_number:
        return None
    post = m1.posterior(driver_number)
    if post is None:
        return None
    mean_vec, _ = post
    t0 = race_start_temp if race_start_temp is not None else prev_lap.track_temp
    # Tyre age at lap t start equals prev_lap.tyre_age + (lap_t - prev_lap) on the same stint.
    lap_delta = target_lap.lap_number - prev_lap.lap_number
    if lap_delta <= 0:
        return None
    est_tyre_age = float(prev_lap.tyre_age + lap_delta)
    x = np.array([1.0, est_tyre_age], dtype=float)
    temp_term = priors.track_temp_coef * (prev_lap.track_temp - t0)
    return float(x @ mean_vec - priors.fuel_burn_s_per_lap * target_lap.lap_number + temp_term)


def fit_circuit_overtake_rates(
    train_races: list[RaceData],
    max_gap_s: float = 2.0,
    shrink_k: float = 25.0,
) -> tuple[dict[str, float], float]:
    """Fit Empirical-Bayes shrunk circuit overtake rates strictly on training races."""
    circuit_totals: dict[str, int] = {}
    circuit_passes: dict[str, int] = {}
    total_battles = 0
    total_passes = 0

    for race in train_races:
        by_lap = _group_laps_by_number(race.laps)
        for lap_num in sorted(by_lap):
            if lap_num < 3:
                continue
            by_start = sorted(by_lap[lap_num], key=lambda lp: (lp.start_ts, lp.driver_number))
            for idx in range(1, len(by_start)):
                defender = by_start[idx - 1]
                attacker = by_start[idx]
                gap_start = attacker.start_ts - defender.start_ts
                if not (0.05 <= gap_start <= max_gap_s):
                    continue
                if not (_is_eligible_battle_lap(defender) and _is_eligible_battle_lap(attacker)):
                    continue
                passed = 1 if attacker.finish_ts < defender.finish_ts else 0
                circuit_totals[race.circuit] = circuit_totals.get(race.circuit, 0) + 1
                circuit_passes[race.circuit] = circuit_passes.get(race.circuit, 0) + passed
                total_battles += 1
                total_passes += passed

    global_rate = float(total_passes / total_battles) if total_battles > 0 else 0.10
    circuit_rates: dict[str, float] = {}
    for circuit, n_total in circuit_totals.items():
        n_pass = circuit_passes.get(circuit, 0)
        shrunk = (float(n_pass) + shrink_k * global_rate) / (float(n_total) + shrink_k)
        circuit_rates[circuit] = float(np.clip(shrunk, 0.0, 1.0))

    return circuit_rates, float(np.clip(global_rate, 0.0, 1.0))


def extract_battle_observations(
    races: list[RaceData],
    priors: PriorParams,
    circuit_pass_rates: dict[str, float],
    global_pass_rate: float,
    max_gap_s: float = 2.0,
) -> list[BattleObservation]:
    """Replay races causally by lap and extract pre-lap battle features and outcomes."""
    observations: list[BattleObservation] = []
    comp_off = priors.compound_pace_offset_vs_medium

    for race in races:
        m1 = HierarchicalOnlineForecaster(priors, pooling_mode="team_adaptive")
        m1.reset(race.circuit)
        race_label = f"{race.spec.year}_{race.spec.circuit}"
        circ_rate = float(np.clip(circuit_pass_rates.get(race.circuit, global_pass_rate), 0.0, 1.0))
        by_lap = _group_laps_by_number(race.laps)

        race_start_temp: float | None = None
        last_lap_by_driver: dict[int, LapRecord] = {}
        st_speeds_by_driver: dict[int, list[float]] = {}
        last_race_rainfall = 0

        for lap_num in sorted(by_lap):
            lap_records = by_lap[lap_num]

            # Build all lap-t predictions strictly BEFORE observing any lap-t completions.
            if lap_num >= 3 and len(lap_records) >= 2:
                by_start = sorted(lap_records, key=lambda lp: (lp.start_ts, lp.driver_number))
                lap_frac = float(np.clip(lap_num / float(max(race.total_laps, 1)), 0.0, 1.0))

                for idx in range(1, len(by_start)):
                    defender = by_start[idx - 1]
                    attacker = by_start[idx]
                    gap_start = float(attacker.start_ts - defender.start_ts)
                    if not (0.05 <= gap_start <= max_gap_s):
                        continue
                    if not (
                        _is_eligible_battle_lap(defender) and _is_eligible_battle_lap(attacker)
                    ):
                        continue

                    prev_def = last_lap_by_driver.get(defender.driver_number)
                    prev_att = last_lap_by_driver.get(attacker.driver_number)
                    def_pred = _clean_air_pred_for_lap(
                        m1, priors, defender.driver_number, defender, prev_def, race_start_temp
                    )
                    att_pred = _clean_air_pred_for_lap(
                        m1, priors, attacker.driver_number, attacker, prev_att, race_start_temp
                    )
                    if def_pred is None or att_pred is None:
                        continue

                    att_speeds = st_speeds_by_driver.get(attacker.driver_number, [])
                    def_speeds = st_speeds_by_driver.get(defender.driver_number, [])
                    if att_speeds and def_speeds:
                        st_delta = float(np.median(att_speeds) - np.median(def_speeds))
                    else:
                        st_delta = 0.0

                    def_gap_ahead = max(0.0, float(defender.gap_ahead_start))
                    def_in_drs = 1.0 if def_gap_ahead < 1.0 else 0.0
                    att_in_drs = 1.0 if gap_start < 1.0 else 0.0

                    # Use causal weather from lap t-1 finish (= lap t start) so lap-t weather
                    # cannot leak backward into pre-lap features.
                    causal_rain = prev_att.rainfall if prev_att is not None else last_race_rainfall

                    features = BattleFeatures(
                        gap_start_s=gap_start,
                        clean_pace_delta_s=float(def_pred - att_pred),
                        tyre_age_delta=float(defender.tyre_age - attacker.tyre_age),
                        compound_pace_delta_s=float(
                            comp_off.get(defender.compound, 0.0)
                            - comp_off.get(attacker.compound, 0.0)
                        ),
                        st_speed_delta_kph=st_delta,
                        defender_in_drs_train=def_in_drs,
                        defender_gap_ahead_s=def_gap_ahead,
                        in_drs_range=att_in_drs,
                        circuit_overtake_rate=circ_rate,
                        lap_fraction=lap_frac,
                        rainfall=float(np.clip(causal_rain, 0.0, 1.0)),
                    )

                    overtook = 1 if attacker.finish_ts < defender.finish_ts else 0
                    attacker_delay = float(attacker.lap_duration - att_pred)
                    pair_key = (
                        f"{race.spec.session_key}_{attacker.driver_number}_{defender.driver_number}"
                    )

                    observations.append(
                        BattleObservation(
                            race_label=race_label,
                            circuit=race.circuit,
                            split=race.spec.split,
                            lap_number=lap_num,
                            attacker_code=attacker.driver_code,
                            defender_code=defender.driver_code,
                            pair_cluster_key=pair_key,
                            features=features,
                            overtook=overtook,
                            attacker_delay_s=attacker_delay,
                        )
                    )

            # Observe lap_num completions strictly in chronological finish_ts order.
            for lp in sorted(lap_records, key=lambda x: (x.finish_ts, x.driver_number)):
                if race_start_temp is None:
                    race_start_temp = lp.track_temp
                m1.observe(lp)
                last_lap_by_driver[lp.driver_number] = lp
                last_race_rainfall = lp.rainfall
                if (
                    lp.st_speed is not None
                    and lp.st_speed > 0.0
                    and not lp.is_pit_in
                    and not lp.is_pit_out
                    and not lp.is_neutralized
                ):
                    st_speeds_by_driver.setdefault(lp.driver_number, []).append(float(lp.st_speed))

    return observations


def observations_to_matrix(observations: list[BattleObservation]) -> np.ndarray:
    """Stack BattleFeatures into a 2D (N, 11) float64 feature matrix."""
    if not observations:
        return np.empty((0, len(BATTLE_FEATURE_NAMES)), dtype=float)
    return np.vstack([obs.features.to_array() for obs in observations])


@dataclass(frozen=True)
class OvertakeModelBundle:
    """Fitted pass-probability and blocked-lap traffic-delay models."""

    pass_baseline: Pipeline
    pass_model: HistGradientBoostingClassifier
    delay_baseline: Pipeline
    delay_model: HistGradientBoostingRegressor
    train_pass_rate: float
    train_blocked_delay_mean: float
    circuit_pass_rates: dict[str, float]
    global_pass_rate: float

    @classmethod
    def fit(
        cls,
        train_observations: list[BattleObservation],
        circuit_pass_rates: dict[str, float] | None = None,
        global_pass_rate: float | None = None,
    ) -> OvertakeModelBundle:
        """Fit baseline and GBDT overtake and blocked-lap delay models on training observations."""
        if not train_observations:
            raise ValueError("train_observations must not be empty")

        x_full = observations_to_matrix(train_observations)
        y_pass = np.array([obs.overtook for obs in train_observations], dtype=int)
        if np.unique(y_pass).size < 2:
            raise ValueError("train_observations must contain both pass and non-pass outcomes")

        blocked_mask = y_pass == 0
        x_blocked_full = x_full[blocked_mask]
        y_blocked_raw = np.array(
            [obs.attacker_delay_s for obs in train_observations if obs.overtook == 0],
            dtype=float,
        )
        if y_blocked_raw.size < 2:
            raise ValueError("train_observations must contain at least 2 blocked-lap rows")
        y_blocked_clipped = np.clip(y_blocked_raw, DELAY_TRAIN_CLIP_LO, DELAY_TRAIN_CLIP_HI)

        x_pass_base = x_full[:, _PASS_BASELINE_IDX]
        x_delay_base = x_blocked_full[:, _DELAY_BASELINE_IDX]

        pass_baseline = Pipeline(
            [
                ("scale", StandardScaler()),
                ("clf", LogisticRegression(C=1.0, max_iter=500)),
            ]
        )
        pass_baseline.fit(x_pass_base, y_pass)

        pass_min_leaf = min(35, max(5, len(y_pass) // 10))
        pass_model = HistGradientBoostingClassifier(
            max_depth=3,
            min_samples_leaf=pass_min_leaf,
            learning_rate=0.03,
            max_iter=120,
            l2_regularization=5.0,
            random_state=42,
        )
        pass_model.fit(x_full, y_pass)

        delay_baseline = Pipeline(
            [
                ("scale", StandardScaler()),
                ("reg", Ridge(alpha=10.0)),
            ]
        )
        delay_baseline.fit(x_delay_base, y_blocked_clipped)

        delay_min_leaf = min(35, max(5, int(y_blocked_clipped.size) // 10))
        delay_model = HistGradientBoostingRegressor(
            max_depth=3,
            min_samples_leaf=delay_min_leaf,
            learning_rate=0.03,
            max_iter=120,
            l2_regularization=5.0,
            random_state=42,
        )
        delay_model.fit(x_blocked_full, y_blocked_clipped)

        emp_pass_rate = float(np.mean(y_pass))
        return cls(
            pass_baseline=pass_baseline,
            pass_model=pass_model,
            delay_baseline=delay_baseline,
            delay_model=delay_model,
            train_pass_rate=emp_pass_rate,
            train_blocked_delay_mean=float(np.mean(y_blocked_clipped)),
            circuit_pass_rates=dict(circuit_pass_rates) if circuit_pass_rates is not None else {},
            global_pass_rate=emp_pass_rate if global_pass_rate is None else global_pass_rate,
        )

    @classmethod
    def fit_from_races(
        cls,
        train_races: list[RaceData],
        priors: PriorParams,
        max_gap_s: float = 2.0,
        shrink_k: float = 25.0,
    ) -> OvertakeModelBundle:
        """Fit circuit pass rates and both ML/baseline model pairs strictly on training races."""
        circ_rates, global_rate = fit_circuit_overtake_rates(
            train_races, max_gap_s=max_gap_s, shrink_k=shrink_k
        )
        train_obs = extract_battle_observations(
            train_races, priors, circ_rates, global_rate, max_gap_s=max_gap_s
        )
        return cls.fit(train_obs, circuit_pass_rates=circ_rates, global_pass_rate=global_rate)

    def predict(self, features: BattleFeatures) -> OvertakePrediction:
        """Predict pass probability and expected blocked-lap delay for one battle."""
        x_row = features.to_array().reshape(1, -1)
        with threadpool_limits(limits=1, user_api="openmp"):
            prob = float(np.clip(self.pass_model.predict_proba(x_row)[0, 1], 0.0, 1.0))
            delay = float(self.delay_model.predict(x_row)[0])
        return OvertakePrediction(pass_prob=prob, expected_blocked_delay_s=delay)

    def predict_pass_proba_baseline(self, x_full: np.ndarray) -> np.ndarray:
        probs = self.pass_baseline.predict_proba(x_full[:, _PASS_BASELINE_IDX])[:, 1]
        return np.asarray(np.clip(probs, 0.0, 1.0), dtype=float)

    def predict_pass_proba_ml(self, x_full: np.ndarray) -> np.ndarray:
        with threadpool_limits(limits=1, user_api="openmp"):
            probs = self.pass_model.predict_proba(x_full)[:, 1]
        return np.asarray(np.clip(probs, 0.0, 1.0), dtype=float)

    def predict_delay_baseline(self, x_full: np.ndarray) -> np.ndarray:
        preds = self.delay_baseline.predict(x_full[:, _DELAY_BASELINE_IDX])
        return np.asarray(preds, dtype=float)

    def predict_delay_ml(self, x_full: np.ndarray) -> np.ndarray:
        with threadpool_limits(limits=1, user_api="openmp"):
            preds = self.delay_model.predict(x_full)
        return np.asarray(preds, dtype=float)


def score_pass_predictions(y_true: np.ndarray, probs: np.ndarray) -> dict[str, float]:
    """Compute binary probabilistic and ranking metrics for overtake models."""
    has_both_classes = np.unique(y_true).size >= 2
    pr_auc = float(average_precision_score(y_true, probs)) if has_both_classes else 0.0
    roc_auc = float(roc_auc_score(y_true, probs)) if has_both_classes else 0.5
    return {
        "n": float(len(y_true)),
        "pos_rate": float(np.mean(y_true)) if len(y_true) > 0 else 0.0,
        "brier": brier_score(y_true, probs),
        "logloss": log_loss_score(y_true, probs),
        "pr_auc": pr_auc,
        "roc_auc": roc_auc,
    }


def score_delay_predictions(y_true: np.ndarray, preds: np.ndarray) -> dict[str, float]:
    """Compute MAE and RMSE for blocked-lap delay predictions on unclipped ground truth."""
    err = preds - y_true
    return {
        "n": float(len(y_true)),
        "mean_actual_delay_s": float(np.mean(y_true)) if len(y_true) > 0 else 0.0,
        "mae": float(np.mean(np.abs(err))),
        "rmse": float(np.sqrt(np.mean(err**2))),
    }


def bootstrap_pass_diff(
    observations: list[BattleObservation],
    y_true: np.ndarray,
    p_a: np.ndarray,
    p_b: np.ndarray,
    n_boot: int = 1000,
    seed: int = 19,
) -> dict[str, float]:
    """Pair-clustered 95% bootstrap CI for (model_a - model_b) on LogLoss and Brier."""
    clusters: dict[str, list[int]] = {}
    for idx, obs in enumerate(observations):
        clusters.setdefault(obs.pair_cluster_key, []).append(idx)
    c_indices = list(clusters.values())
    m = len(c_indices)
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


def bootstrap_delay_diff(
    observations: list[BattleObservation],
    y_true: np.ndarray,
    pred_a: np.ndarray,
    pred_b: np.ndarray,
    n_boot: int = 1000,
    seed: int = 19,
) -> dict[str, float]:
    """Pair-clustered 95% bootstrap CI for (model_a - model_b) on MAE and RMSE."""
    clusters: dict[str, list[int]] = {}
    for idx, obs in enumerate(observations):
        clusters.setdefault(obs.pair_cluster_key, []).append(idx)
    c_indices = list(clusters.values())
    m = len(c_indices)
    rng = np.random.default_rng(seed)

    ae_diff = np.abs(pred_a - y_true) - np.abs(pred_b - y_true)
    se_a = (pred_a - y_true) ** 2
    se_b = (pred_b - y_true) ** 2

    c_ae = np.array([float(np.sum(ae_diff[ix])) for ix in c_indices], dtype=float)
    c_sea = np.array([float(np.sum(se_a[ix])) for ix in c_indices], dtype=float)
    c_seb = np.array([float(np.sum(se_b[ix])) for ix in c_indices], dtype=float)
    c_n = np.array([float(len(ix)) for ix in c_indices], dtype=float)

    mae_boots = np.empty(n_boot, dtype=float)
    rmse_boots = np.empty(n_boot, dtype=float)
    for b in range(n_boot):
        draw = rng.integers(0, m, size=m)
        denom = float(np.sum(c_n[draw]))
        mae_boots[b] = float(np.sum(c_ae[draw]) / denom)
        rmse_a_b = float(np.sqrt(np.sum(c_sea[draw]) / denom))
        rmse_b_b = float(np.sqrt(np.sum(c_seb[draw]) / denom))
        rmse_boots[b] = rmse_a_b - rmse_b_b

    return {
        "mae_diff": float(np.mean(ae_diff)),
        "mae_ci95_lo": float(np.percentile(mae_boots, 2.5)),
        "mae_ci95_hi": float(np.percentile(mae_boots, 97.5)),
        "rmse_diff": float(np.sqrt(np.mean(se_a)) - np.sqrt(np.mean(se_b))),
        "rmse_ci95_lo": float(np.percentile(rmse_boots, 2.5)),
        "rmse_ci95_hi": float(np.percentile(rmse_boots, 97.5)),
        "n_clusters": float(m),
    }


def evaluate_overtake_benchmark(
    train_races: list[RaceData],
    eval_splits: dict[str, list[RaceData]],
    priors: PriorParams,
    max_gap_s: float = 2.0,
    shrink_k: float = 25.0,
) -> tuple[OvertakeModelBundle, dict[str, object]]:
    """Train strictly on train_races and evaluate on unseen splits."""
    circ_rates, global_rate = fit_circuit_overtake_rates(
        train_races, max_gap_s=max_gap_s, shrink_k=shrink_k
    )
    train_obs = extract_battle_observations(
        train_races, priors, circ_rates, global_rate, max_gap_s=max_gap_s
    )
    bundle = OvertakeModelBundle.fit(
        train_obs, circuit_pass_rates=circ_rates, global_pass_rate=global_rate
    )

    train_blocked = [obs for obs in train_obs if obs.overtook == 0]
    splits_out: dict[str, dict[str, object]] = {}

    for split_name, races in eval_splits.items():
        te_obs = extract_battle_observations(
            races, priors, circ_rates, global_rate, max_gap_s=max_gap_s
        )
        x_te = observations_to_matrix(te_obs)
        y_pass = np.array([obs.overtook for obs in te_obs], dtype=float)

        p_base = np.full_like(y_pass, bundle.train_pass_rate)
        p_ob0 = bundle.predict_pass_proba_baseline(x_te)
        p_om1 = bundle.predict_pass_proba_ml(x_te)

        pass_perm = permutation_importance(
            bundle.pass_model,
            x_te,
            y_pass,
            scoring="average_precision",
            n_repeats=5,
            random_state=42,
        )
        pass_top = sorted(
            zip(BATTLE_FEATURE_NAMES, pass_perm.importances_mean.tolist(), strict=True),
            key=lambda item: item[1],
            reverse=True,
        )

        blocked_obs = [obs for obs in te_obs if obs.overtook == 0]
        blocked_mask = y_pass == 0.0
        x_blk = x_te[blocked_mask]
        y_delay = np.array([obs.attacker_delay_s for obs in blocked_obs], dtype=float)

        d_mean = np.full_like(y_delay, bundle.train_blocked_delay_mean)
        d_db0 = bundle.predict_delay_baseline(x_blk)
        d_dm1 = bundle.predict_delay_ml(x_blk)

        delay_perm = permutation_importance(
            bundle.delay_model,
            x_blk,
            y_delay,
            scoring="neg_mean_absolute_error",
            n_repeats=5,
            random_state=42,
        )
        delay_top = sorted(
            zip(BATTLE_FEATURE_NAMES, delay_perm.importances_mean.tolist(), strict=True),
            key=lambda item: item[1],
            reverse=True,
        )

        splits_out[split_name] = {
            "pass_models": {
                "BaseRate": score_pass_predictions(y_pass, p_base),
                "OB0_SimpleLogistic": score_pass_predictions(y_pass, p_ob0),
                "OM1_OvertakeGBDT": score_pass_predictions(y_pass, p_om1),
            },
            "boot_om1_minus_ob0": bootstrap_pass_diff(te_obs, y_pass, p_om1, p_ob0),
            "boot_om1_minus_base": bootstrap_pass_diff(te_obs, y_pass, p_om1, p_base),
            "pass_permutation_importance": [
                {"feature": name, "pr_auc_drop": round(val, 5)} for name, val in pass_top
            ],
            "delay_models": {
                "MeanDelay": score_delay_predictions(y_delay, d_mean),
                "DB0_LinearDelay": score_delay_predictions(y_delay, d_db0),
                "DM1_TrafficDelayGBDT": score_delay_predictions(y_delay, d_dm1),
            },
            "boot_dm1_minus_db0": bootstrap_delay_diff(blocked_obs, y_delay, d_dm1, d_db0),
            "boot_dm1_minus_mean": bootstrap_delay_diff(blocked_obs, y_delay, d_dm1, d_mean),
            "delay_permutation_importance": [
                {"feature": name, "mae_increase_s": round(val, 5)} for name, val in delay_top
            ],
        }

    report: dict[str, object] = {
        "max_gap_s": max_gap_s,
        "shrink_k": shrink_k,
        "n_train_battles": len(train_obs),
        "n_train_blocked": len(train_blocked),
        "train_pass_rate": bundle.train_pass_rate,
        "train_blocked_delay_mean_s": bundle.train_blocked_delay_mean,
        "global_pass_rate": global_rate,
        "circuit_overtake_rates": circ_rates,
        "splits": splits_out,
    }
    return bundle, report
