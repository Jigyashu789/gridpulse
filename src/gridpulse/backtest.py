"""Rolling-origin backtest: for each of the last N market days, train only on data available
before that day, forecast its hours, then score against what actually happened.

Two kinds of evaluation:
  - forecast accuracy: MAE / RMSE / skill vs naive baselines, P10-P90 interval coverage,
  - decision value: a daily flexible job scheduled on each forecast and paid at ACTUAL
    prices, compared with the 08:00-start routine and with perfect foresight.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

import numpy as np
import pandas as pd

from gridpulse import metrics as M
from gridpulse.features import feature_columns, market_day_index
from gridpulse.models.forecaster import PriceForecaster, naive_forecast, seasonal_naive
from gridpulse.optimize import Job, cost_eur, savings_capture, schedule_baseline, schedule_optimal

logger = logging.getLogger(__name__)


@dataclass
class BacktestResult:
    predictions: pd.DataFrame  # index target_time; y, p10, p50, p90, naive24, snaive
    daily_decisions: pd.DataFrame
    summary: dict


def run_backtest(feats: pd.DataFrame, days: int, tz: str, train_days: int = 365,
                 retrain_every: int = 7, quantiles=(0.1, 0.5, 0.9), max_iter: int = 400,
                 learning_rate: float = 0.05, job: Job | None = None) -> BacktestResult:
    job = job or Job(energy_mwh=4.0, max_power_mw=1.0)
    cols = feature_columns(feats)
    have_target = feats["price"].notna()
    last_day = feats.index[have_target].max().tz_convert(tz).normalize()
    test_days = [last_day - pd.Timedelta(days=i) for i in range(days - 1, -1, -1)]

    preds, decisions = [], []
    model: PriceForecaster | None = None
    for i, day in enumerate(test_days):
        idx = market_day_index(day.tz_localize(None), tz)
        day_start = idx[0]
        if model is None or i % retrain_every == 0:
            train = feats[(feats.index < day_start) &
                          (feats.index >= day_start - pd.Timedelta(days=train_days))]
            train = train[train["price"].notna()]
            if len(train) < 24 * 30:
                continue
            model = PriceForecaster(quantiles, max_iter=max_iter, learning_rate=learning_rate)
            model.fit(train[cols], train["price"])
        day_feats = feats.reindex(idx)
        if day_feats["price"].isna().all():
            continue
        p = model.predict(day_feats[cols])
        p["y"] = day_feats["price"]
        p["naive24"] = naive_forecast(day_feats)
        p["snaive"] = seasonal_naive(feats).reindex(idx)
        preds.append(p)

        # Decision value: a flexible job inside the market day.
        actual = p["y"]
        if actual.notna().sum() >= job.hours_needed():
            local8 = (day.tz_localize(None) + pd.Timedelta(hours=8)).tz_localize(tz)
            base_job = Job(job.energy_mwh, job.max_power_mw, window_start=local8.tz_convert("UTC"),
                           contiguous=True)
            row = {"day": day.date().isoformat()}
            row["cost_routine"] = cost_eur(schedule_baseline(actual, base_job), actual)
            row["cost_oracle"] = cost_eur(schedule_optimal(actual, job), actual)
            for name, fc in (("model", p["p50"]), ("naive", p["snaive"].fillna(p["naive24"]))):
                if fc.notna().sum() >= job.hours_needed():
                    row[f"cost_{name}"] = cost_eur(schedule_optimal(fc, job), actual)
            decisions.append(row)

    predictions = pd.concat(preds) if preds else pd.DataFrame()
    daily = pd.DataFrame(decisions)
    return BacktestResult(predictions, daily, summarize(predictions, daily, job, len(preds)))


def summarize(pred: pd.DataFrame, daily: pd.DataFrame, job: Job, n_days: int) -> dict:
    if pred.empty:
        return {"days": 0}
    out: dict = {
        "days": n_days,
        "hours": int(pred["y"].notna().sum()),
        "mae_model": M.mae(pred.y, pred.p50),
        "rmse_model": M.rmse(pred.y, pred.p50),
        "mae_naive24": M.mae(pred.y, pred.naive24),
        "mae_snaive": M.mae(pred.y, pred.snaive),
        "coverage_p10_p90": M.coverage(pred.y, pred.p10, pred.p90),
        "pinball_p10": M.pinball(pred.y, pred.p10, 0.1),
        "pinball_p90": M.pinball(pred.y, pred.p90, 0.9),
        "mean_price": float(pred.y.mean()),
    }
    best_naive = min(out["mae_naive24"], out["mae_snaive"])
    out["skill_vs_best_naive"] = M.skill(out["mae_model"], best_naive)
    if not daily.empty and "cost_model" in daily:
        n = len(daily)
        tot = daily[["cost_routine", "cost_oracle", "cost_model"]].sum()
        out["decision"] = {
            "job": f"{job.energy_mwh} MWh/day at <= {job.max_power_mw} MW",
            "days": n,
            "saving_vs_routine_eur": float(tot.cost_routine - tot.cost_model),
            "saving_vs_routine_pct": float(100 * (tot.cost_routine - tot.cost_model)
                                           / abs(tot.cost_routine)),
            "savings_capture": savings_capture(tot.cost_model, tot.cost_routine,
                                               tot.cost_oracle),
        }
        if "cost_naive" in daily:
            out["decision"]["savings_capture_naive"] = savings_capture(
                daily.cost_naive.sum(), tot.cost_routine, tot.cost_oracle)
    return {k: (round(v, 4) if isinstance(v, float) and not np.isnan(v) else v)
            for k, v in out.items()}
