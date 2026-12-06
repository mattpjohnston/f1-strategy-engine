"""Runner for Spike A (Hybrid Residual GBDT + ACI) and Spike B (Multi-Agent Pit Policy)."""

from __future__ import annotations

import argparse
import json
import sys
from typing import cast

from f1strat.data import RaceData, load_race
from f1strat.evaluate import DEFAULT_DATA_DIR, DEFAULT_OUT_DIR
from f1strat.manifest import RACES, SplitName, discover_cached_races
from f1strat.metrics import HORIZONS, summarize_points
from f1strat.ml_pace import evaluate_hybrid_pace, fit_hybrid_residual_models, summarize_spike_a
from f1strat.ml_pit_policy import run_pit_policy_spike
from f1strat.models import fit_priors

FloatMap = dict[str, float]
NestedFloatMap = dict[str, FloatMap]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run ML-1 pace and ML-2 pit-policy benchmarks.")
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

    print("=== SPIKE A: Hybrid Residual GBDT + Online Adaptive Conformal Inference ===")
    bundle = fit_hybrid_residual_models(races_by_split["train_2024"], priors)
    spike_a_out: dict[str, object] = {}

    for sp_name in ("holdout_2025", "reg_shift_2026"):
        res, overall_aci, race_aci = evaluate_hybrid_pace(races_by_split[sp_name], priors, bundle)
        summary = summarize_spike_a(res, overall_aci)

        special_races: dict[str, NestedFloatMap] = {}
        for rl in ("2025_Silverstone", "2025_Sakhir", "2026_Catalunya", "2026_Madring"):
            if rl not in race_aci:
                continue
            m1_r = [p for p in res["M1_HierarchicalPool"] if p.race_label == rl and p.horizon == 5]
            hyb_r = [p for p in res["Hybrid_ML_RawStd"] if p.race_label == rl and p.horizon == 5]
            special_races[rl] = {
                "M1_H5": summarize_points(m1_r),
                "Hybrid_H5": summarize_points(hyb_r),
                "ACI_H5": {
                    "cov80": race_aci[rl][5].cov80,
                    "cov90": race_aci[rl][5].cov90,
                    "mean_hw80_s": race_aci[rl][5].mean_hw80,
                    "mean_hw90_s": race_aci[rl][5].mean_hw90,
                },
            }

        spike_a_out[sp_name] = {"horizons": summary, "special_races_h5": special_races}

        print(f"\n--- {sp_name.upper()} ---")
        for h in HORIZONS:
            hs = summary[f"H{h}"]
            m1s = hs["M1_HierarchicalPool"]
            hybs = hs["Hybrid_ML_RawStd"]
            acis = hs["Hybrid_ML_OnlineACI"]
            aci_ex = hs["aci_exact"]
            b_mae = hs["boot_hyb_minus_m1_mae"]
            b_crps = hs["boot_aci_minus_m1_crps"]
            print(
                f"H=+{h:2d} | M1: MAE={m1s['mae']:.3f} CRPS={m1s['crps']:.3f} "
                f"Cov80={m1s['cov80']:.3f} Cov90={m1s['cov90']:.3f} | "
                f"Hybrid+ACI: MAE={hybs['mae']:.3f} CRPS={acis['crps']:.3f} "
                f"Cov80={aci_ex['cov80']:.3f} Cov90={aci_ex['cov90']:.3f} | "
                f"dMAE={b_mae['mean_diff']:+.4f} "
                f"[{b_mae['ci95_lo']:+.4f},{b_mae['ci95_hi']:+.4f}] | "
                f"dCRPS={b_crps['mean_diff']:+.4f} "
                f"[{b_crps['ci95_lo']:+.4f},{b_crps['ci95_hi']:+.4f}]"
            )
        for rl, sr in special_races.items():
            m1r = sr["M1_H5"]
            hr = sr["Hybrid_H5"]
            ar = sr["ACI_H5"]
            print(
                f"  [{rl:16s} H=+5] M1 MAE={m1r['mae']:.3f} Cov80={m1r['cov80']:.3f} -> "
                f"Hybrid MAE={hr['mae']:.3f} | ACI Cov80={ar['cov80']:.3f} Cov90={ar['cov90']:.3f}"
            )

    print("\n=== SPIKE B: Multi-Agent Relational Rival Pit-Trigger Hazard ML ===")
    spike_b_out = run_pit_policy_spike(
        races_by_split["train_2024"],
        {
            "holdout_2025": races_by_split["holdout_2025"],
            "reg_shift_2026": races_by_split["reg_shift_2026"],
        },
        priors,
    )
    print(
        f"Train car-laps: {spike_b_out['n_train_car_laps']} "
        f"(pit rate={spike_b_out['train_pit_rate']:.4f})"
    )
    splits_b = cast(dict[str, dict[str, object]], spike_b_out["splits"])
    for sp_name in ("holdout_2025", "reg_shift_2026"):
        sd = splits_b[sp_name]
        print(f"\n--- {sp_name.upper()} ---")
        for mname in ("BaseRate", "PB0_SimpleLogistic", "PM1_OwnCarGBDT", "PM2_MultiAgentGBDT"):
            s = cast(FloatMap, sd[mname])
            print(
                f"  {mname:20s} | N={int(s['n']):5d} | Brier={s['brier']:.4f} "
                f"LogLoss={s['logloss']:.4f} PR-AUC={s['pr_auc']:.4f} "
                f"ROC-AUC={s['roc_auc']:.4f} | Top5% Prec={s['top5pct_precision']:.3f} "
                f"Rec={s['top5pct_recall']:.3f}"
            )
        b_vs_pb0 = cast(FloatMap, sd["boot_pm2_minus_pb0"])
        b_vs_pm1 = cast(FloatMap, sd["boot_pm2_minus_pm1"])
        print(
            f"  PM2 - PB0 LogLoss: {b_vs_pb0['logloss_diff']:+.4f} "
            f"[{b_vs_pb0['logloss_ci95_lo']:+.4f}, {b_vs_pb0['logloss_ci95_hi']:+.4f}] | "
            f"Brier: {b_vs_pb0['brier_diff']:+.4f} "
            f"[{b_vs_pb0['brier_ci95_lo']:+.4f}, {b_vs_pb0['brier_ci95_hi']:+.4f}]"
        )
        print(
            f"  PM2 - PM1 (Relational ablation) LogLoss: {b_vs_pm1['logloss_diff']:+.4f} "
            f"[{b_vs_pm1['logloss_ci95_lo']:+.4f}, {b_vs_pm1['logloss_ci95_hi']:+.4f}]"
        )
        top_f = cast(list[object], sd["top_features_pr_auc_drop"])
        print("  Top features (PR-AUC drop):", top_f[:6])

    tag = "all86" if args.all_cached else "manifest20"
    out_path = out_dir / (
        f"ml_spikes_report_{tag}.json" if args.all_cached else "ml_spikes_report.json"
    )
    out_path.write_text(
        json.dumps({"dataset": tag, "spike_a": spike_a_out, "spike_b": spike_b_out}, indent=2),
        encoding="utf-8",
    )
    print(f"\nSaved ML spike report to {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
