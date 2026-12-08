"""One compact JSON bundle for the static (Vercel-hosted) dashboard."""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

from gridpulse.config import Settings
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

    backtest = _load(reports / "backtest.json")
    bt_series: dict = {}
    pred_path = reports / "backtest_predictions.csv.gz"
    if pred_path.exists():
        pred = pd.read_csv(pred_path, index_col=0)
        pred.index = pd.to_datetime(pred.index, utc=True)
        bt_series = _columns(pred.tail(24 * market_days), ["y", "p10", "p50", "p90", "naive24"])

    live = artifacts / "live_accuracy.csv"
    return {
        "generated_at": pd.Timestamp.now(tz="UTC").isoformat(),
        "bidding_zone": settings.market.bidding_zone,
        "timezone": settings.market.timezone,
        "forecast": fc,
        "carbon_proxy": carbon_proxy,
        "market_name": settings.market.name,
        "horizon": horizon,
        "market": market,
        "backtest": {"summary": backtest["summary"], "generated_at": backtest["generated_at"],
                     "series": bt_series} if backtest else None,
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
