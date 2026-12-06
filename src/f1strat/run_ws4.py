"""Workstream 4 runner: ML-2 (pit-trigger & compound choice) and ML-4 (dynamic SC/VSC hazard)."""

from __future__ import annotations

import argparse
import json
import sys
from typing import cast

from f1strat.data import RaceData, load_race
from f1strat.evaluate import DEFAULT_DATA_DIR, DEFAULT_OUT_DIR
from f1strat.manifest import RACES, SplitName, discover_cached_races
from f1strat.ml_pit_policy import evaluate_compound_choice_benchmark, run_pit_policy_spike
from f1strat.ml_sc_hazard import evaluate_sc_hazard_benchmark
from f1strat.models import fit_priors

FloatMap = dict[str, float]
NestedFloatMap = dict[str, FloatMap]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run Workstream 4 benchmarks (ML-2 + ML-4).")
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

    print(
        f"Loaded {len(specs)} races "
        f"(train={len(races_by_split['train_2024'])}, "
        f"holdout_2025={len(races_by_split['holdout_2025'])}, "
        f"reg_shift_2026={len(races_by_split['reg_shift_2026'])})",
        flush=True,
    )

    priors = fit_priors(races_by_split["train_2024"])
    eval_splits = {
        "holdout_2025": races_by_split["holdout_2025"],
        "reg_shift_2026": races_by_split["reg_shift_2026"],
    }

    print("\n=== ML-2A: Multi-Agent Rival Pit-Trigger Hazard ===", flush=True)
    pit_report = run_pit_policy_spike(races_by_split["train_2024"], eval_splits, priors)
    pit_splits = cast(dict[str, dict[str, object]], pit_report["splits"])
    print(
        f"Train car-laps={pit_report['n_train_car_laps']} "
        f"(pit rate={cast(float, pit_report['train_pit_rate']):.4f})"
    )
    for sp in ("holdout_2025", "reg_shift_2026"):
        sd = pit_splits[sp]
        print(f"  [{sp}]")
        for m in ("PB0_SimpleLogistic", "PM1_OwnCarGBDT", "PM2_MultiAgentGBDT"):
            s = cast(FloatMap, sd[m])
            print(
                f"    {m:20s} | N={int(s['n']):5d} | Brier={s['brier']:.4f} "
                f"LogLoss={s['logloss']:.4f} PR-AUC={s['pr_auc']:.4f} "
                f"ROC-AUC={s['roc_auc']:.4f} | Top5% P={s['top5pct_precision']:.3f} "
                f"R={s['top5pct_recall']:.3f}"
            )
        b_pb0 = cast(FloatMap, sd["boot_pm2_minus_pb0"])
        b_pm1 = cast(FloatMap, sd["boot_pm2_minus_pm1"])
        print(
            f"    PM2 - PB0 LogLoss: {b_pb0['logloss_diff']:+.4f} "
            f"[{b_pb0['logloss_ci95_lo']:+.4f}, {b_pb0['logloss_ci95_hi']:+.4f}]"
        )
        print(
            f"    PM2 - PM1 (Relational) LogLoss: {b_pm1['logloss_diff']:+.4f} "
            f"[{b_pm1['logloss_ci95_lo']:+.4f}, {b_pm1['logloss_ci95_hi']:+.4f}] | "
            f"Brier: {b_pm1['brier_diff']:+.4f} "
            f"[{b_pm1['brier_ci95_lo']:+.4f}, {b_pm1['brier_ci95_hi']:+.4f}]"
        )

    print("\n=== ML-2B: Conditional Dry Next-Compound Choice ===", flush=True)
    comp_report = evaluate_compound_choice_benchmark(
        races_by_split["train_2024"], eval_splits, priors
    )
    comp_splits = cast(dict[str, dict[str, object]], comp_report["splits"])
    print(f"Train dry pits={comp_report['n_train_dry_pits']}")
    for sp in ("holdout_2025", "reg_shift_2026"):
        sd = comp_splits[sp]
        print(f"  [{sp}]")
        for m in (
            "BaseRate",
            "CB0_CompoundRuleLogistic",
            "CM1_CompoundGBDT",
            "CM1_CompoundGBDT_RuleEnforced",
        ):
            s = cast(FloatMap, sd[m])
            print(
                f"    {m:30s} | N={int(s['n']):4d} | LogLoss={s['logloss']:.4f} "
                f"Brier={s['brier']:.4f} Top1={s['top1_accuracy']:.3f}"
            )
        b_cm1 = cast(FloatMap, sd["boot_cm1_minus_cb0"])
        b_rule = cast(FloatMap, sd["boot_cm1_rule_minus_cb0"])
        print(
            f"    CM1 - CB0 LogLoss:              {b_cm1['logloss_diff']:+.4f} "
            f"[{b_cm1['logloss_ci95_lo']:+.4f}, {b_cm1['logloss_ci95_hi']:+.4f}] | "
            f"Brier: {b_cm1['brier_diff']:+.4f} "
            f"[{b_cm1['brier_ci95_lo']:+.4f}, {b_cm1['brier_ci95_hi']:+.4f}]"
        )
        print(
            f"    CM1_RuleEnforced - CB0 LogLoss: {b_rule['logloss_diff']:+.4f} "
            f"[{b_rule['logloss_ci95_lo']:+.4f}, {b_rule['logloss_ci95_hi']:+.4f}]"
        )

    print("\n=== ML-4: Dynamic Safety Car / VSC Hazard (Next 5 Green Laps) ===", flush=True)
    _, sc_report = evaluate_sc_hazard_benchmark(
        races_by_split["train_2024"], eval_splits, data_dir=data_dir, horizon=5
    )
    sc_splits = cast(dict[str, dict[str, object]], sc_report["splits"])
    print(
        f"Train green laps={sc_report['n_train_laps']} "
        f"(pos rate={cast(float, sc_report['train_pos_rate']):.4f})"
    )
    for sp in ("holdout_2025", "reg_shift_2026"):
        sd = sc_splits[sp]
        print(f"  [{sp}]")
        s_models = cast(NestedFloatMap, sd["models"])
        for m in ("SCB0_ConstantRate", "SCB1_SimpleLogistic", "SCM1_DynamicHazardGBDT"):
            s = s_models[m]
            print(
                f"    {m:24s} | N={int(s['n']):4d} | Pos={s['pos_rate']:.3f} | "
                f"Brier={s['brier']:.4f} LogLoss={s['logloss']:.4f} "
                f"PR-AUC={s['pr_auc']:.4f} ROC-AUC={s['roc_auc']:.4f}"
            )
        b_l0 = cast(FloatMap, sd["boot_scb1_minus_scb0"])
        b0 = cast(FloatMap, sd["boot_scm1_minus_scb0"])
        b1 = cast(FloatMap, sd["boot_scm1_minus_scb1"])
        print(
            f"    SCB1 - SCB0 LogLoss: {b_l0['logloss_diff']:+.4f} "
            f"[{b_l0['logloss_ci95_lo']:+.4f}, {b_l0['logloss_ci95_hi']:+.4f}] | "
            f"Brier: {b_l0['brier_diff']:+.4f} "
            f"[{b_l0['brier_ci95_lo']:+.4f}, {b_l0['brier_ci95_hi']:+.4f}]"
        )
        print(
            f"    SCM1 - SCB0 LogLoss: {b0['logloss_diff']:+.4f} "
            f"[{b0['logloss_ci95_lo']:+.4f}, {b0['logloss_ci95_hi']:+.4f}] | "
            f"Brier: {b0['brier_diff']:+.4f} "
            f"[{b0['brier_ci95_lo']:+.4f}, {b0['brier_ci95_hi']:+.4f}]"
        )
        print(
            f"    SCM1 - SCB1 LogLoss: {b1['logloss_diff']:+.4f} "
            f"[{b1['logloss_ci95_lo']:+.4f}, {b1['logloss_ci95_hi']:+.4f}]"
        )

    tag = "all86" if args.all_cached else "manifest20"
    out_path = out_dir / f"ws4_report_{tag}.json"
    out_path.write_text(
        json.dumps(
            {
                "dataset": tag,
                "n_races": {k: len(v) for k, v in races_by_split.items()},
                "ml2_pit_trigger": pit_report,
                "ml2_compound_choice": comp_report,
                "ml4_sc_hazard": sc_report,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"\nSaved Workstream 4 report to {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
