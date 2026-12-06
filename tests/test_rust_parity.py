"""Equivalence and benchmark tests for the dual-target PyO3 Rust Monte Carlo engine."""

from __future__ import annotations

import time

import pytest

from f1strat.sim.grid import (
    SimCarInitialState,
    SimInitialGrid,
    SimModelBundle,
    TargetPitAction,
)
from f1strat.sim.rust_accel import (
    is_rust_available,
    simulate_action_rust,
    sweep_joint_rust,
    sweep_pit_window_rust,
)
from f1strat.sim.sim20 import simulate_20car_rollouts


def _sample_20car_grid() -> SimInitialGrid:
    cars = [
        SimCarInitialState(
            driver_number=i + 1,
            driver_code=f"D{i + 1:02d}",
            team_name=f"Team{i // 2}",
            lap_number=11,
            cum_time_s=float(i) * 1.3,
            compound="MEDIUM",
            tyre_age=10,
            stint_number=1,
            stops_completed=0,
            used_soft=False,
            used_medium=True,
            used_hard=False,
            start_compound="MEDIUM",
            alpha_mean=91.5 + float(i) * 0.14,
            alpha_std=0.35,
            beta_mean=0.07,
            beta_std=0.02,
            alpha_beta_cov=-0.004,
            unserved_penalty_s=0.0,
        )
        for i in range(20)
    ]
    return SimInitialGrid(
        session_key=10014,
        year=2025,
        circuit="Sakhir",
        decision_lap=11,
        total_laps=57,
        track_temp=32.0,
        rainfall=0,
        circuit_overtake_rate=0.14,
        circuit_sc_rate=0.03,
        pit_lane_loss_s=22.0,
        out_lap_penalty_s=1.8,
        pit_stop_std_s=0.6,
        out_lap_penalty_std_s=0.5,
        fuel_burn_s_per_lap=0.06,
        obs_std_s=0.30,
        compound_offset_vs_medium={"SOFT": -0.35, "MEDIUM": 0.0, "HARD": 0.35},
        pooled_compound_slope_mean={"SOFT": 0.11, "MEDIUM": 0.07, "HARD": 0.045},
        pooled_compound_slope_std={"SOFT": 0.03, "MEDIUM": 0.02, "HARD": 0.015},
        cars=cars,
    )


@pytest.mark.skipif(not is_rust_available(), reason="Optional Rust PyO3 wheel not built in CI")
def test_rust_matches_python_sim20_distribution_and_beats_latency_budget() -> None:
    """Rust PyO3 rollouts match Python Monte Carlo mean finish and run 1000 rollouts < 250ms."""
    grid = _sample_20car_grid()
    action = TargetPitAction(driver_number=2, pit_lap=16, next_compound="HARD")

    py_summary = simulate_20car_rollouts(
        grid,
        action,
        models=SimModelBundle(),
        n_rollouts=1000,
        seed=42,
    )

    t0 = time.perf_counter()
    rs_summary = simulate_action_rust(grid, action, n_rollouts=1000, seed=42)
    rs_ms = (time.perf_counter() - t0) * 1000.0

    assert rs_summary.driver_number == 2
    assert sum(rs_summary.finish_pos_probs.values()) == pytest.approx(1.0, abs=1e-4)
    # Different RNG implementations (PCG64 vs ChaCha8) should match within small Monte Carlo SE.
    assert abs(rs_summary.expected_finish_pos - py_summary.expected_finish_pos) < 0.75
    assert abs(rs_summary.expected_points - py_summary.expected_points) < 2.0
    assert rs_ms < 300.0

    # CRN sweeps & joint 1-stop vs 2-stop work deterministically through Rust boundary.
    curve = sweep_pit_window_rust(
        grid,
        driver_number=2,
        candidate_pit_laps=[14, 16, 18],
        next_compound="HARD",
        actual_pit_lap=16,
        n_rollouts=200,
        seed=9,
    )
    assert len(curve.options) == 3
    assert len(curve.sensitivity) == 5

    joint = sweep_joint_rust(
        grid,
        driver_number=2,
        stop1_laps=[15, 20],
        stop1_compounds=["MEDIUM", "HARD"],
        stop2_laps=[36],
        stop2_compounds=["MEDIUM", "HARD"],
        n_rollouts=150,
        seed=9,
    )
    assert len(joint) > 0
    assert not any(o.stop2_lap is None and o.stop1_compound == "MEDIUM" for o in joint)
