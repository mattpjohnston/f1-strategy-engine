"""Workstream 1 tests: event stream, RaceSnapshot, causal penalty parser, and practice priors."""

from __future__ import annotations

from pathlib import Path

import pytest

from f1strat.core.events import LapEvent, RaceControlEvent
from f1strat.core.penalties import CausalPenaltyTracker
from f1strat.core.snapshot import compute_pit_corrected_positions
from f1strat.ingest.loader import build_event_stream, load_race
from f1strat.ingest.manifest import RACES

DATA_DIR = Path(__file__).resolve().parents[1] / "data"


@pytest.mark.skipif(
    not (DATA_DIR / "2025_10014_Sakhir" / "laps.json").exists(),
    reason="Local OpenF1 snapshot cache not present in CI",
)
def test_bahrain_2025_norris_penalty_detected_causally_before_pit() -> None:
    """Real regression check: NOR (#4) 5s penalty is active before L10 pit and clears after pit."""
    spec = next(r for r in RACES if r.session_key == 10014)
    race = load_race(spec, DATA_DIR)
    stream = build_event_stream(race, DATA_DIR)

    # Verify strict chronological ordering
    for i in range(len(stream) - 1):
        assert stream[i].event_ts <= stream[i + 1].event_ts

    tracker = CausalPenaltyTracker()
    nor_l9_pen: float | None = None
    nor_l12_pen: float | None = None
    nor_l20_pen: float | None = None

    for ev in stream:
        tracker.observe(ev)
        if isinstance(ev, LapEvent) and ev.lap.driver_number == 4:
            if ev.lap.lap_number == 9:
                nor_l9_pen = tracker.unserved_seconds(4)
            elif ev.lap.lap_number == 12:
                nor_l12_pen = tracker.unserved_seconds(4)
            elif ev.lap.lap_number == 20:
                nor_l20_pen = tracker.unserved_seconds(4)

    # Announced on L7 -> MUST be 5.0s by L9 (before NOR pits on L10)
    assert nor_l9_pen == 5.0
    # Served during L10 pit stop -> MUST be cleared by L12
    assert nor_l12_pen == 0.0
    # FIA "PENALTY SERVED" message on L18 must NOT re-add a penalty
    assert nor_l20_pen == 0.0


def test_penalty_parser_ignores_noted_and_under_investigation() -> None:
    tracker = CausalPenaltyTracker()
    tracker.observe(
        RaceControlEvent(
            event_ts=100.0,
            lap_number=5,
            category="Other",
            flag="",
            message="PIT LANE INCIDENT INVOLVING CAR 3 (RIC) NOTED - FAILING TO SERVE TIME PENALTY",
        )
    )
    tracker.observe(
        RaceControlEvent(
            event_ts=110.0,
            lap_number=5,
            category="Other",
            flag="",
            message="FIA STEWARDS: UNDER INVESTIGATION - 5 SECOND TIME PENALTY FOR CAR 3 (RIC)",
        )
    )
    assert tracker.unserved_seconds(3) == 0.0

    tracker.observe(
        RaceControlEvent(
            event_ts=120.0,
            lap_number=6,
            category="Other",
            flag="",
            message="FIA STEWARDS: 10 SECOND TIME PENALTY FOR CAR 3 (RIC) - CAUSING A COLLISION",
        )
    )
    assert tracker.unserved_seconds(3) == 10.0


def test_pit_corrected_positions_accounts_for_stops_and_penalties() -> None:
    # Car 1 leads on track (0 stops, 0s penalty) at t=1000
    # Car 2 is 15s behind on track (1 stop already done, 0s penalty) at t=1015
    # Car 3 is 12s behind on track (1 stop done, 5s unserved penalty -> virtual 1017)
    # With pit_loss_s = 22s: Car 1 virtual=1022, Car 2 virtual=1015, Car 3 virtual=1017
    ranks = compute_pit_corrected_positions(
        [
            (1, 20, 1000.0, 0, 0.0),
            (2, 20, 1015.0, 1, 0.0),
            (3, 20, 1012.0, 1, 5.0),
        ],
        pit_loss_s=22.0,
    )
    assert ranks == {2: 1, 3: 2, 1: 3}


def test_penalty_tracker_handles_drive_through_lifecycle() -> None:
    """Drive-through penalties are tracked without adding box seconds and clear when served."""
    tracker = CausalPenaltyTracker()
    tracker.observe(
        RaceControlEvent(
            event_ts=500.0,
            lap_number=32,
            category="Other",
            flag="",
            message=(
                "FIA STEWARDS: DRIVE THROUGH PENALTY FOR CAR 63 (RUS) - "
                "LEAVING THE TRACK AND GAINING AN ADVANTAGE"
            ),
        )
    )
    assert tracker.has_unserved_drive_through(63) is True
    assert tracker.unserved_seconds(63) == 0.0
    assert len(tracker.active_penalties(63)) == 1
    assert tracker.active_penalties(63)[0].kind == "DRIVE_THROUGH"

    tracker.observe(
        RaceControlEvent(
            event_ts=700.0,
            lap_number=35,
            category="Other",
            flag="",
            message=(
                "FIA STEWARDS: PENALTY SERVED - DRIVE THROUGH PENALTY FOR CAR 63 (RUS) - "
                "LEAVING THE TRACK AND GAINING AN ADVANTAGE"
            ),
        )
    )
    assert tracker.has_unserved_drive_through(63) is False
    assert tracker.active_penalties(63) == ()
