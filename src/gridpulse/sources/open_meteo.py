"""Open-Meteo weather: free, no key. Forecasts for live prediction, historical forecasts for
training (so the model learns from forecasts, the same kind of input it gets in production,
not from perfect hindsight observations)."""

from __future__ import annotations

import logging
from datetime import date, timedelta

import pandas as pd

from gridpulse.config import WeatherPoint
from gridpulse.sources.http import ThrottledSession

logger = logging.getLogger(__name__)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
HISTORICAL_FORECAST_URL = "https://historical-forecast-api.open-meteo.com/v1/forecast"
VARIABLES = ["temperature_2m", "wind_speed_100m", "shortwave_radiation", "cloud_cover"]


def parse_multi_point(payload, points: list[WeatherPoint]) -> pd.DataFrame:
    """Open-Meteo returns a list (one object per point) when several coordinates are passed.
    Aggregate into market-level drivers by each point's role."""
    items = payload if isinstance(payload, list) else [payload]
    frames: dict[str, pd.DataFrame] = {}
    for point, item in zip(points, items, strict=False):
        hourly = item["hourly"]
        idx = pd.to_datetime(hourly["time"], utc=True)
        frames[point.name] = pd.DataFrame(
            {v: pd.to_numeric(pd.Series(hourly.get(v)), errors="coerce").values for v in VARIABLES},
            index=idx,
        )

    def mean_of(role: str, var: str) -> pd.Series | None:
        cols = [frames[p.name][var] for p in points if p.role == role and p.name in frames]
        return pd.concat(cols, axis=1).mean(axis=1) if cols else None

    out = pd.DataFrame(index=next(iter(frames.values())).index if frames else None)
    wind = mean_of("wind", "wind_speed_100m")
    if wind is not None:
        out["wind_speed_100m"] = wind
        # Power in the wind ~ v^3, capped at typical rated speed (~12-13 m/s).
        out["wind_power_index"] = wind.clip(upper=12.5) ** 3 / 12.5**3
    solar = mean_of("solar", "shortwave_radiation")
    if solar is not None:
        out["solar_radiation"] = solar
    temp = mean_of("demand", "temperature_2m")
    if temp is not None:
        out["temperature"] = temp
        out["heating_degree"] = (15.0 - temp).clip(lower=0)
    clouds = [f["cloud_cover"] for f in frames.values()]
    if clouds:
        out["cloud_cover"] = pd.concat(clouds, axis=1).mean(axis=1)
    return out.sort_index()


class OpenMeteoClient:
    def __init__(self, points: list[WeatherPoint], session: ThrottledSession | None = None):
        self.points = points
        self.session = session or ThrottledSession({"open-meteo": 1.0})

    def _params(self) -> dict:
        return {
            "latitude": ",".join(f"{p.lat}" for p in self.points),
            "longitude": ",".join(f"{p.lon}" for p in self.points),
            "hourly": ",".join(VARIABLES),
            "wind_speed_unit": "ms",
            "timezone": "GMT",
        }

    def forecast(self, past_days: int = 7, forecast_days: int = 3) -> pd.DataFrame:
        params = self._params() | {"past_days": past_days, "forecast_days": forecast_days}
        payload = self.session.get_json(FORECAST_URL, params, key="open-meteo")
        return parse_multi_point(payload, self.points)

    def historical_forecast(self, start: date, end: date, chunk_days: int = 90) -> pd.DataFrame:
        parts, cur = [], start
        while cur <= end:
            nxt = min(cur + timedelta(days=chunk_days - 1), end)
            params = self._params() | {"start_date": cur.isoformat(), "end_date": nxt.isoformat()}
            payload = self.session.get_json(HISTORICAL_FORECAST_URL, params, key="open-meteo")
            parts.append(parse_multi_point(payload, self.points))
            logger.info("weather history %s..%s", cur, nxt)
            cur = nxt + timedelta(days=1)
        out = pd.concat(parts).sort_index()
        return out[~out.index.duplicated(keep="last")]
