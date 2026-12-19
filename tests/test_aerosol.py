"""CAMS aerosol source, features and the A/B experiment logic (offline)."""

import numpy as np
import pandas as pd

from gridpulse.config import WeatherPoint, load_settings
from gridpulse.experiments import bootstrap_ci, compare_arms
from gridpulse.features import build_features
from gridpulse.sources.air_quality import aerosol_points, parse_air_quality

PTS = [WeatherPoint(name="a", lat=48.1, lon=11.6, role="solar"),
       WeatherPoint(name="b", lat=49.0, lon=8.4, role="solar")]


def _item(aod, dust):
    times = [f"2026-04-01T{h:02d}:00" for h in range(7)]
    return {"hourly": {"time": times, "aerosol_optical_depth": aod, "dust": dust}}


def test_parse_averages_points_and_fills_three_hourly_gaps():
    payload = [_item([0.2, None, None, 0.5, None, None, 0.8], [10] * 7),
               _item([0.4, None, None, 0.7, None, None, 1.0], [30] * 7)]
    out = parse_air_quality(payload, PTS)
    assert list(out.columns) == ["aod", "dust"]
    assert abs(out["aod"].iloc[0] - 0.3) < 1e-9 and abs(out["aod"].iloc[1] - 0.4) < 1e-9
    assert out["dust"].iloc[3] == 20
    assert out.index.tz is not None


def test_aerosol_points_prefers_solar():
    pts = PTS + [WeatherPoint(name="w", lat=54, lon=9, role="wind")]
    assert [p.name for p in aerosol_points(pts)] == ["a", "b"]
    wind_only = [WeatherPoint(name="w", lat=54, lon=9, role="wind")]
    assert aerosol_points(wind_only) == wind_only


def test_features_add_dimmed_solar_only_with_aerosol():
    idx = pd.date_range("2026-04-01", periods=24 * 10, freq="1h", tz="UTC")
    hourly = pd.DataFrame({"price": 80.0, "solar_radiation": 500.0, "wind_power_index": 0.3},
                          index=idx)
    assert "solar_dimmed" not in build_features(hourly)
    hourly["aod"], hourly["dust"] = 0.5, 40.0
    f = build_features(hourly)
    assert {"aod", "dust", "solar_dimmed"} <= set(f)
    assert abs(f["solar_dimmed"].iloc[0] - 500 * np.exp(-0.5)) < 1e-9


def test_bootstrap_ci_detects_consistent_gain():
    lo, hi = bootstrap_ci(np.full(40, 2.0) + np.random.default_rng(1).normal(0, 0.5, 40))
    assert 1.5 < lo < 2.0 < hi < 2.5
    assert np.isnan(bootstrap_ci(np.array([1.0, 2.0]))[0])


def _arms(gain_on_dusty: float):
    idx = pd.date_range("2026-03-01", periods=24 * 60, freq="1h", tz="UTC")
    rng = np.random.default_rng(0)
    y = 80 + rng.normal(0, 10, len(idx))
    aod = pd.Series(0.1, index=idx)
    dusty_days = pd.Series(idx.normalize()).isin(idx.normalize().unique()[::10]).to_numpy()
    aod[dusty_days] = 0.9
    base_err = rng.normal(0, 8, len(idx))
    treat_err = base_err.copy()
    treat_err[dusty_days] *= (1 - gain_on_dusty)
    base = pd.DataFrame({"y": y, "p50": y + base_err}, index=idx)
    treat = pd.DataFrame({"y": y, "p50": y + treat_err}, index=idx)
    return base, treat, aod


def test_compare_arms_recommends_when_dusty_days_clearly_improve():
    base, treat, aod = _arms(gain_on_dusty=0.6)
    r = compare_arms(base, treat, aod, "Europe/Berlin")
    assert r["dusty_days"]["improvement_pct"] > 30
    assert r["dusty_days"]["significant"]
    assert r["recommendation"] == "enable"


def test_compare_arms_keeps_off_without_gain():
    base, treat, aod = _arms(gain_on_dusty=0.0)
    r = compare_arms(base, treat, aod, "Europe/Berlin")
    assert r["overall"]["improvement_pct"] == 0
    assert r["recommendation"] == "keep off"


def test_per_market_aerosol_override():
    s = load_settings()
    assert s.for_market("DE-LU").model.use_aerosol is False
    s.markets[0].use_aerosol = True
    assert s.for_market(s.markets[0].bidding_zone).model.use_aerosol is True


def test_experiment_end_to_end_on_synthetic_data(tmp_path, monkeypatch):
    import json

    from gridpulse import experiments
    from gridpulse.pipeline import Pipeline, seed_synthetic
    from gridpulse.storage import TimeSeriesStore

    s = load_settings().for_market("DE-LU")
    store = TimeSeriesStore(tmp_path / "data")
    seed_synthetic(store)
    pipe = Pipeline(s, store, tmp_path / "art", tmp_path / "rep", tmp_path / "web")
    idx = store.read("prices").index
    aod = pd.Series(0.15 + 0.6 * (idx.dayofyear % 13 == 0), index=idx)

    def fake_fetch(days=None):
        store.upsert("aerosol", pd.DataFrame({"aod": aod, "dust": aod * 50}))
        return len(aod)

    monkeypatch.setattr(pipe, "fetch_aerosol", fake_fetch)
    r = experiments.aerosol_experiment(pipe, days=14, retrain_every=7)
    assert r["recommendation"] in {"enable", "keep off"}
    assert r["overall"]["days"] > 0 and r["aerosol_coverage"] > 0.9
    saved = json.loads((tmp_path / "rep" / "experiment_aerosol.json").read_text())
    assert saved["bidding_zone"] == "DE-LU"
    md = experiments.render_aerosol_report(tmp_path, ["rep"])
    assert "| rep |" in md


def test_switching_aerosol_on_triggers_retrain(tmp_path):
    from gridpulse.pipeline import Pipeline, seed_synthetic
    from gridpulse.storage import TimeSeriesStore

    s = load_settings().for_market("DE-LU")
    store = TimeSeriesStore(tmp_path / "data")
    seed_synthetic(store)
    pipe = Pipeline(s, store, tmp_path / "art", tmp_path / "rep", tmp_path / "web")
    pipe.train()
    assert not pipe.inputs_changed()
    idx = store.read("prices").index
    store.upsert("aerosol", pd.DataFrame({"aod": 0.2, "dust": 5.0}, index=idx))
    assert not pipe.inputs_changed()  # data present but switched off: same inputs
    pipe.s.model.use_aerosol = True
    assert pipe.inputs_changed()
    pipe.train()
    assert not pipe.inputs_changed()
