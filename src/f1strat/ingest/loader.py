"""Typed race data loader and strictly causal lap timeline builder."""

from __future__ import annotations

import bisect
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import numpy as np

from f1strat.core.events import (
    EVENT_KIND_ORDER,
    LapEvent,
    PitEvent,
    RaceControlEvent,
    RaceEvent,
    WeatherEvent,
)
from f1strat.core.types import (
    LapRecord,
    NeutralizedInterval,
    PitStopRecord,
    RaceData,
    RaceSpec,
)
from f1strat.ingest.schemas import (
    RawLapPayload,
    RawPitPayload,
    RawRaceControlPayload,
    RawStintPayload,
    load_drivers_json,
    load_laps_json,
    load_pits_json,
    load_race_control_json,
    load_stints_json,
    load_weather_json,
)


@dataclass(frozen=True)
class _PrelimLap:
    driver_number: int
    lap_number: int
    start_ts: float
    finish_ts: float
    lap_duration: float
    is_pit_out: bool
    duration_s1: float | None
    duration_s2: float | None
    duration_s3: float | None
    i1_speed: float | None
    i2_speed: float | None
    st_speed: float | None


def _race_dir(spec: RaceSpec, data_dir: Path) -> Path:
    return data_dir / f"{spec.year}_{spec.session_key}_{spec.circuit.replace(' ', '_')}"


def _extract_neutralized_intervals(
    race_control: list[RawRaceControlPayload],
    session_end_ts: float,
) -> list[NeutralizedInterval]:
    events: list[tuple[float, str]] = []
    for row in race_control:
        if row.date is not None and row.message is not None and row.message != "":
            events.append((row.date.timestamp(), row.message.upper()))
    events.sort(key=lambda x: x[0])

    intervals: list[NeutralizedInterval] = []
    active_kind: Literal["SC", "VSC", "RED"] | None = None
    active_start: float | None = None

    for ts, msg in events:
        if "RED FLAG" in msg and active_kind != "RED":
            if active_kind is not None and active_start is not None:
                intervals.append(NeutralizedInterval(active_kind, active_start, ts))
            active_kind = "RED"
            active_start = ts
        elif "VIRTUAL SAFETY CAR DEPLOYED" in msg and active_kind is None:
            active_kind = "VSC"
            active_start = ts
        elif "SAFETY CAR DEPLOYED" in msg and "VIRTUAL" not in msg and active_kind in (None, "VSC"):
            if active_kind == "VSC" and active_start is not None:
                intervals.append(NeutralizedInterval("VSC", active_start, ts))
            active_kind = "SC"
            active_start = ts
        elif (
            active_kind == "VSC"
            and active_start is not None
            and ("VIRTUAL SAFETY CAR ENDING" in msg or "TRACK CLEAR" in msg or "GREEN LIGHT" in msg)
        ):
            intervals.append(NeutralizedInterval("VSC", active_start, ts + 20.0))
            active_kind = None
            active_start = None
        elif (
            active_kind == "SC"
            and active_start is not None
            and ("SAFETY CAR IN THIS LAP" in msg or "TRACK CLEAR" in msg)
        ):
            intervals.append(NeutralizedInterval("SC", active_start, ts + 110.0))
            active_kind = None
            active_start = None
        elif (
            active_kind == "RED"
            and active_start is not None
            and (
                "GREEN LIGHT" in msg
                or "RACE WILL RESUME" in msg
                or "STANDING START" in msg
                or "ROLLING START" in msg
            )
        ):
            intervals.append(NeutralizedInterval("RED", active_start, ts + 15.0))
            active_kind = None
            active_start = None

    if active_kind is not None and active_start is not None:
        intervals.append(NeutralizedInterval(active_kind, active_start, session_end_ts))

    return intervals


def _overlaps_neutralized(
    start_ts: float,
    finish_ts: float,
    intervals: list[NeutralizedInterval],
) -> bool:
    return any(start_ts <= iv.end_ts and finish_ts >= iv.start_ts for iv in intervals)


def load_race(spec: RaceSpec, data_dir: Path) -> RaceData:
    rdir = _race_dir(spec, data_dir)
    raw_laps = load_laps_json(rdir / "laps.json")
    raw_stints = load_stints_json(rdir / "stints.json")
    raw_pits = load_pits_json(rdir / "pit.json")
    raw_rc = load_race_control_json(rdir / "race_control.json")
    raw_weather = load_weather_json(rdir / "weather.json")
    raw_drivers = load_drivers_json(rdir / "drivers.json")

    driver_meta: dict[int, tuple[str, str]] = {
        d.driver_number: (d.name_acronym or str(d.driver_number), d.team_name or "Unknown")
        for d in raw_drivers
    }

    stints_by_driver: dict[int, list[RawStintPayload]] = {}
    for s in raw_stints:
        stints_by_driver.setdefault(s.driver_number, []).append(s)
    for stints in stints_by_driver.values():
        stints.sort(key=lambda x: x.stint_number)

    pit_by_driver_lap: dict[tuple[int, int], RawPitPayload] = {
        (p.driver_number, p.lap_number): p for p in raw_pits
    }

    weather_pairs: list[tuple[float, tuple[float, float, int]]] = [
        (w.date.timestamp(), (w.track_temperature, w.air_temperature, w.rainfall))
        for w in raw_weather
        if w.date is not None
    ]
    weather_pairs.sort(key=lambda item: item[0])
    weather_ts = [item[0] for item in weather_pairs]
    weather_rows = [item[1] for item in weather_pairs]

    def lookup_weather(ts: float) -> tuple[float, float, int]:
        if not weather_ts:
            return (30.0, 22.0, 0)
        idx = bisect.bisect_right(weather_ts, ts) - 1
        return weather_rows[max(0, idx)]

    laps_by_driver: dict[int, list[RawLapPayload]] = {}
    for row in raw_laps:
        laps_by_driver.setdefault(row.driver_number, []).append(row)
    for drows in laps_by_driver.values():
        drows.sort(key=lambda r: r.lap_number)

    prelim: list[_PrelimLap] = []
    max_finish_ts = 0.0
    max_lap = 0

    for dn, drows in laps_by_driver.items():
        starts = {r.lap_number: r.date_start.timestamp() for r in drows if r.date_start is not None}
        for r in drows:
            if r.lap_duration is None or r.lap_duration <= 30.0 or r.lap_duration > 600.0:
                continue
            st = starts.get(r.lap_number)
            if st is None and (r.lap_number + 1) in starts:
                st = starts[r.lap_number + 1] - r.lap_duration
            if st is None:
                continue
            fin = st + r.lap_duration
            max_finish_ts = max(max_finish_ts, fin)
            max_lap = max(max_lap, r.lap_number)
            prelim.append(
                _PrelimLap(
                    driver_number=dn,
                    lap_number=r.lap_number,
                    start_ts=st,
                    finish_ts=fin,
                    lap_duration=r.lap_duration,
                    is_pit_out=r.is_pit_out_lap,
                    duration_s1=r.duration_sector_1,
                    duration_s2=r.duration_sector_2,
                    duration_s3=r.duration_sector_3,
                    i1_speed=r.i1_speed,
                    i2_speed=r.i2_speed,
                    st_speed=r.st_speed,
                )
            )

    neutralized = _extract_neutralized_intervals(raw_rc, max_finish_ts + 1.0)

    crossings = sorted((r.finish_ts, r.driver_number, r.lap_number) for r in prelim)
    crossing_ts = [c[0] for c in crossings]

    def gap_to_car_ahead(ts: float, driver_number: int) -> float:
        idx = bisect.bisect_left(crossing_ts, ts) - 1
        while idx >= 0:
            c_ts, c_dn, _ = crossings[idx]
            if c_dn != driver_number:
                return float(min(max(ts - c_ts, 0.0), 30.0))
            idx -= 1
        return 30.0

    lap_finish_order: dict[int, list[tuple[float, int]]] = {}
    for r in prelim:
        lap_finish_order.setdefault(r.lap_number, []).append((r.finish_ts, r.driver_number))
    lap_pos: dict[tuple[int, int], int] = {}
    for ln, entries in lap_finish_order.items():
        entries.sort(key=lambda x: x[0])
        for pos, (_, dn) in enumerate(entries, start=1):
            lap_pos[(dn, ln)] = pos

    def lookup_stint(dn: int, ln: int) -> tuple[int, str, int, int]:
        chosen: RawStintPayload | None = None
        for s in stints_by_driver.get(dn, []):
            if (s.lap_start or 1) <= ln:
                chosen = s
            else:
                break
        if chosen is None:
            return (1, "UNKNOWN", ln, ln - 1)
        s_start = chosen.lap_start or 1
        age0 = chosen.tyre_age_at_start or 0
        comp = (chosen.compound or "UNKNOWN").upper()
        return (chosen.stint_number, comp, max(1, ln - s_start + 1), max(0, age0 + ln - s_start))

    prelim_clean_durs = [
        r.lap_duration
        for r in prelim
        if r.lap_number > 1
        and (r.driver_number, r.lap_number) not in pit_by_driver_lap
        and not (r.is_pit_out or ((r.driver_number, r.lap_number - 1) in pit_by_driver_lap))
        and not _overlaps_neutralized(r.start_ts, r.finish_ts, neutralized)
    ]
    median_clean = float(np.median(prelim_clean_durs)) if prelim_clean_durs else 90.0

    lap_records: list[LapRecord] = []
    has_rain = False
    for r in prelim:
        code, team = driver_meta.get(r.driver_number, (str(r.driver_number), "Unknown"))
        stint_num, comp, stint_lap, tyre_age = lookup_stint(r.driver_number, r.lap_number)
        is_pit_in = (r.driver_number, r.lap_number) in pit_by_driver_lap
        is_pit_out = r.is_pit_out or (stint_num > 1 and stint_lap == 1)
        is_neut = _overlaps_neutralized(r.start_ts, r.finish_ts, neutralized)
        t_temp, a_temp, rain = lookup_weather(r.finish_ts)
        if rain > 0 or comp in ("INTERMEDIATE", "WET"):
            has_rain = True
        is_clean = (
            r.lap_number > 1
            and not is_pit_in
            and not is_pit_out
            and not is_neut
            and r.lap_duration <= median_clean * 1.12
        )
        lap_records.append(
            LapRecord(
                session_key=spec.session_key,
                year=spec.year,
                circuit=spec.circuit,
                driver_number=r.driver_number,
                driver_code=code,
                team_name=team,
                lap_number=r.lap_number,
                start_ts=r.start_ts,
                finish_ts=r.finish_ts,
                lap_duration=r.lap_duration,
                stint_number=stint_num,
                compound=comp,
                stint_lap=stint_lap,
                tyre_age=tyre_age,
                is_pit_in=is_pit_in,
                is_pit_out=is_pit_out,
                is_neutralized=is_neut,
                is_clean=is_clean,
                gap_ahead_start=gap_to_car_ahead(r.start_ts, r.driver_number),
                gap_ahead_finish=gap_to_car_ahead(r.finish_ts, r.driver_number),
                track_temp=t_temp,
                air_temp=a_temp,
                rainfall=rain,
                race_position_finish=lap_pos.get((r.driver_number, r.lap_number), 20),
                duration_s1=r.duration_s1,
                duration_s2=r.duration_s2,
                duration_s3=r.duration_s3,
                i1_speed=r.i1_speed,
                i2_speed=r.i2_speed,
                st_speed=r.st_speed,
            )
        )

    lap_records.sort(key=lambda x: (x.finish_ts, x.driver_number))

    pit_records: list[PitStopRecord] = []
    for p in raw_pits:
        lane = p.lane_duration if p.lane_duration is not None else p.pit_duration
        if p.date is None or lane is None:
            continue
        pts = p.date.timestamp()
        code, _ = driver_meta.get(p.driver_number, (str(p.driver_number), "Unknown"))
        comp_before, comp_after, age_before = resolve_pit_compounds(
            stints_by_driver.get(p.driver_number, []), p.lap_number
        )
        is_neut = _overlaps_neutralized(pts - 5.0, pts + lane, neutralized)
        pit_records.append(
            PitStopRecord(
                session_key=spec.session_key,
                year=spec.year,
                circuit=spec.circuit,
                driver_number=p.driver_number,
                driver_code=code,
                lap_number=p.lap_number,
                pit_ts=pts,
                lane_duration=lane,
                stop_duration=p.stop_duration,
                is_neutralized=is_neut,
                compound_before=comp_before,
                compound_after=comp_after,
                tyre_age_before=age_before,
            )
        )
    pit_records.sort(key=lambda x: x.pit_ts)

    return RaceData(
        spec=spec,
        total_laps=max_lap,
        laps=lap_records,
        pits=pit_records,
        neutralized=neutralized,
        has_rain=has_rain,
        median_clean_lap=median_clean,
    )


def resolve_pit_compounds(
    stints: list[RawStintPayload],
    pit_lap: int,
) -> tuple[str, str, int]:
    """Match a pit stop to (compound_before, compound_after, tyre_age_before).

    Handles two OpenF1 stint-indexing conventions without future leakage:
    1) Tracks where the pit entry/box precedes the finish line so the new stint's
       `lap_start` equals `pit_lap`.
    2) Races where OpenF1 delays `next_stint.lap_start` by 2-4 laps after `pit_lap`.
    """
    if not stints:
        return ("UNKNOWN", "UNKNOWN", max(0, pit_lap - 1))

    ordered = sorted(stints, key=lambda s: (s.stint_number, s.lap_start or 1))
    # Case 1: New stint begins right on pit_lap.
    for idx in range(1, len(ordered)):
        curr = ordered[idx]
        if (curr.lap_start or 1) == pit_lap:
            prev = ordered[idx - 1]
            p_start = prev.lap_start or 1
            p_age0 = prev.tyre_age_at_start or 0
            age_before = max(0, p_age0 + max(0, (pit_lap - 1) - p_start))
            return (
                (prev.compound or "UNKNOWN").upper(),
                (curr.compound or "UNKNOWN").upper(),
                age_before,
            )

    # Case 2: Standard pit-in on pit_lap; find active stint before and next stint after.
    before_idx = 0
    for idx, s in enumerate(ordered):
        if (s.lap_start or 1) <= pit_lap:
            before_idx = idx
        else:
            break
    before = ordered[before_idx]
    b_start = before.lap_start or 1
    b_age0 = before.tyre_age_at_start or 0
    age_before = max(0, b_age0 + max(0, pit_lap - b_start))

    after_idx = before_idx
    for idx, s in enumerate(ordered):
        if (s.lap_start or 1) <= pit_lap + 1:
            after_idx = idx
        else:
            break
    if after_idx == before_idx and before_idx + 1 < len(ordered):
        nxt = ordered[before_idx + 1]
        if (nxt.lap_start or 1) <= pit_lap + 10:
            after_idx = before_idx + 1
    after = ordered[after_idx]
    return (
        (before.compound or "UNKNOWN").upper(),
        (after.compound or "UNKNOWN").upper(),
        age_before,
    )


def build_event_stream(race: RaceData, data_dir: Path | None = None) -> list[RaceEvent]:
    """Build a strictly timestamp-ordered stream of all causal race events from cached JSON."""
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

    events.sort(key=lambda e: (e.event_ts, EVENT_KIND_ORDER[e.kind]))
    return events
