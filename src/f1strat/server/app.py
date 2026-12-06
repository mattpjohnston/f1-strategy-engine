"""FastAPI HTTP and WebSocket causal replay server wrapping StrategyEngine."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from f1strat.core.events import LapEvent
from f1strat.core.snapshot import SNAPSHOT_SCHEMA_VERSION, RaceSnapshot
from f1strat.core.types import RaceSpec
from f1strat.engine import StrategyEngine
from f1strat.ingest.loader import build_event_stream, load_race
from f1strat.ingest.manifest import discover_cached_races
from f1strat.models.pace_bayes import PriorParams, fit_priors

DEFAULT_DATA_DIR = Path(__file__).resolve().parents[3] / "data"
DEFAULT_WEB_DIR = Path(__file__).resolve().parents[3] / "web"
_LIVE_META_TAG = '<meta name="f1strat-live-server" content="true" />'


class HealthResponse(BaseModel):
    """Server readiness and cached race count summary."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    status: str = Field(min_length=1)
    cached_races: int = Field(ge=0)
    schema_version: str = Field(min_length=1)


class CachedRaceSummary(BaseModel):
    """Public summary row for one cached Grand Prix session."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    session_key: int = Field(ge=1)
    year: int = Field(ge=2018, le=2035)
    circuit: str = Field(min_length=1)
    date: str = Field(min_length=1)
    split: str = Field(min_length=1)


def _default_priors() -> PriorParams:
    """Fallback physical priors used when no 2024 training cache is present on disk."""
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
        global_compound_slope_mean={"SOFT": 0.11, "MEDIUM": 0.07, "HARD": 0.04},
        global_compound_slope_var={"SOFT": 0.002, "MEDIUM": 0.0015, "HARD": 0.001},
        circuit_compound_slope_mean={},
        circuit_compound_slope_var={},
        compound_pace_offset_vs_medium={"SOFT": -0.35, "MEDIUM": 0.0, "HARD": 0.35},
        b0_horizon_std={1: 0.6, 3: 0.8, 5: 1.0, 10: 1.4},
        b1_horizon_std={1: 0.55, 3: 0.75, 5: 0.95, 10: 1.3},
        pit_lane_median_by_circuit={},
        pit_lane_global_median=22.0,
        pit_stop_std=0.6,
        out_lap_penalty_s=1.8,
        out_lap_penalty_std=0.6,
        sc_hazard_per_lap=0.015,
        vsc_hazard_per_lap=0.015,
    )


def _inject_live_server_meta(html: str) -> str:
    if 'name="f1strat-live-server"' in html:
        return html
    if "</head>" in html:
        return html.replace("</head>", f"  {_LIVE_META_TAG}\n</head>", 1)
    return f"{_LIVE_META_TAG}\n{html}"


def create_app(data_dir: Path | None = None, web_dir: Path | None = None) -> FastAPI:
    """Construct a FastAPI + WebSocket app serving causal StrategyEngine snapshots."""
    resolved_data_dir = (data_dir if data_dir is not None else DEFAULT_DATA_DIR).resolve()
    resolved_web_dir = (web_dir if web_dir is not None else DEFAULT_WEB_DIR).resolve()

    app = FastAPI(
        title="f1strat Live Causal Replay Server",
        version=SNAPSHOT_SCHEMA_VERSION,
    )

    priors_cache: PriorParams | None = None

    def _get_specs() -> list[RaceSpec]:
        return discover_cached_races(resolved_data_dir, require_pits=False)

    def _get_priors() -> PriorParams:
        nonlocal priors_cache
        if priors_cache is not None:
            return priors_cache
        specs = _get_specs()
        train_specs = [s for s in specs if s.split == "train_2024"][:8]
        if train_specs:
            train_races = [load_race(s, resolved_data_dir) for s in train_specs]
            priors_cache = fit_priors(train_races)
        else:
            priors_cache = _default_priors()
        return priors_cache

    def _find_spec(session_key: int) -> RaceSpec | None:
        return next((s for s in _get_specs() if s.session_key == session_key), None)

    @app.get("/api/health", response_model=HealthResponse)
    def get_health() -> HealthResponse:
        specs = _get_specs()
        return HealthResponse(
            status="ok",
            cached_races=len(specs),
            schema_version=SNAPSHOT_SCHEMA_VERSION,
        )

    @app.get("/api/races", response_model=list[CachedRaceSummary])
    def get_races() -> list[CachedRaceSummary]:
        return [
            CachedRaceSummary(
                session_key=s.session_key,
                year=s.year,
                circuit=s.circuit,
                date=s.date,
                split=s.split,
            )
            for s in _get_specs()
        ]

    @app.get("/api/replay/{session_key}/lap/{lap_number}", response_model=RaceSnapshot)
    def get_replay_at_lap(session_key: int, lap_number: int) -> RaceSnapshot:
        if lap_number < 1:
            raise HTTPException(status_code=400, detail="lap_number must be >= 1")
        spec = _find_spec(session_key)
        if spec is None:
            raise HTTPException(
                status_code=404,
                detail=f"Session {session_key} not found in cached data directory",
            )
        race = load_race(spec, resolved_data_dir)
        stream = build_event_stream(race, resolved_data_dir)
        engine = StrategyEngine(_get_priors())
        engine.reset(spec.session_key, spec.year, spec.circuit, race.total_laps)
        for ev in stream:
            if isinstance(ev, LapEvent) and ev.lap.lap_number > lap_number:
                break
            engine.observe(ev)
        return engine.snapshot()

    @app.websocket("/ws/replay/{session_key}")
    async def ws_replay_session(
        websocket: WebSocket,
        session_key: int,
        start_lap: Annotated[int, Query(ge=1)] = 1,
        max_laps: Annotated[int, Query(ge=1, le=100)] = 10,
        delay_ms: Annotated[int, Query(ge=0, le=1000)] = 0,
    ) -> None:
        await websocket.accept()
        spec = _find_spec(session_key)
        if spec is None:
            await websocket.close(code=1008, reason=f"Session {session_key} not found")
            return

        race = load_race(spec, resolved_data_dir)
        stream = build_event_stream(race, resolved_data_dir)
        engine = StrategyEngine(_get_priors())
        engine.reset(spec.session_key, spec.year, spec.circuit, race.total_laps)

        current_lap = 0
        emitted = 0
        try:
            for ev in stream:
                if isinstance(ev, LapEvent) and ev.lap.lap_number > current_lap:
                    if current_lap >= start_lap and current_lap > 0:
                        await websocket.send_text(engine.snapshot().to_json_str())
                        emitted += 1
                        if emitted >= max_laps:
                            break
                        if delay_ms > 0:
                            await asyncio.sleep(delay_ms / 1000.0)
                    current_lap = ev.lap.lap_number
                engine.observe(ev)

            if emitted < max_laps and current_lap >= start_lap and current_lap > 0:
                await websocket.send_text(engine.snapshot().to_json_str())
            await websocket.close(code=1000)
        except WebSocketDisconnect:
            return

    def _serve_index_html() -> HTMLResponse:
        index_path = resolved_web_dir / "index.html"
        if not index_path.is_file():
            raise HTTPException(status_code=404, detail="Web UI index.html not found")
        raw_html = index_path.read_text(encoding="utf-8")
        return HTMLResponse(content=_inject_live_server_meta(raw_html))

    @app.get("/", response_class=HTMLResponse)
    def get_index_root() -> HTMLResponse:
        return _serve_index_html()

    @app.get("/index.html", response_class=HTMLResponse)
    def get_index_file() -> HTMLResponse:
        return _serve_index_html()

    if resolved_web_dir.is_dir():
        app.mount("/", StaticFiles(directory=str(resolved_web_dir)), name="web_static")

    return app
