"""Forecast metrics. Electricity prices can be zero or negative, so percentage errors
(MAPE) are meaningless; MAE, RMSE and skill versus a naive baseline are used instead."""

from __future__ import annotations

import numpy as np
import pandas as pd


def mae(y, yhat) -> float:
    d = (pd.Series(y) - pd.Series(yhat)).dropna()
    return float(d.abs().mean()) if len(d) else float("nan")


def rmse(y, yhat) -> float:
    d = (pd.Series(y) - pd.Series(yhat)).dropna()
    return float(np.sqrt((d**2).mean())) if len(d) else float("nan")


def skill(mae_model: float, mae_baseline: float) -> float:
    """1 - MAE_model / MAE_baseline. 0.2 means 20% lower error than the baseline."""
    return float(1 - mae_model / mae_baseline) if mae_baseline else float("nan")


def coverage(y, lo, hi) -> float:
    df = pd.DataFrame({"y": y, "lo": lo, "hi": hi}).dropna()
    return float(((df.y >= df.lo) & (df.y <= df.hi)).mean()) if len(df) else float("nan")


def pinball(y, q_pred, q: float) -> float:
    df = pd.DataFrame({"y": y, "p": q_pred}).dropna()
    diff = df.y - df.p
    return float(np.maximum(q * diff, (q - 1) * diff).mean()) if len(df) else float("nan")
