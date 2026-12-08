import json

import pytest

pytest.importorskip("fastapi")
from fastapi.testclient import TestClient  # noqa: E402

from gridpulse.api import main  # noqa: E402


def test_api(tmp_path, monkeypatch):
    fc = {"market_day": "2026-12-09", "hours": [
        {"time": f"2026-12-08T{23 if h == 0 else h - 1:02d}:00:00+00:00".replace(
            "2026-12-08T", "2026-12-08T" if h == 0 else "2026-12-09T"),
         "p10": 1.0, "p50": float(10 + (h % 7)), "p90": 30.0, "naive": 12.0}
        for h in range(24)]}
    (tmp_path / "latest_forecast.json").write_text(json.dumps(fc))
    real = main._market
    monkeypatch.setattr(main, "_market", lambda zone: (real(zone)[0], tmp_path, tmp_path))
    c = TestClient(main.app)
    assert c.get("/health").json()["latest_forecast_day"]["DE-LU"] == "2026-12-09"
    assert "NL" in c.get("/markets").json()
    r = c.post("/schedule", json={"energy_mwh": 3, "max_power_mw": 1})
    assert r.status_code == 200 and r.json()["saving_eur"] >= 0
    assert c.post("/schedule", json={"start_hour": 10, "end_hour": 5}).status_code == 422
