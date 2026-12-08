"""Production monitoring: every published forecast is logged, then scored once the actual
prices arrive. Live accuracy is compared with the backtest to detect drift (e.g. a market
regime change, a broken data feed)."""

from __future__ import annotations

import pandas as pd

from gridpulse import metrics as M


def score_forecast_log(log: pd.DataFrame, actual: pd.Series) -> pd.DataFrame:
    """Join logged forecasts (issued_at, target_time, p10, p50, p90, naive) with actuals."""
    if log.empty:
        return log
    scored = log.copy()
    scored["actual"] = actual.reindex(pd.DatetimeIndex(scored["target_time"])).to_numpy()
    scored["abs_err"] = (scored["actual"] - scored["p50"]).abs()
    if "naive" in scored:
        scored["abs_err_naive"] = (scored["actual"] - scored["naive"]).abs()
    scored["in_band"] = (scored["actual"] >= scored["p10"]) & (scored["actual"] <= scored["p90"])
    return scored[scored["actual"].notna()]


def live_metrics(scored: pd.DataFrame, now: pd.Timestamp, window_days: int = 7) -> dict:
    if scored.empty:
        return {"status": "no_scored_forecasts"}
    recent = scored[scored["target_time"] >= now - pd.Timedelta(days=window_days)]
    if recent.empty:
        return {"status": "no_recent_forecasts", "scored_total": int(len(scored))}
    out = {
        "status": "ok",
        "window_days": window_days,
        "hours": int(len(recent)),
        "mae": round(float(recent["abs_err"].mean()), 3),
        "coverage_p10_p90": round(float(recent["in_band"].mean()), 3),
        "scored_total": int(len(scored)),
    }
    if "abs_err_naive" in recent and recent["abs_err_naive"].notna().any():
        naive = float(recent["abs_err_naive"].mean())
        out["mae_naive"] = round(naive, 3)
        out["skill_vs_naive"] = round(M.skill(out["mae"], naive), 3)
    return out


def drift_check(live: dict, backtest_mae: float | None, factor: float) -> dict:
    """Alert when live MAE is `factor` x worse than the backtest MAE."""
    if live.get("status") != "ok" or not backtest_mae:
        return {"alert": False, "reason": "insufficient data"}
    ratio = live["mae"] / backtest_mae
    return {
        "alert": bool(ratio > factor),
        "ratio": round(ratio, 2),
        "reason": f"live MAE {live['mae']:.1f} vs backtest {backtest_mae:.1f} EUR/MWh",
    }
