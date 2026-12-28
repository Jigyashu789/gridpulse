"""GridPulse Feed: hourly price feeds for smart chargers, home automation and apps.

One static JSON file per market, rebuilt by the daily pipeline and served by Vercel:

  /feed/v1/<zone>.json       full feed: published day-ahead prices where they exist, the
                             GridPulse forecast (with P10/P90) after that, and the cheapest
                             1-4 hour windows from the time of publishing
  /feed/v1/<zone>.evcc.json  the same rates as a bare list of {start, end, value}, the format
                             evcc's custom tariff "forecast" plugin reads
  /feed/v1/index.json        list of markets and their feed URLs

Prices are wholesale day-ahead prices in EUR/kWh (excluding network fees, levies and tax),
which is what dynamic household tariffs pass through hour by hour.
"""

from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

FEED_VERSION = "v1"
WINDOW_HOURS = (1, 2, 3, 4)
LICENSE = ("Published prices: Bundesnetzagentur | SMARD.de / Energy-Charts (Fraunhofer ISE), "
           "CC BY 4.0. Forecasts: GridPulse, CC BY 4.0.")


def _iso(t: pd.Timestamp) -> str:
    return t.tz_convert("UTC").strftime("%Y-%m-%dT%H:%M:%SZ")


def _kwh(v) -> float | None:
    return None if v is None or pd.isna(v) else round(float(v) / 1000, 5)


def feed_rates(prices: pd.DataFrame, fc: dict, tz: str) -> list[dict]:
    """Hourly rates from the start of today (market time) to the end of the forecast day:
    published prices first, forecast hours only where no published price exists."""
    fc_hours = {pd.Timestamp(h["time"]).tz_convert("UTC"): h for h in fc.get("hours", [])}
    if not fc_hours:
        return []
    start = pd.Timestamp(min(fc_hours)).tz_convert(tz).normalize() - pd.Timedelta(days=1)
    start = start.tz_convert("UTC")
    published = (prices["price"].dropna() if "price" in prices else pd.Series(dtype=float))
    published = published[published.index >= start]
    rows: dict[pd.Timestamp, dict] = {}
    for t, v in published.items():
        rows[t] = {"start": _iso(t), "end": _iso(t + pd.Timedelta(hours=1)), "value": _kwh(v),
                   "p10": None, "p90": None, "type": "published"}
    for t, h in fc_hours.items():
        if t not in rows:
            rows[t] = {"start": _iso(t), "end": _iso(t + pd.Timedelta(hours=1)),
                       "value": _kwh(h["p50"]), "p10": _kwh(h.get("p10")),
                       "p90": _kwh(h.get("p90")), "type": "forecast"}
    return [rows[t] for t in sorted(rows)]


def cheapest_windows(rates: list[dict], after: pd.Timestamp,
                     hours: tuple[int, ...] = WINDOW_HOURS) -> list[dict]:
    """Cheapest block of consecutive hours for each length, starting at or after `after`."""
    future = [r for r in rates if pd.Timestamp(r["start"]) >= after.floor("1h")
              and r["value"] is not None]
    out = []
    for n in hours:
        best = None
        for i in range(len(future) - n + 1):
            block = future[i:i + n]
            # only truly consecutive hours
            if pd.Timestamp(block[-1]["start"]) - pd.Timestamp(block[0]["start"]) \
                    != pd.Timedelta(hours=n - 1):
                continue
            avg = sum(r["value"] for r in block) / n
            if best is None or avg < best["avg_value"]:
                best = {"hours": n, "start": block[0]["start"], "end": block[-1]["end"],
                        "avg_value": round(avg, 5),
                        "includes_forecast": any(r["type"] == "forecast" for r in block)}
        if best:
            out.append(best)
    return out


def build_feed(prices: pd.DataFrame, fc: dict, tz: str, zone: str, name: str,
               base_url: str = "") -> dict:
    rates = feed_rates(prices, fc, tz)
    issued = pd.Timestamp(fc.get("issued_at") or pd.Timestamp.now(tz="UTC"))
    if issued.tzinfo is None:
        issued = issued.tz_localize("UTC")
    return {
        "version": FEED_VERSION,
        "zone": zone,
        "name": name,
        "timezone": tz,
        "unit": "EUR/kWh",
        "price_basis": "wholesale day-ahead (excl. network fees, levies and tax)",
        "issued_at": _iso(issued),
        "forecast_day": fc.get("market_day"),
        "estimated": bool(fc.get("estimated")),
        "rates": rates,
        "cheapest_windows": cheapest_windows(rates, issued),
        "evcc_url": f"{base_url}/feed/{FEED_VERSION}/{zone}.evcc.json",
        "license": LICENSE,
        "docs": f"{base_url}/integrations",
    }


def write_feed(feed: dict, out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    zone = feed["zone"]
    (out_dir / f"{zone}.json").write_text(json.dumps(feed, separators=(",", ":")))
    evcc = [{k: r[k] for k in ("start", "end", "value")} for r in feed["rates"]]
    (out_dir / f"{zone}.evcc.json").write_text(json.dumps(evcc, separators=(",", ":")))


def write_feed_index(out_dir: Path, markets: list[dict], base_url: str = "") -> None:
    """markets: [{zone, name}] for every market that has a feed file."""
    items = [{"zone": m["zone"], "name": m["name"],
              "url": f"{base_url}/feed/{FEED_VERSION}/{m['zone']}.json",
              "evcc_url": f"{base_url}/feed/{FEED_VERSION}/{m['zone']}.evcc.json"}
             for m in markets if (out_dir / f"{m['zone']}.json").exists()]
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "index.json").write_text(json.dumps(
        {"version": FEED_VERSION, "markets": items, "license": LICENSE}, indent=1))
