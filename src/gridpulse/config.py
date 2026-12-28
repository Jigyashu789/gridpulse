"""Settings from config/settings.yaml with GP_<SECTION>__<KEY> environment overrides."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class MarketSettings(BaseModel):
    bidding_zone: str = "DE-LU"
    country: str = "de"
    timezone: str = "Europe/Berlin"
    holidays: str = "DE"
    name: str = "Germany–Luxembourg"
    country_name: str = ""
    hub: str = ""          # city used to place the market on the site's maps
    hub_lat: float | None = None
    hub_lon: float | None = None


class WeatherPoint(BaseModel):
    name: str
    lat: float
    lon: float
    role: str  # wind | solar | demand


class WeatherSettings(BaseModel):
    points: list[WeatherPoint] = []


class DataSettings(BaseModel):
    dir: str = "data"
    backfill_days: int = 400
    generation_backfill_days: int = 400
    reports_dir: str = "reports"
    web_dir: str = "web/data"
    feed_dir: str = "web/feed/v1"  # GridPulse Feed (smart chargers, home automation, apps)
    site_url: str = "https://gridpulse-ev.vercel.app"
    require_open_license: bool = True  # only publish markets whose prices are CC BY


class MarketEntry(MarketSettings):
    """One supported market: market settings plus the weather points that drive it."""

    weather: list[WeatherPoint] = []
    use_aerosol: bool | None = None  # per-market override of model.use_aerosol


class ModelSettings(BaseModel):
    dir: str = "artifacts"
    quantiles: list[float] = [0.1, 0.5, 0.9]
    train_days: int = 365
    max_iter: int = 400
    learning_rate: float = 0.05
    use_aerosol: bool = False  # CAMS haze/dust inputs; on only where the experiment shows gain


class BacktestSettings(BaseModel):
    days: int = 60
    retrain_every_days: int = 7


class MonitoringSettings(BaseModel):
    drift_factor: float = 1.5


class LLMSettings(BaseModel):
    base_url: str = "https://api.z.ai/api/paas/v4/"
    model: str = "glm-4.7-flash"
    api_key_env: str = "LLM_API_KEY"
    disable_thinking: bool = True
    temperature: float = 0.2
    max_tokens: int = 600


class Settings(BaseModel):
    market: MarketSettings = MarketSettings()
    weather: WeatherSettings = WeatherSettings()
    data: DataSettings = DataSettings()
    model: ModelSettings = ModelSettings()
    backtest: BacktestSettings = BacktestSettings()
    monitoring: MonitoringSettings = MonitoringSettings()
    llm: LLMSettings = LLMSettings()
    markets: list[MarketEntry] = []
    default_market: str = "DE-LU"

    def path(self, value: str) -> Path:
        p = Path(value)
        return p if p.is_absolute() else PROJECT_ROOT / p

    @property
    def zones(self) -> list[str]:
        return [m.bidding_zone for m in self.markets] or [self.market.bidding_zone]

    def for_market(self, zone: str | None = None) -> Settings:
        """Settings scoped to one market: its weather points and its own data, model, report
        and web directories (``data/<zone>``, ``artifacts/<zone>``, ...)."""
        zone = zone or self.default_market
        entry = next((m for m in self.markets if m.bidding_zone == zone), None)
        if entry is None:
            if self.markets:
                raise KeyError(f"Unknown market {zone!r}; configured: {self.zones}")
            entry = MarketEntry(**self.market.model_dump(), weather=self.weather.points)
        s = self.model_copy(deep=True)
        s.market = MarketSettings(**entry.model_dump(exclude={"weather", "use_aerosol"}))
        if entry.use_aerosol is not None:
            s.model.use_aerosol = entry.use_aerosol
        s.weather = WeatherSettings(points=entry.weather)
        s.data.dir = f"{self.data.dir}/{zone}"
        s.data.reports_dir = f"{self.data.reports_dir}/{zone}"
        s.data.web_dir = f"{self.data.web_dir}/{zone}"
        s.model.dir = f"{self.model.dir}/{zone}"
        return s


def _env_overrides(data: dict[str, Any], prefix: str = "GP_") -> dict[str, Any]:
    for key, value in os.environ.items():
        if key.startswith(prefix) and "__" in key:
            section, field = key[len(prefix) :].lower().split("__", 1)
            data.setdefault(section, {})[field] = value
    return data


def load_settings(path: str | Path | None = None) -> Settings:
    path = Path(path) if path else PROJECT_ROOT / "config" / "settings.yaml"
    data = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}
    return Settings(**_env_overrides(data or {}))
