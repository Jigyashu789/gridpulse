"""REST API over the latest published forecast.

    uvicorn gridpulse.api.main:app --reload
"""

from __future__ import annotations

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from gridpulse import __version__
from gridpulse.config import load_settings
from gridpulse.dashboard import forecast_frame, load_json, plan_job

SETTINGS = load_settings()


def _market(zone: str | None):
    try:
        ms = SETTINGS.for_market(zone)
    except KeyError as err:
        raise HTTPException(404, str(err)) from err
    return ms, ms.path(ms.model.dir), ms.path(ms.data.reports_dir)

app = FastAPI(title="GridPulse", version=__version__,
              description="Day-ahead electricity price forecasts (P10/P50/P90) and "
                          "cost-optimal scheduling of flexible loads.")


class ScheduleRequest(BaseModel):
    energy_mwh: float = Field(4.0, gt=0, le=1000)
    max_power_mw: float = Field(1.0, gt=0, le=500)
    start_hour: int = Field(0, ge=0, le=23)
    end_hour: int = Field(24, ge=1, le=24)
    contiguous: bool = False
    risk_averse: bool = False


def _forecast(zone: str | None) -> dict:
    _, artifacts, _ = _market(zone)
    fc = load_json(artifacts / "latest_forecast.json")
    if fc is None:
        raise HTTPException(503, "No forecast published yet")
    return fc


@app.get("/health")
def health() -> dict:
    days = {}
    for zone in SETTINGS.zones:
        fc = load_json(_market(zone)[1] / "latest_forecast.json")
        days[zone] = fc["market_day"] if fc else None
    return {"status": "ok", "version": __version__, "latest_forecast_day": days}


@app.get("/markets")
def markets() -> list[str]:
    return SETTINGS.zones


@app.get("/forecast")
def forecast(market: str | None = None) -> dict:
    return _forecast(market)


@app.post("/schedule")
def schedule(req: ScheduleRequest, market: str | None = None) -> dict:
    if req.end_hour <= req.start_hour:
        raise HTTPException(422, "end_hour must be after start_hour")
    ms = _market(market)[0]
    fc = forecast_frame(_forecast(market))
    try:
        res = plan_job(fc, ms.market.timezone, req.energy_mwh, req.max_power_mw,
                       req.start_hour, req.end_hour, req.contiguous, req.risk_averse)
    except ValueError as err:
        raise HTTPException(422, str(err)) from err
    return res["summary"]


@app.get("/metrics")
def metrics(market: str | None = None) -> dict:
    _, artifacts, reports = _market(market)
    return {"backtest": (load_json(reports / "backtest.json") or {}).get("summary"),
            "monitoring": load_json(artifacts / "monitoring.json")}
