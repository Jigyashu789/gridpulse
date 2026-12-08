import pandas as pd
import pytest

from gridpulse.config import WeatherPoint
from gridpulse.sources.energy_charts import (
    add_mix_metrics,
    canonical_generation,
    parse_series_response,
    price_column,
    to_hourly,
)
from gridpulse.sources.open_meteo import parse_multi_point


def test_parse_v2_envelope_and_quarter_hour_resampling():
    rows = [{"timestamp": f"2026-12-01T00:{m:02d}:00Z", "values": {"Day Ahead Auction (DE-LU)": v}}
            for m, v in zip((0, 15, 30, 45), (10, 20, 30, 40), strict=True)]
    df = parse_series_response({"data": rows})
    assert df.index.tz is not None and len(df) == 4
    hourly = to_hourly(price_column(df).to_frame("price"))
    assert hourly["price"].iloc[0] == pytest.approx(25.0)


def test_parse_v1_payload():
    payload = {"unix_seconds": [1764547200, 1764550800],
               "production_types": [{"name": "Wind onshore", "data": [100, 200]},
                                    {"name": "Fossil brown coal / lignite", "data": [50, None]}]}
    df = parse_series_response(payload)
    assert list(df.columns) == ["Wind onshore", "Fossil brown coal / lignite"]
    assert df.index[0] == pd.Timestamp("2025-12-01", tz="UTC")


def test_unknown_payload_raises():
    with pytest.raises(ValueError):
        parse_series_response({"foo": 1})


def test_canonical_generation_and_carbon_intensity():
    idx = pd.date_range("2026-12-01", periods=2, freq="1h", tz="UTC")
    raw = pd.DataFrame({"Wind onshore": [100, 100], "Fossil brown coal / lignite": [100, 0],
                        "Hydro Run-of-River": [5, 5], "Hydro water reservoir": [5, 5],
                        "Load": [500, 500]}, index=idx)
    gen = add_mix_metrics(canonical_generation(raw))
    assert gen["hydro"].iloc[0] == 10 and "load" in gen
    assert gen["carbon_intensity"].iloc[0] > gen["carbon_intensity"].iloc[1] == 0
    assert gen["renewable_share_calc"].iloc[1] == pytest.approx(1.0)


def test_open_meteo_multi_point_roles():
    times = ["2026-12-01T00:00", "2026-12-01T01:00"]
    def item(ws, rad, t):
        return {"hourly": {"time": times, "wind_speed_100m": [ws] * 2,
                           "shortwave_radiation": [rad] * 2, "temperature_2m": [t] * 2,
                           "cloud_cover": [50, 50]}}
    pts = [WeatherPoint(name="a", lat=0, lon=0, role="wind"),
           WeatherPoint(name="b", lat=0, lon=0, role="solar"),
           WeatherPoint(name="c", lat=0, lon=0, role="demand")]
    out = parse_multi_point([item(20, 0, 0), item(0, 400, 0), item(0, 0, 5)], pts)
    assert out["wind_power_index"].iloc[0] == pytest.approx(1.0)  # capped at rated speed
    assert out["solar_radiation"].iloc[0] == 400
    assert out["heating_degree"].iloc[0] == 10
