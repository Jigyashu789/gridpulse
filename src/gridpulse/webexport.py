"""One compact JSON bundle for the static (Vercel-hosted) dashboard."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from gridpulse.config import Settings
from gridpulse.risk import calibration, error_paths
from gridpulse.storage import TimeSeriesStore


def _load(path: Path) -> dict | None:
    return json.loads(path.read_text()) if path.exists() else None


def _columns(frame: pd.DataFrame, cols: list[str], digits: int = 1) -> dict:
    out: dict = {"time": [t.isoformat() for t in frame.index]}
    for c in cols:
        if c in frame:
            out[c] = [None if pd.isna(v) else round(float(v), digits) for v in frame[c]]
    return out


def build_site_payload(store: TimeSeriesStore, artifacts: Path, reports: Path,
                       settings: Settings, market_days: int = 14) -> dict:
    fc = _load(artifacts / "latest_forecast.json")
    if fc:
        fc = {k: v for k, v in fc.items() if k != "briefing"} | {
            "briefing": {k: fc["briefing"][k] for k in ("text", "source")} if fc.get("briefing")
            else None}

    prices = store.read("prices")
    gen = store.read("generation")
    market: dict = {"time": []}
    carbon_proxy: list = []
    if not prices.empty:
        end = prices.index.max()
        recent = prices[["price"]][prices.index > end - pd.Timedelta(days=market_days)]
        keep = [c for c in ("carbon_intensity", "renewable_share_calc", "wind_onshore",
                            "wind_offshore", "solar", "load") if c in gen]
        recent = recent.join(gen[keep], how="left")
        if "renewable_share_calc" in recent:
            recent["renewable_share_calc"] *= 100
        market = _columns(recent, ["price", *keep], 1)
        if fc and "carbon_intensity" in gen:  # same-hour-yesterday proxy for tomorrow
            ci = gen["carbon_intensity"].shift(24, freq="1h")
            idx = pd.to_datetime([h["time"] for h in fc["hours"]], utc=True)
            carbon_proxy = [None if pd.isna(v) else round(float(v), 1)
                            for v in ci.reindex(idx)]

    horizon = planning_horizon(prices, fc, settings.market.timezone) if fc else []
    drivers = price_drivers(store.read("weather"), fc) if fc else {}

    backtest = _load(reports / "backtest.json")
    bt_series: dict = {}
    risk: dict = {}
    pred_path = reports / "backtest_predictions.csv.gz"
    if pred_path.exists():
        pred = pd.read_csv(pred_path, index_col=0)
        pred.index = pd.to_datetime(pred.index, utc=True)
        bt_series = _columns(pred.tail(24 * market_days), ["y", "p10", "p50", "p90", "naive24"])
        days, paths = error_paths(pred, settings.market.timezone)
        risk = {"error_path_days": days, "error_paths": paths.round(3).tolist(),
                "calibration": calibration(pred, settings.market.timezone)}

    live = artifacts / "live_accuracy.csv"
    return {
        "generated_at": pd.Timestamp.now(tz="UTC").isoformat(),
        "bidding_zone": settings.market.bidding_zone,
        "timezone": settings.market.timezone,
        "forecast": fc,
        "carbon_proxy": carbon_proxy,
        "market_name": settings.market.name,
        "price_license": (_load(store.dir / "license.json") or {}).get("price_license"),
        "horizon": horizon,
        "drivers": drivers,
        "market": market,
        "backtest": {"summary": backtest["summary"], "generated_at": backtest["generated_at"],
                     "series": bt_series} if backtest else None,
        "risk": risk or None,
        "monitoring": _load(artifacts / "monitoring.json"),
        "live_accuracy": pd.read_csv(live).to_dict("list") if live.exists() else None,
    }


def planning_horizon(prices: pd.DataFrame, fc: dict, tz: str) -> list[dict]:
    """Hours a depot can plan over tonight: today's already-published day-ahead prices from
    noon onwards (known) followed by the forecast for the next market day."""
    fc_idx = pd.to_datetime([h["time"] for h in fc["hours"]], utc=True)
    start = (fc_idx[0].tz_convert(tz) - pd.Timedelta(hours=12)).tz_convert("UTC")
    rows: list[dict] = []
    if not prices.empty:
        known = prices["price"][(prices.index >= start) & (prices.index < fc_idx[0])].dropna()
        rows += [{"time": t.isoformat(), "price": round(float(v), 2), "p10": None, "p90": None,
                  "known": True} for t, v in known.items()]
    for h in fc["hours"]:
        rows.append({"time": h["time"], "price": h["p50"], "p10": h["p10"], "p90": h["p90"],
                     "known": False})
    return rows


def price_history(prices: pd.DataFrame, tz: str, days: int = 365,
                  weather: pd.DataFrame | None = None) -> dict:
    """Hourly day-ahead prices for the last `days` complete local days, for replaying a
    fleet over a year (capacity and solar advisors). Stored as a start time plus flat value
    lists. `solar` is the market's hourly solar radiation (W/m², mean of its solar points)
    over the same hours, so on-site solar can be replayed against the prices of the same
    sunny or cloudy days."""
    if prices.empty:
        return {}
    p = prices["price"].dropna()
    end = p.index.max()
    p = p[p.index > end - pd.Timedelta(days=days)].resample("1h").mean()
    out = {"start": p.index[0].isoformat(), "timezone": tz, "step_minutes": 60,
           "price": [None if pd.isna(v) else round(float(v), 1) for v in p]}
    if weather is not None and "solar_radiation" in weather:
        sol = weather["solar_radiation"].reindex(p.index)
        if sol.notna().mean() > 0.9:
            out["solar"] = [None if pd.isna(v) else round(float(v)) for v in sol]
    return out


def price_drivers(weather: pd.DataFrame, fc: dict, lookback_days: int = 14) -> dict:
    """Tomorrow's weather drivers against the recent average: low wind and cold weather push
    prices up, strong wind and sun push them down. Means over the forecast day's hours."""
    if weather.empty:
        return {}
    idx = pd.to_datetime([h["time"] for h in fc["hours"]], utc=True)
    since = idx[0] - pd.Timedelta(days=lookback_days)
    past = weather[(weather.index < idx[0]) & (weather.index >= since)]
    out: dict = {"lookback_days": lookback_days}
    for col, key, unit in (("wind_power_index", "wind_power", "index 0-1"),
                           ("solar_radiation", "solar_radiation", "W/m2"),
                           ("temperature", "temperature", "degC")):
        if col not in weather:
            continue
        tmr, ref = weather[col].reindex(idx).mean(), past[col].mean()
        if pd.isna(tmr) or pd.isna(ref):
            continue
        item = {"tomorrow": round(float(tmr), 3), "recent_avg": round(float(ref), 3), "unit": unit}
        if key == "temperature":
            item["delta"] = round(float(tmr - ref), 1)
        elif abs(ref) > 1e-6:
            item["change_pct"] = round(float(100 * (tmr / ref - 1)), 0)
        out[key] = item
    return out
