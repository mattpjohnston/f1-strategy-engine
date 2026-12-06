"""Behavioral tests for Databricks Unity Catalog medallion & MLflow promotion gates."""

import pytest

from mlops.databricks.src.medallion_ingest import (
    MedallionTableNames,
    build_medallion_sql_ddl,
    sanitize_stint_record_json,
)
from mlops.databricks.src.promotion_gate import (
    HoldoutMetrics,
    evaluate_challenger_gate,
)


def test_medallion_stint_sanitization_drops_future_lap_end_leakage() -> None:
    leaked_raw_json = (
        '{"driver_number": 81, "stint_number": 1, "lap_start": 1, '
        '"lap_end": 14, "compound": "SOFT", "tyre_age_at_start": 0}'
    )
    cleaned = sanitize_stint_record_json(leaked_raw_json)
    assert "lap_end" not in cleaned
    assert cleaned["driver_number"] == 81
    assert cleaned["compound"] == "SOFT"

    tables = MedallionTableNames(catalog="f1_strategy_lab", schema="causal_strategy")
    ddl = build_medallion_sql_ddl(tables)
    assert "f1_strategy_lab.causal_strategy.silver_causal_events" in ddl[1]


def test_promotion_gate_promotes_ml1_and_rejects_ml4_regressions() -> None:
    ml1 = evaluate_challenger_gate(
        champion=HoldoutMetrics("M1-v2", "CRPS", unseen_2025=0.475, reg_shift_2026=0.751),
        challenger=HoldoutMetrics("ML-1", "CRPS", unseen_2025=0.443, reg_shift_2026=0.724),
    )
    assert ml1.status == "promoted"
    assert ml1.alias == "@champion"
    assert ml1.delta_2025 == pytest.approx(-0.032, abs=1e-9)
    assert ml1.delta_2026 == pytest.approx(-0.027, abs=1e-9)

    ml4 = evaluate_challenger_gate(
        champion=HoldoutMetrics("SCB1", "LogLoss", unseen_2025=0.2677, reg_shift_2026=0.2030),
        challenger=HoldoutMetrics(
            "ML-4 GBDT", "LogLoss", unseen_2025=0.3029, reg_shift_2026=0.2349
        ),
    )
    assert ml4.status == "rejected"
    assert ml4.alias == "rejected"
    assert ml4.delta_2025 > 0.0
    assert ml4.delta_2026 > 0.0

    with pytest.raises(ValueError, match="Metric mismatch"):
        evaluate_challenger_gate(
            champion=HoldoutMetrics("SCB1", "LogLoss", 0.26, 0.20),
            challenger=HoldoutMetrics("ML-4", "Brier", 0.15, 0.12),
        )
