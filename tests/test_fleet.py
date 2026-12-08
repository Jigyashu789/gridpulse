import json
import random
import shutil
import subprocess
from pathlib import Path

import pytest

from gridpulse.fleet import Slot, Vehicle, availability, optimise

ROOT = Path(__file__).resolve().parents[1]


def _slots(prices):
    return [Slot(day=0 if i < 12 else 1, hour=(12 + i) % 24, price=p) for i, p in enumerate(prices)]


def test_availability_and_cheapest_hours():
    prices = [200.0] * 24
    prices[14], prices[15] = 10.0, 20.0
    slots = _slots(prices)
    assert len(availability(Vehicle("v", 18, 6, 20, 11), slots)) == 12
    plan = optimise([Vehicle("v", 18, 6, 20, 11)], slots, 1000)
    row = plan["vehicles"][0]["kw_by_slot"]
    assert row[14] == pytest.approx(11) and row[15] == pytest.approx(9)


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_python_port_matches_javascript_optimiser():
    rng = random.Random(7)
    prices = [round(rng.uniform(-20, 300), 2) for _ in range(36)]
    slots = [Slot(day=0 if i < 12 else 1, hour=(12 + i) % 24, price=p)
             for i, p in enumerate(prices)]
    fleet = [Vehicle(f"v{i}", rng.randint(14, 22), rng.randint(4, 9), rng.randint(20, 120),
                     rng.choice([11, 22, 50]))
             for i in range(12)]
    py = optimise(fleet, slots, 120)
    script = f"""
const P=require({json.dumps(str(ROOT / 'web' / 'planner-core.js'))});
const hours={json.dumps([s.__dict__ for s in slots])};
const fleet={json.dumps([v.__dict__ for v in fleet])};
const p=P.optimise(fleet,hours,120);
console.log(JSON.stringify({{cost:p.cost, peak:p.peakKw, kwh:p.per.map(x=>x.kwh)}}));"""
    out = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True)
    js = json.loads(out.stdout)
    assert py["cost_eur"] == pytest.approx(js["cost"], abs=0.02)
    assert [v["kwh"] for v in py["vehicles"]] == pytest.approx(js["kwh"], abs=1e-3)


def test_mcp_tools_on_published_bundle():
    pytest.importorskip("mcp")
    from gridpulse import mcp_server
    if not (mcp_server.LOCAL / "DE-LU" / "site.json").exists():
        pytest.skip("no published bundle")
    assert any(m["zone"] == "DE-LU" for m in mcp_server.list_markets())
    fc = mcp_server.price_forecast("DE-LU")
    assert len(fc["hours"]) >= 23
    van = {"name": "Van 1", "arrive": 18, "depart": 6, "kwh": 50, "kw": 11}
    plan = mcp_server.plan_fleet([van], grid_kw=50)
    v = plan["vehicles"][0]
    assert v["kwh"] == pytest.approx(50) and v["short_kwh"] == 0 and v["schedule"]
