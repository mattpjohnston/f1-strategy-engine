"""Versioned, Pydantic-validated RaceSnapshot output contract.

Consumed identically by offline evaluation scripts, static portfolio replay bundles
(e.g., mattpjohnston.com), and any future live WebSocket/FastAPI app backend.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

SNAPSHOT_SCHEMA_VERSION = "0.1.0"
TrackStatus = Literal["GREEN", "VSC", "SC", "RED"]


class CarSnapshot(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    driver_number: int = Field(ge=1, le=99)
    driver_code: str = Field(min_length=1, max_length=8)
    team_name: str = Field(min_length=1)
    lap_number: int = Field(ge=0)
    live_position: int = Field(ge=1, le=25)
    pit_corrected_position: int = Field(ge=1, le=25)
    stops_completed: int = Field(ge=0)
    compound: str = Field(min_length=1)
    tyre_age: int = Field(ge=0)
    gap_to_leader_s: float = Field(ge=0.0, allow_inf_nan=False)
    gap_ahead_s: float = Field(ge=0.0, allow_inf_nan=False)
    unserved_penalty_s: float = Field(ge=0.0, allow_inf_nan=False)
    deg_slope_mean: float | None = Field(default=None, allow_inf_nan=False)
    deg_slope_std: float | None = Field(default=None, ge=0.0, allow_inf_nan=False)
    pred_lap_h1_s: float | None = Field(default=None, gt=0.0, allow_inf_nan=False)
    pred_lap_h5_s: float | None = Field(default=None, gt=0.0, allow_inf_nan=False)
    pred_lap_h5_hw80_s: float | None = Field(default=None, ge=0.0, allow_inf_nan=False)
    pit_next_lap_prob: float | None = Field(default=None, ge=0.0, le=1.0, allow_inf_nan=False)
    sim_finish_pos_p50: float | None = Field(default=None, ge=1.0, le=25.0, allow_inf_nan=False)
    sim_finish_pos_p10: float | None = Field(default=None, ge=1.0, le=25.0, allow_inf_nan=False)
    sim_finish_pos_p90: float | None = Field(default=None, ge=1.0, le=25.0, allow_inf_nan=False)


class RaceSnapshot(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    schema_version: str = Field(default=SNAPSHOT_SCHEMA_VERSION, min_length=1)
    session_key: int = Field(ge=1)
    year: int = Field(ge=2018, le=2035)
    circuit: str = Field(min_length=1)
    as_of_ts: float = Field(allow_inf_nan=False)
    leader_lap: int = Field(ge=0)
    total_laps: int = Field(ge=1)
    track_status: TrackStatus
    track_temp: float = Field(ge=-20.0, le=90.0, allow_inf_nan=False)
    rainfall: int = Field(ge=0, le=1)
    sc_hazard_next5: float | None = Field(default=None, ge=0.0, le=1.0, allow_inf_nan=False)
    cars: list[CarSnapshot] = Field(default_factory=list)

    def to_json_str(self) -> str:
        return self.model_dump_json()


def compute_pit_corrected_positions(
    cars: list[tuple[int, int, float, int, float]],
    pit_loss_s: float,
) -> dict[int, int]:
    """Rank cars by virtual race time adjusted for remaining pit stops and penalties.

    Each input tuple is (driver_number, lap_number, finish_ts, stops_completed, unserved_penalty_s).
    Cars with fewer stops than the highest stop count among lead-lap runners receive
    `(target_stops - stops_completed) * pit_loss_s` virtual time, plus any unserved time penalty.
    """
    if not cars:
        return {}
    max_lap = max(c[1] for c in cars)
    lead_lap_stops = [c[3] for c in cars if c[1] >= max_lap - 1]
    target_stops = max(lead_lap_stops) if lead_lap_stops else max(c[3] for c in cars)

    scored: list[tuple[int, float, int]] = []
    for dn, ln, fin_ts, stops, pen_s in cars:
        extra_stops = max(0, target_stops - stops)
        virtual_ts = fin_ts + extra_stops * pit_loss_s + pen_s
        scored.append((-ln, virtual_ts, dn))

    scored.sort(key=lambda x: (x[0], x[1]))
    return {dn: rank for rank, (_, _, dn) in enumerate(scored, start=1)}
