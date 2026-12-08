"""Cost-optimal scheduling of flexible electricity demand.

Typical users: a factory with shiftable processes (cement mills, electrolysers, cold storage,
pumps), an EV or e-truck fleet charging overnight, a data centre running batch jobs.

Given hourly prices (forecast), a job needing `energy_mwh` at up to `max_power_mw`, inside
a time window, the scheduler picks the cheapest hours:
  - flexible jobs (can pause): fractional knapsack on price -> provably optimal,
  - contiguous jobs (must run in one block): best sliding window.
Savings are reported against the usual "start at the beginning of the window" routine,
in EUR and tonnes of CO2 when a carbon-intensity series is available.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
import pandas as pd


@dataclass
class Job:
    energy_mwh: float
    max_power_mw: float
    window_start: pd.Timestamp | None = None
    window_end: pd.Timestamp | None = None  # exclusive
    contiguous: bool = False

    def hours_needed(self) -> float:
        return self.energy_mwh / self.max_power_mw


def _window(prices: pd.Series, job: Job) -> pd.Series:
    p = prices.dropna()
    if job.window_start is not None:
        p = p[p.index >= job.window_start]
    if job.window_end is not None:
        p = p[p.index < job.window_end]
    if job.hours_needed() > len(p) + 1e-9:
        raise ValueError(
            f"Job needs {job.hours_needed():.1f} h at {job.max_power_mw} MW but the window "
            f"has only {len(p)} priced hours"
        )
    return p


def _block(index: pd.DatetimeIndex, start: int, job: Job) -> pd.Series:
    """Full power from `start`, with the remainder in the last hour."""
    alloc = pd.Series(0.0, index=index)
    remaining = job.energy_mwh
    i = start
    while remaining > 1e-9:
        mw = min(job.max_power_mw, remaining)
        alloc.iloc[i] = mw
        remaining -= mw
        i += 1
    return alloc


def schedule_baseline(prices: pd.Series, job: Job) -> pd.Series:
    """Business-as-usual: run at full power from the start of the window."""
    p = _window(prices, job)
    return _block(p.index, 0, job)


def schedule_optimal(prices: pd.Series, job: Job) -> pd.Series:
    p = _window(prices, job)
    if job.contiguous:
        n = math.ceil(job.hours_needed() - 1e-9)
        best, best_cost = 0, float("inf")
        for start in range(0, len(p) - n + 1):
            cost = float((_block(p.index, start, job) * p).sum())
            if cost < best_cost:
                best, best_cost = start, cost
        return _block(p.index, best, job)
    alloc = pd.Series(0.0, index=p.index)
    remaining = job.energy_mwh
    for ts in p.sort_values(kind="stable").index:  # cheapest first
        if remaining <= 1e-9:
            break
        mw = min(job.max_power_mw, remaining)
        alloc[ts] = mw
        remaining -= mw
    return alloc


def cost_eur(schedule: pd.Series, prices: pd.Series) -> float:
    """MW in each hour x EUR/MWh = EUR (hourly resolution)."""
    return float((schedule * prices.reindex(schedule.index)).sum())


def emissions_t(schedule: pd.Series, carbon_g_per_kwh: pd.Series | None) -> float | None:
    """MWh x g/kWh = kg; / 1000 = tonnes."""
    if carbon_g_per_kwh is None:
        return None
    ci = carbon_g_per_kwh.reindex(schedule.index)
    if ci.isna().all():
        return None
    return float((schedule * ci.fillna(ci.mean())).sum() / 1000.0)


@dataclass
class ScheduleResult:
    schedule: pd.Series
    baseline: pd.Series
    cost_optimal: float
    cost_baseline: float
    saving_eur: float
    saving_pct: float
    co2_optimal_t: float | None
    co2_baseline_t: float | None

    def summary(self) -> dict:
        hours = self.schedule[self.schedule > 0]
        return {
            "cost_optimal_eur": round(self.cost_optimal, 2),
            "cost_baseline_eur": round(self.cost_baseline, 2),
            "saving_eur": round(self.saving_eur, 2),
            "saving_pct": round(self.saving_pct, 1),
            "co2_optimal_t": None if self.co2_optimal_t is None else round(self.co2_optimal_t, 3),
            "co2_baseline_t": None if self.co2_baseline_t is None
            else round(self.co2_baseline_t, 3),
            "run_hours_utc": [ts.isoformat() for ts in hours.index],
        }


def plan(prices: pd.Series, job: Job, evaluate_on: pd.Series | None = None,
         carbon: pd.Series | None = None,
         baseline_start: pd.Timestamp | None = None) -> ScheduleResult:
    """Schedule on `prices` (e.g. a forecast), evaluate cost on `evaluate_on` (e.g. actual
    prices, in a backtest) or on the same prices. The business-as-usual comparison runs as one
    block from `baseline_start` (default: the start of the job's window)."""
    truth = prices if evaluate_on is None else evaluate_on
    base_job = Job(job.energy_mwh, job.max_power_mw,
                   window_start=baseline_start or job.window_start,
                   window_end=job.window_end, contiguous=True)
    opt = schedule_optimal(prices, job)
    try:
        base = schedule_baseline(prices, base_job)
    except ValueError:  # not enough hours left after the routine start: start at window open
        base = schedule_baseline(prices, Job(job.energy_mwh, job.max_power_mw,
                                             job.window_start, job.window_end, True))
    c_opt, c_base = cost_eur(opt, truth), cost_eur(base, truth)
    saving = c_base - c_opt
    pct = 100 * saving / abs(c_base) if c_base else float("nan")
    return ScheduleResult(opt, base, c_opt, c_base, saving, pct,
                          emissions_t(opt, carbon), emissions_t(base, carbon))


def savings_capture(cost_model: float, cost_baseline: float, cost_oracle: float) -> float:
    """Share of the theoretically achievable saving (with perfect foresight) that the
    forecast-driven schedule actually realised."""
    possible = cost_baseline - cost_oracle
    return float((cost_baseline - cost_model) / possible) if possible > 1e-9 else float("nan")


__all__ = ["Job", "plan", "schedule_optimal", "schedule_baseline", "cost_eur", "emissions_t",
           "savings_capture", "ScheduleResult", "np"]
