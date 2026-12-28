"""Price-source outages: detection, gap filling and forecasting from estimated prices."""

import numpy as np
import pandas as pd

from gridpulse.config import load_settings
from gridpulse.features import fill_price_gap, outage_columns
from gridpulse.pipeline import Pipeline, is_source_outage, seed_synthetic
from gridpulse.storage import TimeSeriesStore


def test_timeouts_and_dropped_connections_count_as_outage():
    for inner in (TimeoutError("The read operation timed out"),
                  RuntimeError("HTTPSConnectionPool(host='x'): Read timed out. (read timeout=60)"),
                  ConnectionError("Connection reset by peer"),
                  RuntimeError("503 from https://api.energy-charts.info/price")):
        try:
            try:
                raise inner
            except Exception as e:
                raise RuntimeError("Energy-Charts price failed") from e
        except RuntimeError as err:
            assert is_source_outage(err), inner
    assert not is_source_outage(KeyError("price"))
    assert not is_source_outage(ValueError("not enough rows"))


def test_fill_price_gap_uses_last_week_and_never_the_target_day():
    idx = pd.date_range("2026-12-01", periods=24 * 20, freq="1h", tz="UTC")
    hourly = pd.DataFrame({"price": np.arange(len(idx), dtype=float)}, index=idx)
    target = idx[24 * 18]
    hourly.loc[idx >= idx[24 * 15], "price"] = np.nan  # 3 days missing + target days
    out, n = fill_price_gap(hourly, target)
    assert n == 72
    t = idx[24 * 16]
    assert out.loc[t, "price"] == hourly.loc[t - pd.Timedelta(hours=168), "price"]
    assert out.loc[out.index >= target, "price"].isna().all()
    assert hourly.loc[t, "price"] != hourly.loc[t, "price"]  # input untouched (NaN)
    same, n0 = fill_price_gap(out, target)
    assert n0 == 0 and same is out


def test_outage_columns_drop_hourly_price_lags_but_keep_level():
    cols = ["price_lag_24", "price_mean_24", "price_mean_168", "price_std_168", "hour",
            "wind_power_index"]
    assert outage_columns(cols) == ["hour", "wind_power_index", "price_mean_168",
                                    "price_std_168"]


def test_daily_forecasts_from_estimates_when_source_is_down(tmp_path, monkeypatch):
    s = load_settings().for_market("DE-LU")
    store = TimeSeriesStore(tmp_path / "data")
    seed_synthetic(store)
    pipe = Pipeline(s, store, tmp_path / "art", tmp_path / "rep", tmp_path / "web")
    prices = store.read("prices")
    cut = prices.index.max() - pd.Timedelta(days=3)
    store._path("prices").unlink()  # the last 3 days never arrived
    store.upsert("prices", prices[prices.index <= cut])
    pipe.train()
    assert (tmp_path / "art" / "model_outage" / "model.joblib").exists()

    monkeypatch.setattr(pipe, "ingest_without_prices", lambda: None)
    monkeypatch.setattr(pipe, "evaluate", lambda: {})
    monkeypatch.setattr(pipe, "export_web", lambda: None)
    monkeypatch.setattr(pipe, "degraded_day",
                        lambda: (cut + pd.Timedelta(days=4)).tz_convert(pipe.tz).normalize()
                        .tz_localize(None))
    pipe.source_down = True
    result = pipe.daily()
    assert result["degraded"]
    fc = pipe.artifacts / "latest_forecast.json"
    import json

    out = json.loads(fc.read_text())
    assert out["estimated"]["missing_price_hours"] >= 72
    p50 = [h["p50"] for h in out["hours"]]
    assert len(p50) >= 23 and all(np.isfinite(p50))
