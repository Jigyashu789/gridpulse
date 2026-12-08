from datetime import date

import numpy as np
import pandas as pd
import pytest

from gridpulse import metrics as M
from gridpulse.briefing import make_briefing
from gridpulse.config import LLMSettings
from gridpulse.features import PRICE_LAGS, build_features, feature_columns
from gridpulse.holidays import easter_sunday, is_holiday
from gridpulse.monitoring import drift_check, live_metrics, score_forecast_log
from gridpulse.optimize import Job, plan, savings_capture, schedule_optimal
from gridpulse.storage import TimeSeriesStore


def test_holidays():
    assert easter_sunday(2026) == date(2026, 4, 5)
    assert is_holiday(date(2026, 4, 6))       # Easter Monday
    assert is_holiday(date(2026, 10, 3))      # German Unity Day
    assert not is_holiday(date(2026, 10, 5))
    assert is_holiday(date(2026, 7, 14), "FR") and not is_holiday(date(2026, 7, 14), "DE")
    assert is_holiday(date(2026, 4, 27), "NL")        # King's Day
    assert is_holiday(date(2026, 6, 4), "AT")         # Corpus Christi (Easter + 60)
    assert is_holiday(date(2026, 7, 21), "BE")
    assert not is_holiday(date(2026, 1, 1), "XX")
    assert is_holiday(date(2026, 6, 19), "SE")         # Midsummer Eve 2026 (Friday)
    assert is_holiday(date(2026, 5, 17), "NO") and is_holiday(date(2026, 8, 20), "HU")
    assert is_holiday(date(2026, 6, 4), "PL")          # Corpus Christi
    assert is_holiday(date(2026, 4, 2), "DK")          # Maundy Thursday


def test_settings_scope_each_market():
    from gridpulse.config import load_settings
    s = load_settings()
    assert {"DE-LU", "NL", "BE", "AT", "FR"} <= set(s.zones)
    nl = s.for_market("NL")
    assert nl.market.timezone == "Europe/Amsterdam" and nl.model.dir.endswith("/NL")
    assert all(p.role in {"wind", "solar", "demand"} for p in nl.weather.points)
    with pytest.raises(KeyError):
        s.for_market("XX")


def test_store_upsert_new_values_win(tmp_path):
    store = TimeSeriesStore(tmp_path)
    idx = pd.date_range("2026-12-01", periods=3, freq="1h", tz="UTC")
    store.upsert("prices", pd.DataFrame({"price": [1.0, 2.0, np.nan]}, index=idx))
    store.upsert("prices", pd.DataFrame({"price": [9.0, 3.0]}, index=idx[1:]))
    got = store.read("prices")["price"].tolist()
    assert got == [1.0, 9.0, 3.0]


def test_features_have_no_same_day_leakage(market):
    feats = build_features(market, "Europe/Berlin", "DE")
    cols = feature_columns(feats)
    assert "price" not in cols
    # Perturbing the price at hour t must not change any feature at hour t.
    t = feats.index[400]
    bumped = market.copy()
    bumped.loc[t, "price"] += 1000
    f2 = build_features(bumped, "Europe/Berlin", "DE")
    pd.testing.assert_series_equal(feats.loc[t, cols], f2.loc[t, cols])
    assert min(PRICE_LAGS) >= 24


def _prices(vals):
    return pd.Series(vals, index=pd.date_range("2026-12-01", periods=len(vals), freq="1h",
                                               tz="UTC"), dtype=float)


def test_flexible_schedule_picks_cheapest_hours():
    p = _prices([50, 10, 40, 5, 60, 20])
    s = schedule_optimal(p, Job(energy_mwh=2.5, max_power_mw=1.0))
    assert s.sum() == pytest.approx(2.5)
    assert s.iloc[3] == 1 and s.iloc[1] == 1 and s.iloc[5] == 0.5


def test_contiguous_schedule_is_brute_force_optimal():
    p = _prices([50, 10, 40, 5, 6, 60])
    s = schedule_optimal(p, Job(2, 1, contiguous=True))
    assert list(s[s > 0].index) == list(p.index[3:5])


def test_plan_reports_saving_and_capture():
    p = _prices([50, 10, 40, 5, 60, 20])
    r = plan(p, Job(2, 1), baseline_start=p.index[0])
    assert r.saving_eur == pytest.approx((50 + 10) - (5 + 10))
    assert savings_capture(15, 60, 15) == pytest.approx(1.0)


def test_plan_falls_back_when_routine_start_too_late():
    p = _prices([50, 10, 40, 5])
    r = plan(p, Job(3, 1), baseline_start=p.index[2])
    assert r.baseline.sum() == pytest.approx(3)


def test_metrics():
    y, yhat = np.array([1.0, 2, 3]), np.array([2.0, 2, 2])
    assert M.mae(y, yhat) == pytest.approx(2 / 3)
    assert M.skill(5, 10) == pytest.approx(0.5)
    assert M.coverage(y, y - 1, y + 1) == 1.0
    assert M.pinball(y, y, 0.5) == 0


def test_monitoring_and_drift():
    t = pd.date_range("2026-12-01", periods=48, freq="1h", tz="UTC")
    log = pd.DataFrame({"issued_at": t[0], "target_time": t, "p10": 0.0, "p50": 10.0,
                        "p90": 20.0, "naive": 30.0})
    actual = pd.Series(12.0, index=t)
    scored = score_forecast_log(log, actual)
    live = live_metrics(scored, now=t[-1])
    assert live["status"] == "ok" and live["mae"] == pytest.approx(2.0)
    assert live["coverage_p10_p90"] == 1.0
    assert drift_check(live, backtest_mae=1.0, factor=1.5)["alert"]
    assert not drift_check(live, backtest_mae=2.0, factor=1.5)["alert"]


def test_briefing_template_fallback_without_key(monkeypatch):
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    idx = pd.date_range("2026-12-08T23:00", periods=24, freq="1h", tz="UTC")
    fc = pd.DataFrame({"p10": 5.0, "p50": np.linspace(10, 100, 24), "p90": 120.0}, index=idx)
    out = make_briefing(fc, "Europe/Berlin", LLMSettings())
    assert out["source"] == "template" and "2026-12-09" in out["text"]


def test_error_paths_scenarios_and_cvar():
    import numpy as np

    from gridpulse.risk import cvar, error_paths, scenarios
    idx = pd.date_range("2026-11-30T23:00", periods=72, freq="1h", tz="UTC")
    pred = pd.DataFrame({"p10": 80.0, "p50": 100.0, "p90": 120.0, "y": 110.0}, index=idx)
    days, paths = error_paths(pred, "Europe/Berlin")
    assert len(days) == 3 and paths.shape == (3, 24)
    assert np.allclose(paths, 0.25)                       # (110 - 100) / 40
    sc = scenarios([80] * 24, [100] * 24, [120] * 24, paths)
    assert np.allclose(sc, 110.0)
    assert cvar(np.arange(10.0), 0.9) == 9.0 and cvar(np.arange(10.0), 0.8) == 8.5


def test_risk_calibration_on_synthetic_backtest(market):
    from gridpulse.backtest import run_backtest
    from gridpulse.risk import calibration
    res = run_backtest(build_features(market), days=14, tz="Europe/Berlin", train_days=90,
                       retrain_every=7, quantiles=(0.1, 0.5, 0.9), max_iter=60,
                       learning_rate=0.08)
    cal = calibration(res.predictions, "Europe/Berlin")
    assert cal["days"] >= 13 and 0.0 <= cal["coverage_80"] <= 1.0
