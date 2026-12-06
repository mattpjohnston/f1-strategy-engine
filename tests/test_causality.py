"""Deterministic unit tests and strict anti-leakage causality checks."""

from __future__ import annotations

from dataclasses import replace

import numpy as np

from f1strat.core.types import LapRecord
from f1strat.models.pace_bayes import (
    FuelPersistenceForecaster,
    HierarchicalOnlineForecaster,
    OnlineLocalLinearForecaster,
    PriorParams,
)


def _dummy_priors() -> PriorParams:
    return PriorParams(
        fuel_burn_s_per_lap=0.06,
        dirty_air_amp_s=0.45,
        dirty_air_tau_s=1.6,
        dirty_air_decay_rho=0.80,
        track_temp_coef=0.01,
        obs_var=0.09,
        traffic_obs_var_extra=0.12,
        drift_var_per_lap=0.02,
        between_car_slope_var=0.001,
        forgetting_lambda=0.95,
        global_compound_slope_mean={"SOFT": 0.09, "MEDIUM": 0.06, "HARD": 0.04},
        global_compound_slope_var={"SOFT": 0.002, "MEDIUM": 0.0015, "HARD": 0.001},
        circuit_compound_slope_mean={},
        circuit_compound_slope_var={},
        compound_pace_offset_vs_medium={"SOFT": -0.35, "MEDIUM": 0.0, "HARD": 0.35},
        b0_horizon_std={1: 0.6, 3: 0.8, 5: 1.0, 10: 1.4},
        b1_horizon_std={1: 0.55, 3: 0.75, 5: 0.95, 10: 1.3},
        pit_lane_median_by_circuit={"TestCircuit": 22.0},
        pit_lane_global_median=22.0,
        pit_stop_std=0.8,
        out_lap_penalty_s=1.5,
        out_lap_penalty_std=1.0,
        sc_hazard_per_lap=0.02,
        vsc_hazard_per_lap=0.02,
    )


def _synthetic_race_laps() -> list[LapRecord]:
    laps: list[LapRecord] = []
    # Two cars on MEDIUM: Car 1 (true deg 0.08), Car 2 (true deg 0.08, slightly ahead)
    for ln in range(2, 20):
        for dn, offset in ((2, 0.0), (1, 2.5)):
            t_start = 1000.0 + ln * 90.0 + offset
            dur = 90.0 - 0.06 * ln + 0.08 * (ln - 1) + (0.05 if dn == 1 else 0.0)
            laps.append(
                LapRecord(
                    session_key=1,
                    year=2025,
                    circuit="TestCircuit",
                    driver_number=dn,
                    driver_code=f"D{dn}",
                    team_name="Team",
                    lap_number=ln,
                    start_ts=t_start,
                    finish_ts=t_start + dur,
                    lap_duration=dur,
                    stint_number=1,
                    compound="MEDIUM",
                    stint_lap=ln,
                    tyre_age=ln - 1,
                    is_pit_in=False,
                    is_pit_out=False,
                    is_neutralized=False,
                    is_clean=True,
                    gap_ahead_start=2.5 if dn == 1 else 30.0,
                    gap_ahead_finish=2.5 if dn == 1 else 30.0,
                    track_temp=35.0,
                    air_temp=25.0,
                    rainfall=0,
                    race_position_finish=1 if dn == 2 else 2,
                )
            )
    laps.sort(key=lambda x: (x.finish_ts, x.driver_number))
    return laps


def test_strict_causality_no_future_leakage() -> None:
    """Mutating any laps after cutoff lap must yield bit-identical forecasts at cutoff."""
    priors = _dummy_priors()
    laps_orig = _synthetic_race_laps()
    cutoff_lap = 10
    cutoff_ts = max(lp.finish_ts for lp in laps_orig if lp.lap_number == cutoff_lap)

    laps_mutated = [
        replace(lp, lap_duration=lp.lap_duration + 12.34, track_temp=55.0)
        if lp.finish_ts > cutoff_ts
        else lp
        for lp in laps_orig
    ]

    for cls in (
        lambda: FuelPersistenceForecaster(priors),
        lambda: OnlineLocalLinearForecaster(priors),
        lambda: HierarchicalOnlineForecaster(priors, use_cross_car_pooling=False),
        lambda: HierarchicalOnlineForecaster(priors, use_cross_car_pooling=True),
    ):
        m_orig = cls()
        m_mut = cls()
        m_orig.reset("TestCircuit")
        m_mut.reset("TestCircuit")

        for lp in laps_orig:
            if lp.finish_ts <= cutoff_ts:
                m_orig.observe(lp)
        for lp in laps_mutated:
            if lp.finish_ts <= cutoff_ts:
                m_mut.observe(lp)

        for h in (1, 3, 5, 10):
            f1 = m_orig.predict(1, h)
            f2 = m_mut.predict(1, h)
            assert f1 is not None
            assert f2 is not None
            assert f1.mean == f2.mean
            assert f1.std == f2.std


def test_uncertainty_widens_with_horizon_and_accounts_for_correlation() -> None:
    priors = _dummy_priors()
    laps = _synthetic_race_laps()
    model = HierarchicalOnlineForecaster(priors, use_cross_car_pooling=True)
    model.reset("TestCircuit")
    for lp in laps:
        if lp.lap_number <= 8:
            model.observe(lp)

    f1 = model.predict(1, 1)
    f5 = model.predict(1, 5)
    f10 = model.predict(1, 10)
    assert f1 is not None
    assert f5 is not None
    assert f10 is not None
    assert f1.std < f5.std < f10.std

    # Cumulative 10-lap std must exceed naive independent sum sqrt(10) * sqrt(obs_var)
    c10 = model.predict_cumulative(1, 10)
    assert c10 is not None
    naive_indep_std = float(np.sqrt(10.0 * priors.obs_var))
    assert c10.std > naive_indep_std * 1.5


def test_cross_car_pooling_pulls_slope_toward_field_evidence() -> None:
    priors = _dummy_priors()
    model_pool = HierarchicalOnlineForecaster(priors, use_cross_car_pooling=True)
    model_nopool = HierarchicalOnlineForecaster(priors, use_cross_car_pooling=False)
    model_pool.reset("TestCircuit")
    model_nopool.reset("TestCircuit")

    # Car 2 runs 12 clean laps on HARD with unusually high degradation (0.18 s/lap vs 0.04 prior)
    for ln in range(2, 14):
        lp = LapRecord(
            session_key=1,
            year=2025,
            circuit="TestCircuit",
            driver_number=2,
            driver_code="D2",
            team_name="T",
            lap_number=ln,
            start_ts=1000.0 + ln * 90.0,
            finish_ts=1090.0 + ln * 90.0,
            lap_duration=90.0 - 0.06 * ln + 0.18 * (ln - 1),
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
            air_temp=25.0,
            rainfall=0,
            race_position_finish=1,
        )
        model_pool.observe(lp)
        model_nopool.observe(lp)

    # Car 1 just completes its 2nd lap on HARD -> pooled model should already expect steeper deg!
    for ln in (15, 16):
        lp = LapRecord(
            session_key=1,
            year=2025,
            circuit="TestCircuit",
            driver_number=1,
            driver_code="D1",
            team_name="T",
            lap_number=ln,
            start_ts=1000.0 + ln * 90.0,
            finish_ts=1090.0 + ln * 90.0,
            lap_duration=90.0 - 0.06 * ln + 0.18 * (ln - 15),
            stint_number=2,
            compound="HARD",
            stint_lap=ln - 14,
            tyre_age=ln - 15,
            is_pit_in=False,
            is_pit_out=False,
            is_neutralized=False,
            is_clean=True,
            gap_ahead_start=20.0,
            gap_ahead_finish=20.0,
            track_temp=35.0,
            air_temp=25.0,
            rainfall=0,
            race_position_finish=2,
        )
        model_pool.observe(lp)
        model_nopool.observe(lp)

    p_pool = model_pool.posterior(1)
    p_nopool = model_nopool.posterior(1)
    assert p_pool is not None
    assert p_nopool is not None
    assert p_pool[0][1] > p_nopool[0][1] + 0.04


def test_red_flag_slow_lap_does_not_poison_causal_filter() -> None:
    """Regression test: a 170s restart lap must never poison subsequent 95s green-flag laps."""
    priors = _dummy_priors()
    model = FuelPersistenceForecaster(priors)
    model.reset("Suzuka")

    # Simulate an unflagged 172s red-flag restart lap on Lap 2 followed by normal 96s laps
    slow_lap = LapRecord(
        session_key=1,
        year=2024,
        circuit="Suzuka",
        driver_number=1,
        driver_code="VER",
        team_name="RBR",
        lap_number=2,
        start_ts=1000.0,
        finish_ts=1172.0,
        lap_duration=172.0,
        stint_number=1,
        compound="MEDIUM",
        stint_lap=2,
        tyre_age=1,
        is_pit_in=False,
        is_pit_out=False,
        is_neutralized=False,
        is_clean=False,
        gap_ahead_start=30.0,
        gap_ahead_finish=30.0,
        track_temp=35.0,
        air_temp=22.0,
        rainfall=0,
        race_position_finish=1,
    )
    model.observe(slow_lap)
    normal_lap = replace(
        slow_lap,
        lap_number=3,
        start_ts=1172.0,
        finish_ts=1268.0,
        lap_duration=96.0,
        stint_lap=3,
        tyre_age=2,
        is_clean=True,
    )
    model.observe(normal_lap)
    fc = model.predict(1, 1)
    assert fc is not None
    assert abs(fc.mean - (96.0 - 0.06)) < 1e-6


def test_ml_feature_stream_and_aci_are_strictly_causal() -> None:
    """Mutating future laps after cutoff must not change ML features or ACI widths."""
    from f1strat.models.pace_hybrid import CausalFeatureStream, OnlineACI

    priors = _dummy_priors()
    laps_orig = _synthetic_race_laps()
    cutoff_lap = 10
    cutoff_ts = max(lp.finish_ts for lp in laps_orig if lp.lap_number == cutoff_lap)
    laps_mut = [
        replace(lp, lap_duration=lp.lap_duration + 9.9, track_temp=60.0)
        if lp.finish_ts > cutoff_ts
        else lp
        for lp in laps_orig
    ]

    s1, s2 = CausalFeatureStream(priors), CausalFeatureStream(priors)
    s1.reset("TestCircuit", 50)
    s2.reset("TestCircuit", 50)
    aci1, aci2 = OnlineACI(alpha=0.20), OnlineACI(alpha=0.20)

    target_orig = None
    target_mut = None
    for lp in laps_orig:
        if lp.finish_ts <= cutoff_ts:
            aci1.resolve_if_present(lp)
            s1.observe(lp)
            if lp.driver_number == 1 and lp.lap_number == cutoff_lap:
                target_orig = lp
    for lp in laps_mut:
        if lp.finish_ts <= cutoff_ts:
            aci2.resolve_if_present(lp)
            s2.observe(lp)
            if lp.driver_number == 1 and lp.lap_number == cutoff_lap:
                target_mut = lp

    assert target_orig is not None
    assert target_mut is not None
    b1 = s1.build_features(target_orig, 5)
    b2 = s2.build_features(target_mut, 5)
    assert b1 is not None
    assert b2 is not None
    np.testing.assert_array_equal(b1[0], b2[0])
    assert b1[1] == b2[1]
    assert b1[2] == b2[2]
    assert aci1.q == aci2.q
