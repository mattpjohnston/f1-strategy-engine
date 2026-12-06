"""Reproducible end-to-end evaluation of causal F1 strategy models."""

from __future__ import annotations

import json
import sys
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np
from scipy.stats import norm

from f1strat.data import DRY_COMPOUNDS, RaceData, load_race
from f1strat.manifest import RACES, SplitName
from f1strat.models import (
    CausalForecaster,
    FuelPersistenceForecaster,
    HierarchicalOnlineForecaster,
    OnlineLocalLinearForecaster,
    PriorParams,
    fit_priors,
)
from f1strat.replay import run_causal_case_study
from f1strat.undercut import (
    UndercutCase,
    brier_score,
    extract_and_score_undercut_cases,
    fit_logistic,
    log_loss_score,
)

DEFAULT_DATA_DIR = Path(__file__).resolve().parents[2] / "data"
DEFAULT_OUT_DIR = Path(__file__).resolve().parents[2] / "outputs"
HORIZONS: tuple[int, ...] = (1, 3, 5, 10)


def gaussian_crps(y: np.ndarray, mu: np.ndarray, sigma: np.ndarray) -> np.ndarray:
    z = (y - mu) / np.maximum(sigma, 1e-6)
    return sigma * (z * (2.0 * norm.cdf(z) - 1.0) + 2.0 * norm.pdf(z) - 1.0 / np.sqrt(np.pi))


def gaussian_nll(y: np.ndarray, mu: np.ndarray, sigma: np.ndarray) -> np.ndarray:
    s = np.maximum(sigma, 1e-6)
    return 0.5 * np.log(2.0 * np.pi * s * s) + 0.5 * ((y - mu) / s) ** 2


@dataclass
class ScoredPoint:
    race_label: str
    circuit: str
    year: int
    split: str
    driver_code: str
    compound: str
    stint_lap: int
    stint_key: str
    horizon: int
    actual: float
    pred_mean: float
    pred_std: float
    has_rain: bool
    is_dry_compound: bool


def evaluate_pace_models(
    races: list[RaceData],
    priors: PriorParams,
) -> tuple[dict[str, list[ScoredPoint]], dict[str, list[ScoredPoint]]]:
    """Run strictly causal forward replay on each race for all 4 forecasters."""
    factories = [
        lambda: FuelPersistenceForecaster(priors),
        lambda: OnlineLocalLinearForecaster(priors),
        lambda: HierarchicalOnlineForecaster(priors, use_cross_car_pooling=False),
        lambda: HierarchicalOnlineForecaster(priors, use_cross_car_pooling=True),
    ]
    single_results: dict[str, list[ScoredPoint]] = {}
    cum_results: dict[str, list[ScoredPoint]] = {}

    for make_model in factories:
        sample_m: CausalForecaster = make_model()
        single_results[sample_m.name] = []
        cum_results[sample_m.name] = []

        for race in races:
            model = make_model()
            model.reset(race.circuit)
            by_dl = {(lp.driver_number, lp.lap_number): lp for lp in race.laps}
            race_label = f"{race.spec.year}_{race.spec.circuit}"

            for lp in race.laps:
                # Strictly causal: model sees only laps up to current lap in finish_ts order
                model.observe(lp)
                if not lp.is_clean:
                    continue

                stint_key = f"{race.spec.session_key}_{lp.driver_number}_{lp.stint_number}"
                is_dry = lp.compound in DRY_COMPOUNDS

                # Single-lap horizon scoring
                for h in HORIZONS:
                    fut = by_dl.get((lp.driver_number, lp.lap_number + h))
                    if fut is None or not fut.is_clean or fut.stint_number != lp.stint_number:
                        continue
                    fc = model.predict(lp.driver_number, h)
                    if fc is None:
                        continue
                    single_results[model.name].append(
                        ScoredPoint(
                            race_label=race_label,
                            circuit=race.spec.circuit,
                            year=race.spec.year,
                            split=race.spec.split,
                            driver_code=lp.driver_code,
                            compound=lp.compound,
                            stint_lap=lp.stint_lap,
                            stint_key=stint_key,
                            horizon=h,
                            actual=fut.lap_duration,
                            pred_mean=fc.mean,
                            pred_std=fc.std,
                            has_rain=race.has_rain,
                            is_dry_compound=is_dry,
                        )
                    )

                # Cumulative 5-lap and 10-lap stint time scoring
                for ch in (5, 10):
                    fut_laps = [
                        by_dl.get((lp.driver_number, lp.lap_number + k)) for k in range(1, ch + 1)
                    ]
                    if any(
                        fl is None or not fl.is_clean or fl.stint_number != lp.stint_number
                        for fl in fut_laps
                    ):
                        continue
                    fc_cum = model.predict_cumulative(lp.driver_number, ch)
                    if fc_cum is None:
                        continue
                    actual_sum = sum(fl.lap_duration for fl in fut_laps if fl is not None)
                    cum_results[model.name].append(
                        ScoredPoint(
                            race_label=race_label,
                            circuit=race.spec.circuit,
                            year=race.spec.year,
                            split=race.spec.split,
                            driver_code=lp.driver_code,
                            compound=lp.compound,
                            stint_lap=lp.stint_lap,
                            stint_key=stint_key,
                            horizon=ch,
                            actual=actual_sum,
                            pred_mean=fc_cum.mean,
                            pred_std=fc_cum.std,
                            has_rain=race.has_rain,
                            is_dry_compound=is_dry,
                        )
                    )

    return single_results, cum_results


def summarize_points(pts: list[ScoredPoint]) -> dict[str, float]:
    if not pts:
        return {"n": 0.0}
    y = np.array([p.actual for p in pts], dtype=float)
    mu = np.array([p.pred_mean for p in pts], dtype=float)
    sd = np.array([p.pred_std for p in pts], dtype=float)
    err = y - mu
    abs_err = np.abs(err)
    return {
        "n": float(len(pts)),
        "mae": float(np.mean(abs_err)),
        "rmse": float(np.sqrt(np.mean(err * err))),
        "bias": float(np.mean(err)),
        "crps": float(np.mean(gaussian_crps(y, mu, sd))),
        "nll": float(np.mean(gaussian_nll(y, mu, sd))),
        "cov80": float(np.mean(abs_err <= 1.28155 * sd)),
        "cov90": float(np.mean(abs_err <= 1.64485 * sd)),
        "mean_std": float(np.mean(sd)),
    }


def cluster_bootstrap_diff(
    pts_a: list[ScoredPoint],
    pts_b: list[ScoredPoint],
    metric: str = "mae",
    n_boot: int = 1000,
    seed: int = 7,
) -> dict[str, float]:
    """Stint-clustered paired bootstrap CI for (model_a - model_b); negative = model_a better."""
    # Align by exact (race_label, driver_code, stint_key, stint_lap, horizon)
    map_b = {(p.race_label, p.driver_code, p.stint_key, p.stint_lap, p.horizon): p for p in pts_b}
    by_cluster: dict[str, list[float]] = {}
    for pa in pts_a:
        key = (pa.race_label, pa.driver_code, pa.stint_key, pa.stint_lap, pa.horizon)
        pb = map_b.get(key)
        if pb is None:
            continue
        if metric == "mae":
            diff = abs(pa.actual - pa.pred_mean) - abs(pb.actual - pb.pred_mean)
        elif metric == "crps":
            ca = float(
                gaussian_crps(
                    np.array([pa.actual]), np.array([pa.pred_mean]), np.array([pa.pred_std])
                )[0]
            )
            cb = float(
                gaussian_crps(
                    np.array([pb.actual]), np.array([pb.pred_mean]), np.array([pb.pred_std])
                )[0]
            )
            diff = ca - cb
        else:
            na = float(
                gaussian_nll(
                    np.array([pa.actual]), np.array([pa.pred_mean]), np.array([pa.pred_std])
                )[0]
            )
            nb = float(
                gaussian_nll(
                    np.array([pb.actual]), np.array([pb.pred_mean]), np.array([pb.pred_std])
                )[0]
            )
            diff = na - nb
        by_cluster.setdefault(pa.stint_key, []).append(diff)

    clusters = list(by_cluster.values())
    if not clusters:
        return {"mean_diff": 0.0, "ci95_lo": 0.0, "ci95_hi": 0.0, "n_clusters": 0.0}

    rng = np.random.default_rng(seed)
    c_sums = np.array([sum(c) for c in clusters], dtype=float)
    c_lens = np.array([len(c) for c in clusters], dtype=float)
    obs = float(c_sums.sum() / c_lens.sum())
    boots = np.empty(n_boot, dtype=float)
    m = len(clusters)
    for b in range(n_boot):
        idx = rng.integers(0, m, size=m)
        boots[b] = float(c_sums[idx].sum() / c_lens[idx].sum())
    return {
        "mean_diff": obs,
        "ci95_lo": float(np.percentile(boots, 2.5)),
        "ci95_hi": float(np.percentile(boots, 97.5)),
        "n_clusters": float(m),
    }


def evaluate_undercuts(
    train_races: list[RaceData],
    holdout_races: list[RaceData],
    priors: PriorParams,
) -> dict[str, object]:
    train_cases = extract_and_score_undercut_cases(train_races, priors)
    test_cases = extract_and_score_undercut_cases(holdout_races, priors)

    if len(train_cases) < 5 or len(test_cases) < 3:
        return {
            "n_train": len(train_cases),
            "n_test": len(test_cases),
            "warning": "Insufficient undercut pairs for statistical comparison.",
        }

    def feat_ub0(cs: list[UndercutCase]) -> np.ndarray:
        return np.array(
            [[c.pre_gap_s, float(c.delta_laps), float(c.tyre_age_a)] for c in cs],
            dtype=float,
        )

    def feat_um1_cal(cs: list[UndercutCase]) -> np.ndarray:
        return np.array(
            [[c.um1_pred_gap_mean / max(c.um1_pred_gap_std, 0.25)] for c in cs],
            dtype=float,
        )

    y_tr = np.array([1.0 if c.succeeded else 0.0 for c in train_cases], dtype=float)
    y_te = np.array([1.0 if c.succeeded else 0.0 for c in test_cases], dtype=float)

    ub0 = fit_logistic(feat_ub0(train_cases), y_tr, l2=1.0)
    um1_cal = fit_logistic(feat_um1_cal(train_cases), y_tr, l2=0.5)

    p_ub0 = ub0.predict_proba(feat_ub0(test_cases))
    p_um1_raw = np.array([c.um1_prob_raw for c in test_cases], dtype=float)
    p_um1_cal = um1_cal.predict_proba(feat_um1_cal(test_cases))
    p_base_rate = np.full_like(y_te, float(np.mean(y_tr)))

    # Gap prediction MAE
    pred_gaps = np.array([c.um1_pred_gap_mean for c in test_cases], dtype=float)
    actual_gaps = np.array([c.actual_post_gap_s for c in test_cases], dtype=float)
    pred_stds = np.array([c.um1_pred_gap_std for c in test_cases], dtype=float)

    # Bootstrap CI on Brier difference (UM1_cal - UB0)
    rng = np.random.default_rng(13)
    b_diffs = np.empty(1000, dtype=float)
    n_te = len(test_cases)
    for b in range(1000):
        idx = rng.integers(0, n_te, size=n_te)
        b_diffs[b] = brier_score(y_te[idx], p_um1_cal[idx]) - brier_score(y_te[idx], p_ub0[idx])

    # Identify worst misses for failure analysis
    misses = sorted(
        zip(test_cases, p_um1_cal.tolist(), strict=True),
        key=lambda x: abs(x[0].actual_post_gap_s - x[0].um1_pred_gap_mean),
        reverse=True,
    )[:5]

    return {
        "n_train": len(train_cases),
        "train_success_rate": float(np.mean(y_tr)),
        "n_test": len(test_cases),
        "test_success_rate": float(np.mean(y_te)),
        "base_rate_brier": brier_score(y_te, p_base_rate),
        "base_rate_logloss": log_loss_score(y_te, p_base_rate),
        "ub0_brier": brier_score(y_te, p_ub0),
        "ub0_logloss": log_loss_score(y_te, p_ub0),
        "ub0_acc": float(np.mean((p_ub0 >= 0.5) == (y_te >= 0.5))),
        "um1_raw_brier": brier_score(y_te, p_um1_raw),
        "um1_raw_logloss": log_loss_score(y_te, p_um1_raw),
        "um1_raw_acc": float(np.mean((p_um1_raw >= 0.5) == (y_te >= 0.5))),
        "um1_cal_brier": brier_score(y_te, p_um1_cal),
        "um1_cal_logloss": log_loss_score(y_te, p_um1_cal),
        "um1_cal_acc": float(np.mean((p_um1_cal >= 0.5) == (y_te >= 0.5))),
        "brier_diff_um1cal_minus_ub0": float(
            brier_score(y_te, p_um1_cal) - brier_score(y_te, p_ub0)
        ),
        "brier_diff_ci95": [
            float(np.percentile(b_diffs, 2.5)),
            float(np.percentile(b_diffs, 97.5)),
        ],
        "post_gap_mae_s": float(np.mean(np.abs(actual_gaps - pred_gaps))),
        "post_gap_rmse_s": float(np.sqrt(np.mean((actual_gaps - pred_gaps) ** 2))),
        "post_gap_cov80": float(np.mean(np.abs(actual_gaps - pred_gaps) <= 1.28155 * pred_stds)),
        "post_gap_cov90": float(np.mean(np.abs(actual_gaps - pred_gaps) <= 1.64485 * pred_stds)),
        "worst_misses": [
            {
                "race": f"{c.year} {c.circuit}",
                "battle": f"{c.code_b} vs {c.code_a} (pit L{c.pit_lap_b} vs L{c.pit_lap_a})",
                "pre_gap_s": round(c.pre_gap_s, 2),
                "pred_post_gap_s": round(c.um1_pred_gap_mean, 2),
                "actual_post_gap_s": round(c.actual_post_gap_s, 2),
                "um1_prob": round(prob, 3),
                "succeeded": c.succeeded,
            }
            for c, prob in misses
        ],
    }


def _select_case_study_target(race: RaceData) -> tuple[int, int, int, str, int] | None:
    """Find a top-8 contender's first green-flag pit stop with a clean window."""
    lap_map = {(lp.driver_number, lp.lap_number): lp for lp in race.laps}
    best: tuple[int, int, int, int, str, int] | None = None
    for p in race.pits:
        if p.is_neutralized or p.lap_number < 12 or p.lap_number > race.total_laps - 16:
            continue
        dec_lap = p.lap_number - 4
        lp_dec = lap_map.get((p.driver_number, dec_lap))
        if lp_dec is None or not lp_dec.is_clean or lp_dec.race_position_finish > 8:
            continue
        # Ensure clean window around decision and pit stop
        win_end = min(race.total_laps - 2, p.lap_number + 12)
        ok = True
        for ln in range(dec_lap, win_end + 1):
            rec = lap_map.get((p.driver_number, ln))
            if rec is None or rec.is_neutralized:
                ok = False
                break
            if ln > p.lap_number and rec.is_pit_in:
                ok = False
                break
        if not ok:
            continue
        cand = (
            lp_dec.race_position_finish,
            p.driver_number,
            dec_lap,
            p.lap_number,
            p.compound_after,
            win_end,
        )
        if best is None or cand[0] < best[0]:
            best = cand
    if best is None:
        return None
    return (best[1], best[2], best[3], best[4], best[5])


def main() -> int:
    data_dir = DEFAULT_DATA_DIR
    out_dir = DEFAULT_OUT_DIR
    out_dir.mkdir(parents=True, exist_ok=True)

    races_by_split: dict[SplitName, list[RaceData]] = {
        "train_2024": [],
        "holdout_2025": [],
        "reg_shift_2026": [],
    }
    for spec in RACES:
        rd = load_race(spec, data_dir)
        races_by_split[spec.split].append(rd)
        print(
            f"Loaded {spec.year} {spec.circuit:18s} ({spec.split:14s}): "
            f"{len(rd.laps):4d} laps, {len(rd.pits):2d} pits, "
            f"SC/VSC={len(rd.neutralized)}, rain={rd.has_rain}",
            flush=True,
        )

    priors = fit_priors(races_by_split["train_2024"])
    print("\n=== Priors Fit Strictly on 2024 Training Set (8 races) ===")
    print(
        f"fuel_burn={priors.fuel_burn_s_per_lap:.4f} s/lap | "
        f"dirty_air={priors.dirty_air_amp_s:.3f}s "
        f"(tau={priors.dirty_air_tau_s}s, rho={priors.dirty_air_decay_rho:.2f}) | "
        f"obs_sd={np.sqrt(priors.obs_var):.3f}s | "
        f"drift_sd={np.sqrt(priors.drift_var_per_lap):.3f}s/lap"
    )
    print(f"global_compound_slopes={priors.global_compound_slope_mean}")
    print(f"compound_pace_offsets_vs_M={priors.compound_pace_offset_vs_medium}")
    print(
        f"out_lap_penalty={priors.out_lap_penalty_s:.2f}s "
        f"(sd={priors.out_lap_penalty_std:.2f}s) | "
        f"pit_stop_sd={priors.pit_stop_std:.2f}s | "
        f"sc_haz={priors.sc_hazard_per_lap:.4f}/lap | "
        f"vsc_haz={priors.vsc_hazard_per_lap:.4f}/lap"
    )

    report: dict[str, object] = {
        "priors_2024": {
            "fuel_burn_s_per_lap": priors.fuel_burn_s_per_lap,
            "dirty_air_amp_s": priors.dirty_air_amp_s,
            "dirty_air_tau_s": priors.dirty_air_tau_s,
            "dirty_air_decay_rho": priors.dirty_air_decay_rho,
            "track_temp_coef": priors.track_temp_coef,
            "obs_sd_s": float(np.sqrt(priors.obs_var)),
            "traffic_obs_sd_extra_s": float(np.sqrt(priors.traffic_obs_var_extra)),
            "drift_sd_s_per_lap": float(np.sqrt(priors.drift_var_per_lap)),
            "global_compound_slope_mean": priors.global_compound_slope_mean,
            "compound_pace_offset_vs_medium": priors.compound_pace_offset_vs_medium,
            "out_lap_penalty_s": priors.out_lap_penalty_s,
            "pit_stop_std_s": priors.pit_stop_std,
            "sc_hazard_per_lap": priors.sc_hazard_per_lap,
            "vsc_hazard_per_lap": priors.vsc_hazard_per_lap,
        },
        "pace_evaluation": {},
    }

    for split_name in ("holdout_2025", "reg_shift_2026"):
        races = races_by_split[split_name]
        single_res, cum_res = evaluate_pace_models(races, priors)

        split_out: dict[str, object] = {
            "by_horizon": {},
            "cumulative": {},
            "subgroups": {},
            "per_race_h5": {},
            "bootstrap_m1_vs_b1": {},
            "worst_failures_h5": [],
        }

        print(
            f"\n================ {split_name.upper()} ({len(races)} unseen races) ================"
        )
        for h in HORIZONS:
            h_table: dict[str, dict[str, float]] = {}
            print(f"\n--- Single-Lap Horizon H=+{h} ---")
            print(
                f"{'Model':24s} {'N':>6s} {'MAE':>7s} {'RMSE':>7s} "
                f"{'CRPS':>7s} {'NLL':>7s} {'Cov80':>7s} {'Cov90':>7s}"
            )
            for mname, pts in single_res.items():
                h_pts = [p for p in pts if p.horizon == h]
                s = summarize_points(h_pts)
                h_table[mname] = s
                print(
                    f"{mname:24s} {int(s['n']):6d} {s['mae']:7.3f} {s['rmse']:7.3f} "
                    f"{s['crps']:7.3f} {s['nll']:7.3f} {s['cov80']:7.3f} {s['cov90']:7.3f}"
                )
            split_out["by_horizon"][f"H{h}"] = h_table  # type: ignore[index]

            # Paired cluster bootstrap: M1_HierarchicalPool vs B1_LocalLinearTrend and vs M1_NoPool
            m1_h = [p for p in single_res["M1_HierarchicalPool"] if p.horizon == h]
            b1_h = [p for p in single_res["B1_LocalLinearTrend"] if p.horizon == h]
            np_h = [p for p in single_res["M1_NoPool_Ablation"] if p.horizon == h]
            split_out["bootstrap_m1_vs_b1"][f"H{h}_mae"] = cluster_bootstrap_diff(m1_h, b1_h, "mae")  # type: ignore[index]
            split_out["bootstrap_m1_vs_b1"][f"H{h}_crps"] = cluster_bootstrap_diff(
                m1_h, b1_h, "crps"
            )  # type: ignore[index]
            split_out["bootstrap_m1_vs_b1"][f"H{h}_pool_vs_nopool_mae"] = cluster_bootstrap_diff(
                m1_h, np_h, "mae"
            )  # type: ignore[index]

        # Cumulative 5-lap and 10-lap stint time
        for ch in (5, 10):
            c_table: dict[str, dict[str, float]] = {}
            print(f"\n--- Cumulative Stint Time (Next {ch} Clean Laps) ---")
            print(
                f"{'Model':24s} {'N':>6s} {'MAE':>7s} {'RMSE':>7s} "
                f"{'CRPS':>7s} {'Cov80':>7s} {'Cov90':>7s}"
            )
            for mname, pts in cum_res.items():
                c_pts = [p for p in pts if p.horizon == ch]
                s = summarize_points(c_pts)
                c_table[mname] = s
                print(
                    f"{mname:24s} {int(s['n']):6d} {s['mae']:7.3f} {s['rmse']:7.3f} "
                    f"{s['crps']:7.3f} {s['cov80']:7.3f} {s['cov90']:7.3f}"
                )
            split_out["cumulative"][f"C{ch}"] = c_table  # type: ignore[index]

        # Subgroup breakdown at H=5 (early stint 2-5 vs mid 6-15 vs late 16+; dry vs wet)
        subgroups = {
            "early_stint_L2_5": lambda p: 2 <= p.stint_lap <= 5,
            "mid_stint_L6_15": lambda p: 6 <= p.stint_lap <= 15,
            "late_stint_L16plus": lambda p: p.stint_lap >= 16,
            "dry_races_only": lambda p: not p.has_rain and p.is_dry_compound,
            "rain_or_wet_races": lambda p: p.has_rain or not p.is_dry_compound,
        }
        for sg_name, pred_fn in subgroups.items():
            sg_tbl: dict[str, dict[str, float]] = {}
            for mname, pts in single_res.items():
                sg_pts = [p for p in pts if p.horizon == 5 and pred_fn(p)]
                sg_tbl[mname] = summarize_points(sg_pts)
            split_out["subgroups"][sg_name] = sg_tbl  # type: ignore[index]

        # Per-race H=5 MAE comparison
        print("\n--- Per-Race H=+5 MAE Breakdown ---")
        race_labels = sorted({p.race_label for p in single_res["M1_HierarchicalPool"]})
        for rl in race_labels:
            row: dict[str, float] = {}
            for mname in single_res:
                rpts = [p for p in single_res[mname] if p.horizon == 5 and p.race_label == rl]
                row[mname] = summarize_points(rpts).get("mae", float("nan"))
            split_out["per_race_h5"][rl] = row  # type: ignore[index]
            print(
                f"  {rl:22s} | B0={row['B0_FuelPersistence']:.3f} | "
                f"B1={row['B1_LocalLinearTrend']:.3f} | "
                f"NoPool={row['M1_NoPool_Ablation']:.3f} | "
                f"M1_Pool={row['M1_HierarchicalPool']:.3f}"
            )

        # Worst 5 individual H=+5 failures for M1_HierarchicalPool
        m1_h5 = [p for p in single_res["M1_HierarchicalPool"] if p.horizon == 5]
        worst = sorted(m1_h5, key=lambda p: abs(p.actual - p.pred_mean), reverse=True)[:5]
        split_out["worst_failures_h5"] = [
            {
                "race": p.race_label,
                "driver": p.driver_code,
                "compound": p.compound,
                "stint_lap": p.stint_lap,
                "actual_s": round(p.actual, 3),
                "pred_s": round(p.pred_mean, 3),
                "err_s": round(p.actual - p.pred_mean, 3),
                "pred_std_s": round(p.pred_std, 3),
            }
            for p in worst
        ]

        report["pace_evaluation"][split_name] = split_out  # type: ignore[index]

    # Experiment B: Undercuts on unseen 2025 + 2026
    print("\n================ EXPERIMENT B: REAL HISTORICAL UNDERCUT BATTLES ================")
    unseen_races = races_by_split["holdout_2025"] + races_by_split["reg_shift_2026"]
    undercut_res = evaluate_undercuts(races_by_split["train_2024"], unseen_races, priors)
    report["undercut_evaluation"] = undercut_res
    print(json.dumps(undercut_res, indent=2))

    # Experiment C: Causal Replay Case Study on an unseen 2025 race
    print("\n================ EXPERIMENT C: REPLAYABLE CASE STUDY (UNSEEN 2025) ================")
    preferred_circuits = ("Sakhir", "Hungaroring", "Catalunya", "Austin")
    case_study_obj = None
    for circ in preferred_circuits:
        match = [r for r in races_by_split["holdout_2025"] if r.spec.circuit == circ]
        if not match:
            continue
        target = _select_case_study_target(match[0])
        if target is not None:
            dn, dec_lap, act_pit, new_comp, win_end = target
            case_study_obj = run_causal_case_study(
                match[0], priors, dn, dec_lap, act_pit, new_comp, win_end
            )
            break

    if case_study_obj is not None:
        report["case_study"] = asdict(case_study_obj)
        ae = case_study_obj.actual_evaluation
        print(
            f"Case Study: {case_study_obj.year} {case_study_obj.circuit} | "
            f"Driver {ae.driver_code} (#{ae.driver_number}) | "
            f"Decision L{ae.decision_lap}, Actual Pit L{ae.actual_pit_lap} "
            f"({ae.stint_compound_before} -> {ae.stint_compound_after})"
        )
        print(
            f"  [SCORED vs ACTUAL] Pre-pit {ae.scored_laps} laps: "
            f"pred={ae.predicted_remaining_pre_pit_time_s:.2f}s "
            f"(±{ae.predicted_remaining_pre_pit_std_s:.2f}s) vs "
            f"actual={ae.actual_remaining_pre_pit_time_s:.2f}s "
            f"(err={ae.actual_pre_pit_error_s:+.2f}s)"
        )
        if (
            ae.predicted_post_pit_5lap_time_s is not None
            and ae.actual_post_pit_5lap_time_s is not None
        ):
            post_err = ae.actual_post_pit_5lap_time_s - ae.predicted_post_pit_5lap_time_s
            print(
                f"  [SCORED vs ACTUAL] Post-pit 5 clean laps (ex-ante from L{ae.decision_lap}): "
                f"pred={ae.predicted_post_pit_5lap_time_s:.2f}s vs "
                f"actual={ae.actual_post_pit_5lap_time_s:.2f}s (err={post_err:+.2f}s)"
            )
        print("  [SIMULATED COUNTERFACTUAL SWEEP — NOT OBSERVED OUTCOMES]:")
        for opt in case_study_obj.counterfactual_sweep:
            print(
                f"    Pit L{opt.candidate_pit_lap:2d} [{opt.label:24s}]: "
                f"E[time]={opt.expected_window_time_s:7.2f}s (sd={opt.std_window_time_s:4.2f}s, "
                f"P10..P90={opt.p10_window_time_s:.1f}..{opt.p90_window_time_s:.1f}s) | "
                f"P(faster)={opt.prob_faster_than_actual_lap:.2f} | "
                f"rejoin_pen={opt.expected_traffic_rejoin_penalty_s:.2f}s"
            )
        print("  Sensitivity:", case_study_obj.sensitivity_notes)

    out_path = out_dir / "evaluation_report.json"
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"\nSaved full machine-readable report to {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
