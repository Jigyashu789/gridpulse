"""MCP server: lets AI assistants (Claude Desktop, IDE agents, ...) use GridPulse.

    python -m gridpulse.mcp_server            # stdio transport

Tools read the per-market bundles the pipeline publishes (local ``web/data`` when run from
the repository, otherwise the live site set in GRIDPULSE_URL).
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import requests

try:  # MCP Python SDK 2.x
    from mcp.server.mcpserver import MCPServer as _Server
except ImportError:  # 1.x
    from mcp.server.fastmcp import FastMCP as _Server

from gridpulse.config import PROJECT_ROOT
from gridpulse.fleet import Slot, Vehicle, optimise

SITE = os.environ.get("GRIDPULSE_URL", "https://gridpulse-ev.vercel.app").rstrip("/")
LOCAL = PROJECT_ROOT / "web" / "data"
mcp = _Server("gridpulse")


def _load(rel: str) -> dict:
    path = LOCAL / rel
    if path.exists():
        return json.loads(Path(path).read_text())
    r = requests.get(f"{SITE}/data/{rel}", timeout=20)
    r.raise_for_status()
    return r.json()


@mcp.tool()
def list_markets() -> list[dict]:
    """Supported day-ahead markets with their latest forecast day."""
    return _load("markets.json")["markets"]


@mcp.tool()
def price_forecast(market: str = "DE-LU") -> dict:
    """Tomorrow's hourly day-ahead price forecast (EUR/MWh, P10/P50/P90) for a market, plus
    backtest accuracy and the weather drivers behind the forecast."""
    d = _load(f"{market}/site.json")
    s = (d.get("backtest") or {}).get("summary") or {}
    keys = ("days", "mae_model", "mae_naive24", "coverage_p10_p90")
    return {"market": market, "market_day": d["forecast"]["market_day"], "timezone": d["timezone"],
            "hours": d["forecast"]["hours"], "drivers": d.get("drivers"),
            "backtest": {k: s.get(k) for k in keys}}


@mcp.tool()
def plan_fleet(vehicles: list[dict], grid_kw: float, market: str = "DE-LU") -> dict:
    """Cost-optimal charging plan for a depot tonight. vehicles: [{name, arrive (hour 0-23),
    depart (hour; earlier than arrive = next morning), kwh, kw}]. Uses tonight's published
    day-ahead prices and tomorrow's P50 forecast; never exceeds grid_kw."""
    d = _load(f"{market}/site.json")
    horizon = d["horizon"]
    import pandas as pd  # local import keeps tool start-up light

    tz = d["timezone"]
    times = pd.to_datetime([h["time"] for h in horizon], utc=True).tz_convert(tz)
    day0 = times[0].date()
    slots = [Slot(day=0 if t.date() == day0 else 1, hour=t.hour, price=h["price"])
             for t, h in zip(times, horizon, strict=True)]
    fleet = [Vehicle(str(v.get("name", f"Vehicle {i + 1}")), int(v["arrive"]), int(v["depart"]),
                     float(v["kwh"]), float(v["kw"])) for i, v in enumerate(vehicles)]
    plan = optimise(fleet, slots, float(grid_kw))
    labels = [f"{'today' if s.day == 0 else 'tomorrow'} {s.hour:02d}:00" for s in slots]
    for p in plan["vehicles"]:
        p["schedule"] = {labels[j]: kw for j, kw in enumerate(p.pop("kw_by_slot")) if kw > 1e-6}
    plan.pop("load_kw")
    plan.update(market=market, prices="published day-ahead tonight, P50 forecast tomorrow")
    return plan


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()
