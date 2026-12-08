"""Pure data helpers behind the dashboard and API (kept free of UI code so they are testable)."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from gridpulse.optimize import Job, plan


def load_json(path: Path) -> dict | None:
    return json.loads(path.read_text()) if path.exists() else None


def forecast_frame(fc: dict) -> pd.DataFrame:
    df = pd.DataFrame(fc["hours"])
    df["time"] = pd.to_datetime(df["time"], utc=True)
    return df.set_index("time")


def plan_job(fc: pd.DataFrame, tz: str, energy_mwh: float, max_power_mw: float,
             start_hour: int, end_hour: int, contiguous: bool, risk_averse: bool,
             baseline_hour: int = 8, carbon: pd.Series | None = None) -> dict:
    """Schedule a job inside [start_hour, end_hour) local time of the forecast day."""
    local = fc.index.tz_convert(tz)
    day = local[0].normalize()

    def at(hour: int) -> pd.Timestamp:
        return (day + pd.Timedelta(hours=hour)).tz_convert("UTC")

    job = Job(energy_mwh, max_power_mw, window_start=at(start_hour), window_end=at(end_hour),
              contiguous=contiguous)
    basis = fc["p90"] if risk_averse else fc["p50"]
    base_start = at(max(start_hour, min(baseline_hour, end_hour - 1)))
    result = plan(basis, job, evaluate_on=fc["p50"], carbon=carbon, baseline_start=base_start)
    chart = pd.DataFrame({
        "price_p50": fc["p50"], "p10": fc["p10"], "p90": fc["p90"],
        "optimal_mw": result.schedule.reindex(fc.index).fillna(0.0),
        "routine_mw": result.baseline.reindex(fc.index).fillna(0.0),
    })
    return {"summary": result.summary(), "chart": chart}


def recent_market(prices: pd.DataFrame, generation: pd.DataFrame, days: int = 14) -> pd.DataFrame:
    if prices.empty:
        return prices
    end = prices.index.max()
    out = prices[["price"]][prices.index > end - pd.Timedelta(days=days)]
    for col in ("carbon_intensity", "renewable_share_calc", "wind_onshore", "solar", "load"):
        if col in generation:
            out = out.join(generation[[col]], how="left")
    return out
