import json

import pytest

from gridpulse.backtest import run_backtest
from gridpulse.config import load_settings
from gridpulse.dashboard import forecast_frame, plan_job
from gridpulse.features import build_features, feature_columns
from gridpulse.models.forecaster import PriceForecaster
from gridpulse.pipeline import Pipeline, seed_synthetic
from gridpulse.storage import TimeSeriesStore


def test_forecaster_quantiles_sorted_and_roundtrip(market, tmp_path):
    feats = build_features(market).dropna(subset=["price", "price_lag_168"])
    X, y = feats[feature_columns(feats)], feats["price"]
    m = PriceForecaster(max_iter=60).fit(X.iloc[:-48], y.iloc[:-48])
    pred = m.predict(X.iloc[-48:])
    assert (pred["p10"] <= pred["p50"]).all() and (pred["p50"] <= pred["p90"]).all()
    m.save(tmp_path)
    again = PriceForecaster.load(tmp_path).predict(X.iloc[-48:])
    assert again.equals(pred)


def test_backtest_beats_naive(market):
    feats = build_features(market)
    res = run_backtest(feats, days=10, tz="Europe/Berlin", train_days=90, retrain_every=7,
                       quantiles=(0.1, 0.5, 0.9), max_iter=80, learning_rate=0.08)
    s = res.summary
    assert s["days"] == 10
    assert s["mae_model"] < min(s["mae_naive24"], s["mae_snaive"])


def test_pipeline_end_to_end_on_synthetic(tmp_path, monkeypatch):
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    settings = load_settings().for_market("DE-LU")
    settings.model.max_iter = 80
    store = TimeSeriesStore(tmp_path / "data")
    pipe = Pipeline(settings, store, tmp_path / "artifacts", tmp_path / "reports",
                    tmp_path / "web")
    seed_synthetic(store, days=150)
    pipe.train()
    out = pipe.daily(ingest=False)
    fc = json.loads((tmp_path / "artifacts/latest_forecast.json").read_text())
    assert out["forecast_day"] == fc["market_day"] and len(fc["hours"]) in (23, 24, 25)
    assert fc["example_schedule"]["saving_eur"] >= 0
    assert store.read_log("forecast_log").shape[0] == len(fc["hours"])

    site = json.loads((tmp_path / "web/site.json").read_text())
    assert site["forecast"]["market_day"] == fc["market_day"] and site["market"]["time"]

    res = plan_job(forecast_frame(fc), "Europe/Berlin", 3, 1, 6, 22, True, False)
    assert res["summary"]["saving_eur"] >= 0
    assert res["chart"]["optimal_mw"].sum() == pytest.approx(3)


def test_source_outage_detection():
    from gridpulse.pipeline import is_source_outage

    try:
        try:
            raise RuntimeError("503 from https://api.energy-charts.info/v2/price")
        except RuntimeError as inner:
            raise RuntimeError("Energy-Charts price failed") from inner
    except RuntimeError as err:
        assert is_source_outage(err)
    assert not is_source_outage(ValueError("not enough history to train"))
    assert not is_source_outage(PermissionError("licence is not CC BY"))


def test_cli_stops_early_when_source_is_down(monkeypatch):
    from gridpulse import pipeline as pl

    calls = []

    def boom(self):
        calls.append(self)
        raise RuntimeError("Energy-Charts price failed") from RuntimeError("503 from https://x/price")

    monkeypatch.setattr(pl.Pipeline, "ingest", boom)
    monkeypatch.setattr(pl, "write_market_index", lambda settings: None)
    assert pl.main(["ingest", "--market", "DE-LU,NL,BE,AT"]) == 1
    assert len(calls) == pl.SOURCE_DOWN_AFTER
