"""Feature engineering for day-ahead price forecasting, leakage-safe by construction.

Setting: prices for market day T are forecast once prices for T-1 are known (they are
published around 12:45 CET on T-2). For a target hour t on day T the model may use:
  - prices at t-24h, t-48h, t-168h and statistics of the 24h window ending at t-24h,
  - generation mix lagged by 48h (actuals arrive with delay),
  - weather *forecasts* for t (training uses archived forecasts, not observations),
  - optional CAMS aerosol forecasts for t (haze and Saharan dust dim solar output),
  - calendar effects in market-local time (hour, weekday, holidays, season).
Nothing measured at or after t is ever used.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from gridpulse.holidays import is_holiday

PRICE_LAGS = (24, 48, 168)
GEN_LAG = 48
WEATHER_COLS = [
    "wind_speed_100m",
    "wind_power_index",
    "solar_radiation",
    "temperature",
    "heating_degree",
    "cloud_cover",
]
AEROSOL_COLS = ["aod", "dust"]  # CAMS forecasts; see sources/air_quality.py
GEN_COLS = ["load", "wind_onshore", "wind_offshore", "solar", "carbon_intensity",
            "renewable_share_calc"]


def complete_hourly(frame: pd.DataFrame, end: pd.Timestamp | None = None) -> pd.DataFrame:
    """Regular hourly UTC index (gaps become NaN rows), so shift(n) means n hours."""
    if frame.empty:
        return frame
    stop = max(frame.index.max(), end) if end is not None else frame.index.max()
    idx = pd.date_range(frame.index.min().floor("h"), stop.floor("h"), freq="1h", tz="UTC")
    return frame.reindex(idx)


def calendar_features(index: pd.DatetimeIndex, tz: str, holiday_cal: str) -> pd.DataFrame:
    local = index.tz_convert(tz)
    doy = local.dayofyear.to_numpy()
    out = pd.DataFrame(index=index)
    out["hour"] = local.hour
    out["dow"] = local.dayofweek
    out["month"] = local.month
    out["is_weekend"] = (local.dayofweek >= 5).astype(int)
    out["is_holiday"] = [int(is_holiday(d, holiday_cal)) for d in local.date]
    out["is_offday"] = ((out["is_weekend"] + out["is_holiday"]) > 0).astype(int)
    out["doy_sin"] = np.sin(2 * np.pi * doy / 365.25)
    out["doy_cos"] = np.cos(2 * np.pi * doy / 365.25)
    return out


def build_features(hourly: pd.DataFrame, tz: str = "Europe/Berlin",
                   holiday_cal: str = "DE") -> pd.DataFrame:
    """`hourly` is a complete hourly frame with `price` plus optional weather/generation
    columns. Returns features (and `price` as target) on the same index."""
    feats = calendar_features(hourly.index, tz, holiday_cal)
    price = hourly["price"] if "price" in hourly else pd.Series(np.nan, index=hourly.index)
    for lag in PRICE_LAGS:
        feats[f"price_lag_{lag}"] = price.shift(lag)
    known = price.shift(24)  # most recent information available for hour t
    feats["price_mean_24"] = known.rolling(24, min_periods=12).mean()
    feats["price_max_24"] = known.rolling(24, min_periods=12).max()
    feats["price_min_24"] = known.rolling(24, min_periods=12).min()
    feats["price_std_24"] = known.rolling(24, min_periods=12).std()
    feats["price_mean_168"] = known.rolling(168, min_periods=72).mean()
    feats["price_std_168"] = known.rolling(168, min_periods=72).std()
    for col in WEATHER_COLS:
        if col in hourly:
            feats[col] = hourly[col]
    for col in GEN_COLS:
        if col in hourly:
            feats[f"{col}_lag_{GEN_LAG}"] = hourly[col].shift(GEN_LAG)
    for col in AEROSOL_COLS:
        if col in hourly:
            feats[col] = hourly[col]
    if {"aod", "solar_radiation"} <= set(feats):
        # Beer-Lambert style dimming: the sunlight the weather model forecasts, reduced by
        # the haze CAMS forecasts. Weather models largely miss dust, so this is new signal.
        feats["solar_dimmed"] = feats["solar_radiation"] * np.exp(-feats["aod"].clip(lower=0))
    if {"wind_power_index", "solar_radiation"} <= set(feats):
        # Renewable supply proxy: drives low / negative prices.
        feats["renewable_proxy"] = feats["wind_power_index"] + feats["solar_radiation"] / 800.0
    feats["price"] = price
    return feats


FEATURE_EXCLUDE = {"price"}


def feature_columns(feats: pd.DataFrame) -> list[str]:
    return [c for c in feats.columns if c not in FEATURE_EXCLUDE]


def market_day_index(day: pd.Timestamp | str, tz: str) -> pd.DatetimeIndex:
    """UTC timestamps of the hours of one market day (23/24/25 hours across DST)."""
    start = pd.Timestamp(day).tz_localize(tz) if pd.Timestamp(day).tzinfo is None else \
        pd.Timestamp(day).tz_convert(tz)
    start = start.normalize()
    end = start + pd.Timedelta(days=1)
    return pd.date_range(start, end, freq="1h", inclusive="left").tz_convert("UTC")


def fill_price_gap(hourly: pd.DataFrame, before: pd.Timestamp) -> tuple[pd.DataFrame, int]:
    """Estimate prices missing between the last published hour and `before` (the start of
    the day being forecast), for when the price source is down. Each missing hour takes the
    price of the same hour one week earlier (or one day earlier if that is missing too),
    filled in time order so gaps longer than a week reuse estimates. The target day itself
    is never filled. Returns the frame (a copy if changed) and the number of hours filled."""
    if "price" not in hourly:
        return hourly, 0
    known = hourly["price"].dropna()
    if known.empty:
        return hourly, 0
    gap = hourly.index[(hourly.index > known.index.max()) & (hourly.index < before)]
    if not len(gap):
        return hourly, 0
    price = hourly["price"].copy()
    week, day = pd.Timedelta(hours=168), pd.Timedelta(hours=24)
    for t in gap:
        value = price.get(t - week, np.nan)
        if pd.isna(value):
            value = price.get(t - day, np.nan)
        price[t] = value
    out = hourly.copy()
    out["price"] = price
    return out, int(price[gap].notna().sum())


def outage_columns(cols: list[str]) -> list[str]:
    """Inputs for the outage model: weather, calendar and other non-price inputs, plus the
    trailing weekly price level and spread (which the forecaster normalises by). Without the
    hourly price lags it is less sharp on normal days, but much less misled when recent
    prices are missing and have to be estimated."""
    from gridpulse.models.forecaster import LEVEL, SCALE

    return [c for c in cols if not c.startswith("price_")] + [LEVEL, SCALE]

