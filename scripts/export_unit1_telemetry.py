"""Export real 2025 Bahrain Grand Prix telemetry for Unit 1 (Signals, Noise & Outliers)."""

from __future__ import annotations

import json
from pathlib import Path

from f1strat.core.types import LapRecord, RaceSpec
from f1strat.ingest.loader import load_race

TARGET_DRIVERS: tuple[tuple[int, str], ...] = (
    (81, "#ff8000"),
    (4, "#ffb800"),
    (63, "#00d2be"),
    (16, "#dc0000"),
)


def main() -> None:
    repo_root = Path(__file__).resolve().parents[1]
    data_dir = repo_root / "data"
    out_path = repo_root / "web" / "public" / "bundles" / "unit1_signals_noise.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)

    spec = RaceSpec(
        session_key=10014,
        year=2025,
        circuit="Sakhir",
        date="2025-04-13",
        split="holdout_2025",
    )
    race = load_race(spec, data_dir)
    total_laps = race.total_laps
    fuel_rate = 0.06

    by_driver: dict[int, list[LapRecord]] = {dn: [] for dn, _ in TARGET_DRIVERS}
    for lp in race.laps:
        if lp.driver_number in by_driver:
            by_driver[lp.driver_number].append(lp)

    driver_entries: list[dict[str, object]] = []
    for dn, accent in TARGET_DRIVERS:
        laps = sorted(by_driver[dn], key=lambda item: item.lap_number)
        if not laps:
            raise RuntimeError(f"Missing laps for driver #{dn} in {spec.circuit}")
        first = laps[0]
        driver_entries.append(
            {
                "driver_number": dn,
                "driver_code": first.driver_code,
                "team_name": first.team_name,
                "team_color": accent,
                "laps": [
                    {
                        "lap_number": lp.lap_number,
                        "lap_time_s": round(lp.lap_duration, 3),
                        "compound": lp.compound,
                        "stint_number": lp.stint_number,
                        "tyre_age": lp.tyre_age,
                        "is_lap1": lp.lap_number == 1,
                        "is_pit_lap": lp.is_pit_in or lp.is_pit_out,
                        "is_sc_lap": lp.is_neutralized,
                        "gap_ahead_s": round(lp.gap_ahead_finish, 3),
                        "position": lp.race_position_finish,
                        "fuel_correction_s": (
                            round(-fuel_rate * (total_laps - lp.lap_number), 3) + 0.0
                        ),
                    }
                    for lp in laps
                ],
            }
        )

    payload = {
        "race": "2025 Bahrain Grand Prix",
        "year": spec.year,
        "circuit": spec.circuit,
        "total_laps": total_laps,
        "fuel_effect_s_per_lap": fuel_rate,
        "drivers": driver_entries,
    }
    out_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {out_path} ({total_laps} laps, {len(driver_entries)} drivers)")


if __name__ == "__main__":
    main()
