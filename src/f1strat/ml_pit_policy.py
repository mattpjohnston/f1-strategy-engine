"""Spike B: Multi-Agent Relational Rival Pit-Trigger Hazard ML Model."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, roc_auc_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from f1strat.data import DRY_COMPOUNDS, RaceData
from f1strat.models import HierarchicalOnlineForecaster, PriorParams
from f1strat.undercut import brier_score, log_loss_score

SIMPLE_FEATURES: tuple[str, ...] = (
    "tyre_age",
    "lap_fraction",
    "comp_soft",
    "comp_hard",
    "stint_number",
    "used_two_dry_compounds",
)

OWN_CAR_FEATURES: tuple[str, ...] = (
    "tyre_age",
    "stint_lap",
    "stint_number",
    "lap_fraction",
    "laps_remaining",
    "comp_soft",
    "comp_medium",
    "comp_hard",
    "is_wet_compound",
    "used_two_dry_compounds",
    "m1_slope_mean",
    "pace_drop_last_3",
    "is_neutralized_now",
    "rainfall",
    "track_temp",
)

RELATIONAL_FEATURES: tuple[str, ...] = (
    "race_position",
    "gap_ahead_finish",
    "gap_ahead_delta",
    "stuck_in_traffic_laps",
    "gap_behind_prev_lap",
    "rival_ahead_pitted_recent",
    "rival_behind_pitted_recent",
    "teammate_pitted_recent",
    "field_same_comp_pit_frac",
    "rejoin_traffic_cars",
)

ALL_FEATURES: tuple[str, ...] = OWN_CAR_FEATURES + RELATIONAL_FEATURES


@dataclass(frozen=True)
class PitHazardRow:
    race_label: str
    split: str
    driver_code: str
    stint_key: str
    lap_number: int
    y_pits_next_lap: int
    simple_x: np.ndarray
    own_x: np.ndarray
    full_x: np.ndarray


def build_pit_hazard_dataset(
    races: list[RaceData],
    priors: PriorParams,
) -> list[PitHazardRow]:
    """Extract strictly causal car-lap features predicting pit entry on lap t+1."""
    rows: list[PitHazardRow] = []

    for race in races:
        m1 = HierarchicalOnlineForecaster(priors, use_cross_car_pooling=True)
        m1.reset(race.circuit)
        by_dl = {(lp.driver_number, lp.lap_number): lp for lp in race.laps}
        pit_lane_est = priors.pit_lane_median_by_circuit.get(
            race.circuit, priors.pit_lane_global_median
        )
        race_label = f"{race.spec.year}_{race.spec.circuit}"

        # Strictly causal running trackers updated ONLY as laps finish (finish_ts order)
        dry_comps_used: dict[int, set[str]] = {}
        stuck_laps: dict[int, int] = {}
        last_durs: dict[int, dict[int, float]] = {}
        last_pit_lap: dict[int, int] = {}
        last_finish_ts: dict[int, float] = {}
        # Lap-level chronological ordering for causal prev-lap neighbor lookup
        finishes_by_lap: dict[int, list[tuple[float, int]]] = {}
        # Track drivers who started race on each compound and whether they pitted yet
        start_comp_by_driver: dict[int, str] = {}
        pitted_drivers: set[int] = set()
        team_by_driver: dict[int, str] = {}

        for lp in race.laps:
            m1.observe(lp)
            dn = lp.driver_number
            team_by_driver[dn] = lp.team_name
            if dn not in start_comp_by_driver and lp.stint_number == 1:
                start_comp_by_driver[dn] = lp.compound
            if lp.compound in DRY_COMPOUNDS:
                dry_comps_used.setdefault(dn, set()).add(lp.compound)
            if lp.is_pit_in:
                last_pit_lap[dn] = lp.lap_number
                pitted_drivers.add(dn)

            if lp.gap_ahead_finish < 1.5 and not lp.is_pit_in and not lp.is_pit_out:
                stuck_laps[dn] = stuck_laps.get(dn, 0) + 1
            else:
                stuck_laps[dn] = 0

            last_durs.setdefault(dn, {})[lp.lap_number] = lp.lap_duration
            last_finish_ts[dn] = lp.finish_ts
            finishes_by_lap.setdefault(lp.lap_number, []).append((lp.finish_ts, dn))

            # Skip lap < 3, last 2 laps, or laps where car already pitted on lap t
            if lp.lap_number < 3 or lp.lap_number >= race.total_laps - 1 or lp.is_pit_in:
                continue

            next_lp = by_dl.get((dn, lp.lap_number + 1))
            if next_lp is None:
                continue
            y_target = 1 if next_lp.is_pit_in else 0

            post = m1.posterior(dn)
            m1_slope = float(post[0][1]) if post is not None else 0.06
            d_map = last_durs[dn]
            p3 = d_map.get(lp.lap_number - 3)
            pace_drop_3 = (
                float(np.clip(lp.lap_duration - p3, -4.0, 6.0))
                if p3 is not None and lp.stint_lap >= 4
                else 0.0
            )
            used_two = 1.0 if len(dry_comps_used.get(dn, set())) >= 2 else 0.0

            # Strictly causal neighbor lookup from lap t-1 (already finished before lp.finish_ts)
            prev_order = finishes_by_lap.get(lp.lap_number - 1, [])
            gap_behind_prev = 15.0
            rival_ahead_pitted = 0.0
            rival_behind_pitted = 0.0
            for idx, (pts, odn) in enumerate(prev_order):
                if odn != dn:
                    continue
                if idx > 0:
                    _, ahead_dn = prev_order[idx - 1]
                    if lp.lap_number - last_pit_lap.get(ahead_dn, -99) <= 1:
                        rival_ahead_pitted = 1.0
                if idx + 1 < len(prev_order):
                    behind_ts, _ = prev_order[idx + 1]
                    gap_behind_prev = float(min(max(behind_ts - pts, 0.0), 15.0))
                # Check any car within 4.5s behind on lap t-1 that has already pitted
                for j in range(idx + 1, len(prev_order)):
                    b_ts, b_dn = prev_order[j]
                    if b_ts - pts > 4.5:
                        break
                    if lp.lap_number - last_pit_lap.get(b_dn, -99) <= 1:
                        rival_behind_pitted = 1.0
                        break
                break

            # Teammate pitted on lap t or t-1 (strictly causal <= lp.finish_ts)
            tm_pitted = 0.0
            for odn, oteam in team_by_driver.items():
                if (
                    odn != dn
                    and oteam == lp.team_name
                    and lp.lap_number - last_pit_lap.get(odn, -99) <= 1
                ):
                    tm_pitted = 1.0
                    break

            # Fraction of other cars on same starting compound that have pitted so far
            same_comp_others = [
                odn for odn, c in start_comp_by_driver.items() if odn != dn and c == lp.compound
            ]
            if same_comp_others:
                field_pit_frac = float(
                    sum(1 for odn in same_comp_others if odn in pitted_drivers)
                    / len(same_comp_others)
                )
            else:
                field_pit_frac = 0.0

            # Rejoin traffic density: cars whose last crossing sits [pit_lane-3, pit_lane+2]
            # behind Car i (i.e. they finished 1 lap earlier around pit_lane seconds before us,
            # approximated causally via cars on lap t-1 finishing within window after our lap t-1)
            rejoin_cars = 0
            my_prev = by_dl.get((dn, lp.lap_number - 1))
            if my_prev is not None:
                for b_ts, b_dn in prev_order:
                    if b_dn == dn:
                        continue
                    g = b_ts - my_prev.finish_ts
                    if (pit_lane_est - 3.0) <= g <= (pit_lane_est + 2.5):
                        rejoin_cars += 1

            comp_soft = 1.0 if lp.compound == "SOFT" else 0.0
            comp_med = 1.0 if lp.compound == "MEDIUM" else 0.0
            comp_hard = 1.0 if lp.compound == "HARD" else 0.0
            is_wet = 1.0 if lp.compound in ("INTERMEDIATE", "WET") else 0.0
            lap_frac = float(lp.lap_number) / float(max(race.total_laps, 1))
            laps_rem = float(max(race.total_laps - lp.lap_number, 0))

            simple_vec = np.array(
                [
                    float(lp.tyre_age),
                    lap_frac,
                    comp_soft,
                    comp_hard,
                    float(lp.stint_number),
                    used_two,
                ],
                dtype=float,
            )
            own_vec = np.array(
                [
                    float(lp.tyre_age),
                    float(lp.stint_lap),
                    float(lp.stint_number),
                    lap_frac,
                    laps_rem,
                    comp_soft,
                    comp_med,
                    comp_hard,
                    is_wet,
                    used_two,
                    m1_slope,
                    pace_drop_3,
                    1.0 if lp.is_neutralized else 0.0,
                    float(lp.rainfall),
                    lp.track_temp,
                ],
                dtype=float,
            )
            rel_vec = np.array(
                [
                    float(lp.race_position_finish),
                    lp.gap_ahead_finish,
                    lp.gap_ahead_finish - lp.gap_ahead_start,
                    float(min(stuck_laps.get(dn, 0), 15)),
                    gap_behind_prev,
                    rival_ahead_pitted,
                    rival_behind_pitted,
                    tm_pitted,
                    field_pit_frac,
                    float(min(rejoin_cars, 5)),
                ],
                dtype=float,
            )

            rows.append(
                PitHazardRow(
                    race_label=race_label,
                    split=race.spec.split,
                    driver_code=lp.driver_code,
                    stint_key=f"{race.spec.session_key}_{dn}_{lp.stint_number}",
                    lap_number=lp.lap_number,
                    y_pits_next_lap=y_target,
                    simple_x=simple_vec,
                    own_x=own_vec,
                    full_x=np.concatenate([own_vec, rel_vec]),
                )
            )

    return rows


def _score_binary(y: np.ndarray, p: np.ndarray) -> dict[str, float]:
    # Top-5% alert precision & recall (actionable pit-wall alert threshold)
    k = max(1, round(0.05 * len(y)))
    top_idx = np.argsort(p)[-k:]
    top_prec = float(np.mean(y[top_idx]))
    top_rec = float(np.sum(y[top_idx]) / max(np.sum(y), 1.0))
    return {
        "n": float(len(y)),
        "pos_rate": float(np.mean(y)),
        "brier": brier_score(y, p),
        "logloss": log_loss_score(y, p),
        "pr_auc": float(average_precision_score(y, p)),
        "roc_auc": float(roc_auc_score(y, p)),
        "top5pct_precision": top_prec,
        "top5pct_recall": top_rec,
    }


def _bootstrap_metric_diff(
    rows: list[PitHazardRow],
    y: np.ndarray,
    p_a: np.ndarray,
    p_b: np.ndarray,
    n_boot: int = 1000,
    seed: int = 19,
) -> dict[str, float]:
    """Stint-clustered bootstrap CI for (model_a - model_b) on logloss and brier."""
    clusters: dict[str, list[int]] = {}
    for idx, r in enumerate(rows):
        clusters.setdefault(r.stint_key, []).append(idx)
    c_indices = list(clusters.values())
    m = len(c_indices)
    rng = np.random.default_rng(seed)

    pa_c = np.clip(p_a, 1e-6, 1.0 - 1e-6)
    pb_c = np.clip(p_b, 1e-6, 1.0 - 1e-6)
    ll_diff_vec = -(y * np.log(pa_c) + (1.0 - y) * np.log(1.0 - pa_c)) + (
        y * np.log(pb_c) + (1.0 - y) * np.log(1.0 - pb_c)
    )
    br_diff_vec = (pa_c - y) ** 2 - (pb_c - y) ** 2

    c_ll = np.array([float(np.sum(ll_diff_vec[ix])) for ix in c_indices])
    c_br = np.array([float(np.sum(br_diff_vec[ix])) for ix in c_indices])
    c_n = np.array([float(len(ix)) for ix in c_indices])

    ll_boots = np.empty(n_boot)
    br_boots = np.empty(n_boot)
    for b in range(n_boot):
        draw = rng.integers(0, m, size=m)
        denom = float(np.sum(c_n[draw]))
        ll_boots[b] = float(np.sum(c_ll[draw]) / denom)
        br_boots[b] = float(np.sum(c_br[draw]) / denom)

    return {
        "logloss_diff": float(np.mean(ll_diff_vec)),
        "logloss_ci95_lo": float(np.percentile(ll_boots, 2.5)),
        "logloss_ci95_hi": float(np.percentile(ll_boots, 97.5)),
        "brier_diff": float(np.mean(br_diff_vec)),
        "brier_ci95_lo": float(np.percentile(br_boots, 2.5)),
        "brier_ci95_hi": float(np.percentile(br_boots, 97.5)),
        "n_clusters": float(m),
    }


def run_pit_policy_spike(
    train_races: list[RaceData],
    eval_splits: dict[str, list[RaceData]],
    priors: PriorParams,
) -> dict[str, object]:
    """Train pit-trigger models strictly on train_2024; evaluate on unseen 2025 & 2026."""
    tr_rows = build_pit_hazard_dataset(train_races, priors)
    y_tr = np.array([r.y_pits_next_lap for r in tr_rows], dtype=float)
    x_tr_simple = np.vstack([r.simple_x for r in tr_rows])
    x_tr_own = np.vstack([r.own_x for r in tr_rows])
    x_tr_full = np.vstack([r.full_x for r in tr_rows])

    pb0 = Pipeline(
        [
            ("scale", StandardScaler()),
            ("clf", LogisticRegression(C=1.0, max_iter=500)),
        ]
    )
    pb0.fit(x_tr_simple, y_tr)

    pm1 = HistGradientBoostingClassifier(
        max_depth=4,
        min_samples_leaf=40,
        learning_rate=0.04,
        max_iter=120,
        l2_regularization=3.0,
        random_state=42,
    )
    pm1.fit(x_tr_own, y_tr)

    pm2 = HistGradientBoostingClassifier(
        max_depth=4,
        min_samples_leaf=40,
        learning_rate=0.04,
        max_iter=120,
        l2_regularization=3.0,
        random_state=42,
    )
    pm2.fit(x_tr_full, y_tr)

    out: dict[str, object] = {
        "n_train_car_laps": len(tr_rows),
        "train_pit_rate": float(np.mean(y_tr)),
        "splits": {},
    }

    for sp_name, races in eval_splits.items():
        te_rows = build_pit_hazard_dataset(races, priors)
        y_te = np.array([r.y_pits_next_lap for r in te_rows], dtype=float)
        x_te_simple = np.vstack([r.simple_x for r in te_rows])
        x_te_own = np.vstack([r.own_x for r in te_rows])
        x_te_full = np.vstack([r.full_x for r in te_rows])

        p_base = np.full_like(y_te, float(np.mean(y_tr)))
        p_pb0 = np.asarray(pb0.predict_proba(x_te_simple)[:, 1], dtype=float)
        p_pm1 = np.asarray(pm1.predict_proba(x_te_own)[:, 1], dtype=float)
        p_pm2 = np.asarray(pm2.predict_proba(x_te_full)[:, 1], dtype=float)

        # Permutation importance on unseen split to audit which features genuinely drive PR-AUC
        perm = permutation_importance(
            pm2,
            x_te_full,
            y_te,
            scoring="average_precision",
            n_repeats=5,
            random_state=42,
        )
        top_feats = sorted(
            zip(ALL_FEATURES, perm.importances_mean.tolist(), strict=True),
            key=lambda x: x[1],
            reverse=True,
        )[:8]

        out["splits"][sp_name] = {  # type: ignore[index]
            "BaseRate": _score_binary(y_te, p_base),
            "PB0_SimpleLogistic": _score_binary(y_te, p_pb0),
            "PM1_OwnCarGBDT": _score_binary(y_te, p_pm1),
            "PM2_MultiAgentGBDT": _score_binary(y_te, p_pm2),
            "boot_pm2_minus_pb0": _bootstrap_metric_diff(te_rows, y_te, p_pm2, p_pb0),
            "boot_pm2_minus_pm1": _bootstrap_metric_diff(te_rows, y_te, p_pm2, p_pm1),
            "top_features_pr_auc_drop": [
                {"feature": name, "pr_auc_drop": round(val, 4)} for name, val in top_feats
            ],
        }

    return out
