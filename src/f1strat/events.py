"""Unified strictly chronological event contract for offline replay and live feeds.

Both historical JSON archives and future live OpenF1 MQTT/WebSocket streams adapt into
this single event stream so the core strategy engine stays 100% I/O-agnostic and causal.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from f1strat.data import LapRecord, PitStopRecord, RaceData
from f1strat.schemas import load_race_control_json, load_weather_json


@dataclass(frozen=True)
class LapEvent:
    event_ts: float
    lap: LapRecord
    kind: Literal["lap"] = "lap"


@dataclass(frozen=True)
class PitEvent:
    event_ts: float
    pit: PitStopRecord
    kind: Literal["pit"] = "pit"


@dataclass(frozen=True)
class WeatherEvent:
    event_ts: float
    track_temp: float
    air_temp: float
    rainfall: int
    wind_speed: float
    kind: Literal["weather"] = "weather"


@dataclass(frozen=True)
class RaceControlEvent:
    event_ts: float
    lap_number: int | None
    category: str
    flag: str
    message: str
    kind: Literal["race_control"] = "race_control"


RaceEvent = LapEvent | PitEvent | WeatherEvent | RaceControlEvent

_KIND_ORDER: dict[str, int] = {
    "race_control": 0,
    "weather": 1,
    "pit": 2,
    "lap": 3,
}


def build_event_stream(race: RaceData, data_dir: Path | None = None) -> list[RaceEvent]:
    """Build a strictly timestamp-ordered stream of all causal race events."""
    events: list[RaceEvent] = [LapEvent(event_ts=lp.finish_ts, lap=lp) for lp in race.laps]
    events.extend(PitEvent(event_ts=p.pit_ts + p.lane_duration, pit=p) for p in race.pits)

    if data_dir is not None:
        rdir = (
            data_dir
            / f"{race.spec.year}_{race.spec.session_key}_{race.spec.circuit.replace(' ', '_')}"
        )
        rc_path = rdir / "race_control.json"
        if rc_path.exists():
            for row in load_race_control_json(rc_path):
                if row.date is None:
                    continue
                events.append(
                    RaceControlEvent(
                        event_ts=row.date.timestamp(),
                        lap_number=row.lap_number,
                        category=row.category or "",
                        flag=row.flag or "",
                        message=row.message or "",
                    )
                )
        w_path = rdir / "weather.json"
        if w_path.exists():
            for w in load_weather_json(w_path):
                if w.date is None:
                    continue
                events.append(
                    WeatherEvent(
                        event_ts=w.date.timestamp(),
                        track_temp=w.track_temperature,
                        air_temp=w.air_temperature,
                        rainfall=w.rainfall,
                        wind_speed=w.wind_speed,
                    )
                )

    events.sort(key=lambda e: (e.event_ts, _KIND_ORDER[e.kind]))
    return events
