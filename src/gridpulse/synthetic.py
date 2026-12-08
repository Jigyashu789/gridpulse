"""Synthetic but realistic market data for tests, demos and offline development.

Prices follow the merit-order logic of the German market: a daily/weekly demand shape,
pushed down by wind and solar (sometimes below zero), up by cold weather, plus noise.
The weather series are what the model sees as 'forecasts' (with forecast error)."""

from __future__ import annotations

import numpy as np
import pandas as pd

from gridpulse.holidays import is_holiday


def make_market(days: int = 200, end: str = "2026-12-01", seed: int = 7) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    idx = pd.date_range(end=pd.Timestamp(end, tz="UTC"), periods=days * 24, freq="1h")
    local = idx.tz_convert("Europe/Berlin")
    hour, dow = local.hour.to_numpy(), local.dayofweek.to_numpy()
    doy = local.dayofyear.to_numpy()
    offday = (dow >= 5) | np.array([is_holiday(d) for d in local.date])

    # Weather: persistent wind (AR(1)), solar by sun angle and clouds, seasonal temperature.
    wind = np.empty(len(idx))
    wind[0] = 7.0
    for i in range(1, len(idx)):
        wind[i] = 0.97 * wind[i - 1] + 0.03 * 7.5 + rng.normal(0, 0.6)
    wind = np.clip(wind, 0, 25)
    clouds = np.clip(50 + 30 * np.sin(np.arange(len(idx)) / 37) + rng.normal(0, 15, len(idx)),
                     0, 100)
    season = np.cos(2 * np.pi * (doy - 172) / 365.25)  # +1 midsummer
    sun = np.clip(np.sin(np.pi * (hour - 5) / 15), 0, None) * (0.55 + 0.45 * season)
    solar = 850 * sun * (1 - 0.7 * clouds / 100)
    temp = 9 + 9 * season + 4 * np.sin(np.pi * (hour - 9) / 12) + rng.normal(0, 1.5, len(idx))

    demand = 55 + 18 * np.exp(-((hour - 9) ** 2) / 8) + 22 * np.exp(-((hour - 19) ** 2) / 6)
    demand = demand * np.where(offday, 0.8, 1.0)
    wind_idx = np.clip(wind, 0, 12.5) ** 3 / 12.5**3
    price = (demand + 1.6 * np.clip(15 - temp, 0, None)
             - 70 * wind_idx - 0.09 * solar + rng.normal(0, 7, len(idx)))
    price = np.where(price < 0, price * 0.6, price)  # negative prices are damped

    # What the model sees: forecasts with error.
    frame = pd.DataFrame(index=idx)
    frame["price"] = price.round(2)
    frame["wind_speed_100m"] = np.clip(wind + rng.normal(0, 0.8, len(idx)), 0, None)
    frame["wind_power_index"] = frame["wind_speed_100m"].clip(upper=12.5) ** 3 / 12.5**3
    frame["solar_radiation"] = np.clip(solar * rng.normal(1, 0.1, len(idx)), 0, None)
    frame["temperature"] = temp + rng.normal(0, 0.7, len(idx))
    frame["heating_degree"] = (15 - frame["temperature"]).clip(lower=0)
    frame["cloud_cover"] = clouds
    frame["carbon_intensity"] = np.clip(480 - 300 * wind_idx - 0.25 * solar, 60, None)
    return frame
