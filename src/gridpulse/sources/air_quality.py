"""Aerosol forecasts from the Copernicus Atmosphere Monitoring Service (CAMS), via Open-Meteo.

Saharan dust and haze dim sunlight in ways weather models handle poorly, so day-ahead solar
(and therefore price) forecasts miss on dusty days. Two CAMS variables, averaged over a
market's solar points:
  - aod:  total aerosol optical depth at 550 nm (dimensionless; ~0.1 clean, >0.5 hazy/dusty)
  - dust: Saharan dust near the surface (ug/m3)
The live forecast reaches 5 days ahead, so tomorrow is covered before the noon auction.
History starts in August 2022 (CAMS global forecast archive).
Data: Copernicus Atmosphere Monitoring Service, CC BY 4.0; served by Open-Meteo.
"""

from __future__ import annotations

import logging
from datetime import date, timedelta

import pandas as pd

from gridpulse.config import WeatherPoint
from gridpulse.sources.http import ThrottledSession

logger = logging.getLogger(__name__)

AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
VARIABLES = {"aerosol_optical_depth": "aod", "dust": "dust"}
HISTORY_START = date(2022, 8, 1)


def aerosol_points(points: list[WeatherPoint]) -> list[WeatherPoint]:
    """Aerosols matter where the solar panels are; fall back to every point."""
    solar = [p for p in points if p.role == "solar"]
    return solar or list(points)


def parse_air_quality(payload, points: list[WeatherPoint]) -> pd.DataFrame:
    """Average each variable over the points. The global model is 3-hourly, so gaps of up
    to 3 hours are filled by linear interpolation (aerosol fields change slowly)."""
    items = payload if isinstance(payload, list) else [payload]
    per_var: dict[str, list[pd.Series]] = {name: [] for name in VARIABLES.values()}
    for _point, item in zip(points, items, strict=False):
        hourly = item.get("hourly") or {}
        idx = pd.to_datetime(hourly.get("time", []), utc=True)
        for api_name, name in VARIABLES.items():
            if api_name in hourly:
                per_var[name].append(pd.Series(pd.to_numeric(pd.Series(hourly[api_name]),
                                                             errors="coerce").values, index=idx))
    out = pd.DataFrame({name: pd.concat(series, axis=1).mean(axis=1)
                        for name, series in per_var.items() if series})
    if out.empty:
        return out
    return out.sort_index().interpolate(limit=3, limit_area="inside")


class AirQualityClient:
    def __init__(self, points: list[WeatherPoint], session: ThrottledSession | None = None):
        self.points = aerosol_points(points)
        self.session = session or ThrottledSession({"open-meteo-aq": 1.0})

    def _params(self) -> dict:
        return {
            "latitude": ",".join(f"{p.lat}" for p in self.points),
            "longitude": ",".join(f"{p.lon}" for p in self.points),
            "hourly": ",".join(VARIABLES),
            "domains": "cams_global",  # one consistent model for history and live use
            "timezone": "GMT",
        }

    def forecast(self, past_days: int = 7, forecast_days: int = 3) -> pd.DataFrame:
        params = self._params() | {"past_days": past_days, "forecast_days": forecast_days}
        payload = self.session.get_json(AIR_QUALITY_URL, params, key="open-meteo-aq")
        return parse_air_quality(payload, self.points)

    def history(self, start: date, end: date, chunk_days: int = 90) -> pd.DataFrame:
        start = max(start, HISTORY_START)
        parts, cur = [], start
        while cur <= end:
            nxt = min(cur + timedelta(days=chunk_days - 1), end)
            params = self._params() | {"start_date": cur.isoformat(), "end_date": nxt.isoformat()}
            payload = self.session.get_json(AIR_QUALITY_URL, params, key="open-meteo-aq")
            parts.append(parse_air_quality(payload, self.points))
            logger.info("aerosol history %s..%s", cur, nxt)
            cur = nxt + timedelta(days=1)
        parts = [p for p in parts if not p.empty]
        if not parts:
            return pd.DataFrame()
        out = pd.concat(parts).sort_index()
        return out[~out.index.duplicated(keep="last")]
