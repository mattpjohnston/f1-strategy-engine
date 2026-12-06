"""Bayesian team-clustered pace pooling and delayed-feedback Online ACI tests."""

from __future__ import annotations

from pathlib import Path

import pytest

from f1strat.core.types import LapRecord
from f1strat.ingest.loader import load_race
from f1strat.ingest.manifest import RACES
from f1strat.models.pace_bayes import HierarchicalOnlineForecaster, fit_priors
from f1strat.models.pace_hybrid import OnlineACI

DATA_DIR = Path(__file__).resolve().parents[1] / "data"


@pytest.mark.skipif(
    not (DATA_DIR / "2024_9472_Sakhir" / "laps.json").exists(),
    reason="Local OpenF1 snapshot cache not present in CI",
)
def test_team_clustered_pooling_weights_teammate_above_other_teams() -> None:
    """Teammate slope evidence must pull target car more strongly than an unrelated team."""
    train_races = [load_race(r, DATA_DIR) for r in RACES if r.session_key == 9472]
    priors = fit_priors(train_races)

    m_team = HierarchicalOnlineForecaster(priors, pooling_mode="team_adaptive")
    m_team.reset("TestCircuit")

    for ln in range(2, 12):
        for dn, team, true_deg in ((4, "McLaren", 0.02), (20, "Haas", 0.20)):
            lp = LapRecord(
                session_key=1,
                year=2025,
                circuit="TestCircuit",
                driver_number=dn,
                driver_code=f"D{dn}",
                team_name=team,
                lap_number=ln,
                start_ts=1000.0 + ln * 90.0,
                finish_ts=1090.0 + ln * 90.0,
                lap_duration=92.0 - priors.fuel_burn_s_per_lap * ln + true_deg * (ln - 1),
                stint_number=1,
                compound="HARD",
                stint_lap=ln,
                tyre_age=ln - 1,
                is_pit_in=False,
                is_pit_out=False,
                is_neutralized=False,
                is_clean=True,
                gap_ahead_start=20.0,
                gap_ahead_finish=20.0,
                track_temp=35.0,
                air_temp=22.0,
                rainfall=0,
                race_position_finish=1 if dn == 4 else 2,
            )
            m_team.observe(lp)

    mcl_slope, _ = m_team._pooled_compound_prior("HARD", (81, 1), team_name="McLaren")
    haas_slope, _ = m_team._pooled_compound_prior("HARD", (27, 1), team_name="Haas")
    assert mcl_slope < haas_slope - 0.03


def test_delayed_feedback_aci_scales_step_inversely_with_horizon() -> None:
    aci1 = OnlineACI(alpha=0.20, step_size=0.04, horizon=1)
    aci10 = OnlineACI(alpha=0.20, step_size=0.04, horizon=10)
    assert abs(aci1.step_size - 0.04) < 1e-9
    assert abs(aci10.step_size - 0.004) < 1e-9


def test_aci_wet_regime_adapts_faster_symmetrically_without_changing_dry() -> None:
    """Wet laps scale ACI step by wet_step_mult while dry laps keep base step_size."""
    aci_dry = OnlineACI(alpha=0.20, step_size=0.04, horizon=5, wet_step_mult=3.0)
    aci_wet = OnlineACI(alpha=0.20, step_size=0.04, horizon=5, wet_step_mult=3.0)
    q0 = aci_dry.q

    aci_dry.register(1, 10, 90.0, 0.5)
    aci_wet.register(1, 10, 90.0, 0.5)

    def _lap(rainfall: int, compound: str, lap_duration: float) -> LapRecord:
        return LapRecord(
            session_key=1,
            year=2025,
            circuit="TestCircuit",
            driver_number=1,
            driver_code="DRV",
            team_name="TeamA",
            lap_number=10,
            start_ts=1000.0,
            finish_ts=1000.0 + lap_duration,
            lap_duration=lap_duration,
            stint_number=1,
            compound=compound,
            stint_lap=10,
            tyre_age=9,
            is_pit_in=False,
            is_pit_out=False,
            is_neutralized=False,
            is_clean=True,
            gap_ahead_start=20.0,
            gap_ahead_finish=20.0,
            track_temp=22.0,
            air_temp=18.0,
            rainfall=rainfall,
            race_position_finish=1,
        )

    aci_dry.resolve_if_present(_lap(rainfall=0, compound="MEDIUM", lap_duration=94.0))
    aci_wet.resolve_if_present(_lap(rainfall=1, compound="INTERMEDIATE", lap_duration=94.0))
    assert (aci_dry.q - q0) == pytest.approx(aci_dry.step_size * 0.80)
    assert (aci_wet.q - q0) == pytest.approx(aci_wet.step_size * 3.0 * 0.80)
