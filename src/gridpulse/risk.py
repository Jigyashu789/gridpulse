"""Price scenarios for risk-aware planning.

Forecast errors are strongly correlated within a day (a missed wind front shifts many hours
together), so sampling each hour independently from P10/P90 understates risk. Instead we
take whole-day error paths from the backtest, normalised by that day's forecast band:

    z[h] = (actual[h] - p50[h]) / (p90[h] - p10[h])

and build tomorrow's scenarios as p50 + z * (p90 - p10). ``calibration`` checks on held-out
days whether the resulting plan-cost intervals actually cover the realised cost.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from gridpulse.optimize import Job, cost_eur, schedule_optimal

MIN_BAND = 1.0  # EUR/MWh, avoids dividing by a collapsed band


def error_paths(pred: pd.DataFrame, tz: str) -> tuple[list[str], np.ndarray]:
    """Normalised error path per complete 24-hour market day in a backtest frame with
    columns y, p10, p50, p90 (UTC index). Returns (days, array[n_days, 24])."""
    df = pred.dropna(subset=["y", "p10", "p50", "p90"]).copy()
    band = (df["p90"] - df["p10"]).clip(lower=MIN_BAND)
    df["z"] = (df["y"] - df["p50"]) / band
    df["day"] = df.index.tz_convert(tz).date
    days, rows = [], []
    for day, g in df.groupby("day"):
        if len(g) == 24:
            days.append(str(day))
            rows.append(g["z"].to_numpy())
    return days, np.array(rows).reshape(-1, 24)


def scenarios(p10, p50, p90, paths: np.ndarray) -> np.ndarray:
    """Price scenarios [n_paths, n_hours] for one forecast day."""
    p10, p50, p90 = (np.asarray(a, dtype=float) for a in (p10, p50, p90))
    n = len(p50)
    z = paths[:, :n] if paths.shape[1] >= n else np.pad(paths, ((0, 0), (0, n - paths.shape[1])),
                                                       mode="edge")
    return p50 + z * np.clip(p90 - p10, MIN_BAND, None)


def cvar(costs: np.ndarray, alpha: float = 0.9) -> float:
    """Mean of the worst (1 - alpha) share of outcomes."""
    c = np.sort(np.asarray(costs, dtype=float))
    k = max(1, int(np.ceil(len(c) * (1 - alpha))))
    return float(c[-k:].mean())


def calibration(pred: pd.DataFrame, tz: str, job: Job | None = None) -> dict:
    """Leave-one-day-out check: plan the job on each day's P50, predict the cost interval
    from the other days' error paths, and count how often the realised cost (at actual
    prices) falls inside the 80% interval."""
    job = job or Job(energy_mwh=4.0, max_power_mw=1.0)
    days, paths = error_paths(pred, tz)
    if len(days) < 10:
        return {"days": len(days)}
    pred = pred.copy()
    local_day = pred.index.tz_convert(tz).date
    inside, widths, rel_err = [], [], []
    for i, day in enumerate(days):
        g = pred[local_day == pd.Timestamp(day).date()]
        sched = schedule_optimal(g["p50"], job)
        realised = cost_eur(sched, g["y"])
        others = np.delete(paths, i, axis=0)
        sc = scenarios(g["p10"], g["p50"], g["p90"], others)
        costs = sc @ sched.reindex(g.index).fillna(0).to_numpy()
        lo, hi = np.quantile(costs, [0.1, 0.9])
        inside.append(lo <= realised <= hi)
        widths.append(hi - lo)
        rel_err.append(abs(np.median(costs) - realised) / max(abs(realised), 1e-6))
    return {
        "days": len(days),
        "job": f"{job.energy_mwh:g} MWh/day at <= {job.max_power_mw:g} MW",
        "coverage_80": round(float(np.mean(inside)), 3),
        "mean_interval_width_eur": round(float(np.mean(widths)), 1),
        "median_abs_pct_error": round(100 * float(np.median(rel_err)), 1),
    }
