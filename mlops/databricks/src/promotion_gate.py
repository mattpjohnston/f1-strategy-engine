"""Automated out-of-sample MLflow challenger promotion gate for Unity Catalog models."""

from __future__ import annotations

import argparse
import math
from dataclasses import dataclass
from typing import Literal

GateStatus = Literal["promoted", "rejected"]


@dataclass(frozen=True)
class HoldoutMetrics:
    """Strictly causal out-of-sample evaluation metrics across both unseen seasons."""

    model_name: str
    metric_name: str
    unseen_2025: float
    reg_shift_2026: float
    min_improvement_margin: float = 0.0

    def validate_finite(self) -> None:
        """Reject NaN/Inf metric values before promotion decisions."""
        if not (math.isfinite(self.unseen_2025) and math.isfinite(self.reg_shift_2026)):
            msg = f"Non-finite metrics for {self.model_name}: {self}"
            raise ValueError(msg)


@dataclass(frozen=True)
class PromotionDecision:
    """Auditable promotion verdict logged to MLflow & Unity Catalog aliases."""

    challenger_name: str
    champion_name: str
    status: GateStatus
    alias: Literal["@champion", "rejected"]
    delta_2025: float
    delta_2026: float
    reason: str


def evaluate_challenger_gate(
    champion: HoldoutMetrics,
    challenger: HoldoutMetrics,
    lower_is_better: bool = True,
) -> PromotionDecision:
    """Promote challenger only if it beats champion on BOTH 2025 unseen and 2026 reg-shift."""
    champion.validate_finite()
    challenger.validate_finite()

    if champion.metric_name != challenger.metric_name:
        msg = (
            f"Metric mismatch: champion uses {champion.metric_name!r}, "
            f"challenger uses {challenger.metric_name!r}."
        )
        raise ValueError(msg)

    delta_2025 = challenger.unseen_2025 - champion.unseen_2025
    delta_2026 = challenger.reg_shift_2026 - champion.reg_shift_2026

    if lower_is_better:
        beats_2025 = delta_2025 <= -challenger.min_improvement_margin
        beats_2026 = delta_2026 <= -challenger.min_improvement_margin
    else:
        beats_2025 = delta_2025 >= challenger.min_improvement_margin
        beats_2026 = delta_2026 >= challenger.min_improvement_margin

    if beats_2025 and beats_2026:
        return PromotionDecision(
            challenger_name=challenger.model_name,
            champion_name=champion.model_name,
            status="promoted",
            alias="@champion",
            delta_2025=delta_2025,
            delta_2026=delta_2026,
            reason=(
                f"{challenger.model_name} improved {challenger.metric_name} on both 2025 "
                f"({delta_2025:+.4f}) and 2026 ({delta_2026:+.4f}) vs {champion.model_name}."
            ),
        )

    return PromotionDecision(
        challenger_name=challenger.model_name,
        champion_name=champion.model_name,
        status="rejected",
        alias="rejected",
        delta_2025=delta_2025,
        delta_2026=delta_2026,
        reason=(
            f"{challenger.model_name} failed out-of-sample gate on {challenger.metric_name}: "
            f"2025 delta={delta_2025:+.4f}, 2026 delta={delta_2026:+.4f} vs {champion.model_name}."
        ),
    )


def main(argv: list[str] | None = None) -> int:
    """Dry-run CLI demonstrating the ML-1 (promoted) and ML-4 (rejected) gates."""
    parser = argparse.ArgumentParser(description="F1 Unity Catalog challenger gate")
    parser.add_argument("--catalog", default="f1_strategy_lab")
    parser.add_argument("--schema", default="causal_strategy")
    args = parser.parse_args(argv)

    ml1_verdict = evaluate_challenger_gate(
        champion=HoldoutMetrics("M1-v2", "CRPS", unseen_2025=0.475, reg_shift_2026=0.751),
        challenger=HoldoutMetrics("ML-1", "CRPS", unseen_2025=0.443, reg_shift_2026=0.724),
    )
    ml4_verdict = evaluate_challenger_gate(
        champion=HoldoutMetrics("SCB1", "LogLoss", unseen_2025=0.2677, reg_shift_2026=0.2030),
        challenger=HoldoutMetrics(
            "ML-4 GBDT", "LogLoss", unseen_2025=0.3029, reg_shift_2026=0.2349
        ),
    )

    print(f"[{args.catalog}.{args.schema}] {ml1_verdict.status}: {ml1_verdict.reason}")
    print(f"[{args.catalog}.{args.schema}] {ml4_verdict.status}: {ml4_verdict.reason}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
