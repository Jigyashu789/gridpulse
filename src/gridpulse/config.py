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


class ModelSettings(BaseModel):
    dir: str = "artifacts"
    quantiles: list[float] = [0.1, 0.5, 0.9]
    train_days: int = 365
    max_iter: int = 400
    learning_rate: float = 0.05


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

    def path(self, value: str) -> Path:
        p = Path(value)
        return p if p.is_absolute() else PROJECT_ROOT / p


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
