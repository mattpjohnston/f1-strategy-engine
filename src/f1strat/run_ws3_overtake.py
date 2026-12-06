"""Workstream 3 runner: Overtaking probability and blocked-lap traffic-delay evaluation."""

from __future__ import annotations

import argparse
import json
import sys
from typing import cast

from f1strat.data import RaceData, load_race
from f1strat.evaluate import DEFAULT_DATA_DIR, DEFAULT_OUT_DIR
from f1strat.manifest import RACES, SplitName, discover_cached_races
from f1strat.ml_overtake import evaluate_overtake_benchmark
from f1strat.models import fit_priors

FloatMap = dict[str, float]
NestedFloatMap = dict[str, FloatMap]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run Workstream 3 overtake & traffic-delay ML.")
    parser.add_argument(
        "--all-cached",
        action="store_true",
        help="Evaluate on all complete locally cached 2023-2026 races instead of 20-race manifest.",
    )
    args = parser.parse_args(argv)

    data_dir = DEFAULT_DATA_DIR
    out_dir = DEFAULT_OUT_DIR
    out_dir.mkdir(parents=True, exist_ok=True)

    specs = discover_cached_races(data_dir, require_pits=True) if args.all_cached else list(RACES)
    races_by_split: dict[SplitName, list[RaceData]] = {
        "train_2024": [],
        "holdout_2025": [],
        "reg_shift_2026": [],
    }
    for spec in specs:
        races_by_split[spec.split].append(load_race(spec, data_dir))

    priors = fit_priors(races_by_split["train_2024"])

    print("=== WORKSTREAM 3: Causal Overtaking & Traffic-Delay ML ===")
    _, report = evaluate_overtake_benchmark(
        train_races=races_by_split["train_2024"],
        eval_splits={
            "holdout_2025": races_by_split["holdout_2025"],
            "reg_shift_2026": races_by_split["reg_shift_2026"],
        },
        priors=priors,
    )

    n_train = cast(int, report["n_train_battles"])
    n_blk = cast(int, report["n_train_blocked"])
    tr_rate = cast(float, report["train_pass_rate"])
    tr_delay = cast(float, report["train_blocked_delay_mean_s"])
    print(
        f"Train battles: {n_train} (pass rate={tr_rate:.4f}) | "
        f"Blocked laps: {n_blk} (clipped mean delay={tr_delay:+.3f}s)"
    )

    circ_rates = cast(FloatMap, report["circuit_overtake_rates"])
    rate_str = ", ".join(f"{k}={v:.3f}" for k, v in sorted(circ_rates.items()))
    print(f"Empirical-Bayes circuit pass rates (train_2024): {rate_str}")

    splits = cast(dict[str, dict[str, object]], report["splits"])
    for sp_name in ("holdout_2025", "reg_shift_2026"):
        sd = splits[sp_name]
        print(f"\n--- {sp_name.upper()} ---")

        print("  [Pass Probability Models]")
        pass_models = cast(NestedFloatMap, sd["pass_models"])
        for mname in ("BaseRate", "OB0_SimpleLogistic", "OM1_OvertakeGBDT"):
            s = pass_models[mname]
            print(
                f"    {mname:22s} | N={int(s['n']):4d} | Pos={s['pos_rate']:.3f} | "
                f"Brier={s['brier']:.4f} LogLoss={s['logloss']:.4f} "
                f"PR-AUC={s['pr_auc']:.4f} ROC-AUC={s['roc_auc']:.4f}"
            )
        b_pass = cast(FloatMap, sd["boot_om1_minus_ob0"])
        print(
            f"    OM1 - OB0 (pair-clustered 95% CI, {int(b_pass['n_clusters'])} pairs): "
            f"LogLoss={b_pass['logloss_diff']:+.4f} "
            f"[{b_pass['logloss_ci95_lo']:+.4f}, {b_pass['logloss_ci95_hi']:+.4f}] | "
            f"Brier={b_pass['brier_diff']:+.4f} "
            f"[{b_pass['brier_ci95_lo']:+.4f}, {b_pass['brier_ci95_hi']:+.4f}]"
        )
        pass_imp = cast(list[dict[str, object]], sd["pass_permutation_importance"])
        top_pass_str = ", ".join(f"{row['feature']}={row['pr_auc_drop']}" for row in pass_imp[:6])
        print(f"    Top pass features (PR-AUC drop): {top_pass_str}")

        print("  [Blocked-Lap Traffic Delay Models (unclipped eval)]")
        delay_models = cast(NestedFloatMap, sd["delay_models"])
        for mname in ("MeanDelay", "DB0_LinearDelay", "DM1_TrafficDelayGBDT"):
            s = delay_models[mname]
            print(
                f"    {mname:22s} | N={int(s['n']):4d} | "
                f"ActualMean={s['mean_actual_delay_s']:+.3f}s | "
                f"MAE={s['mae']:.4f}s RMSE={s['rmse']:.4f}s"
            )
        b_delay = cast(FloatMap, sd["boot_dm1_minus_db0"])
        print(
            f"    DM1 - DB0 (pair-clustered 95% CI, {int(b_delay['n_clusters'])} pairs): "
            f"MAE={b_delay['mae_diff']:+.4f}s "
            f"[{b_delay['mae_ci95_lo']:+.4f}, {b_delay['mae_ci95_hi']:+.4f}] | "
            f"RMSE={b_delay['rmse_diff']:+.4f}s "
            f"[{b_delay['rmse_ci95_lo']:+.4f}, {b_delay['rmse_ci95_hi']:+.4f}]"
        )
        delay_imp = cast(list[dict[str, object]], sd["delay_permutation_importance"])
        top_delay_str = ", ".join(
            f"{row['feature']}={row['mae_increase_s']}" for row in delay_imp[:6]
        )
        print(f"    Top delay features (MAE increase s): {top_delay_str}")

    tag = "all86" if args.all_cached else "manifest20"
    out_path = out_dir / (
        f"ws3_overtake_report_{tag}.json" if args.all_cached else "ws3_overtake_report.json"
    )
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"\nSaved Workstream 3 overtake report to {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
