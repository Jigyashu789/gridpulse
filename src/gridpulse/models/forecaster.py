"""Quantile gradient-boosting price forecaster plus the baselines it must beat.

One HistGradientBoostingRegressor per quantile (P10 / P50 / P90): fast on CPU, handles
missing values natively (generation data arrives late), and gives calibrated-ish intervals
that the scheduler uses for risk-aware decisions.
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

CATEGORICAL = ["hour", "dow", "month"]


def naive_forecast(feats: pd.DataFrame, lag: int = 24) -> pd.Series:
    """Same hour yesterday (lag 24) or last week (lag 168)."""
    return feats[f"price_lag_{lag}"]


def seasonal_naive(feats: pd.DataFrame) -> pd.Series:
    """Weekdays use yesterday; Mondays and the day after an off-day use last week's
    same day, a common strong baseline in electricity price forecasting."""
    use_week = (feats["dow"] == 0) | (feats["is_offday"].shift(24).fillna(0) == 1)
    return feats["price_lag_24"].where(~use_week, feats["price_lag_168"])


@dataclass
class ModelCard:
    trained_at: str
    n_train: int
    train_start: str
    train_end: str
    features: list[str]
    quantiles: list[float]
    params: dict = field(default_factory=dict)
    backtest: dict = field(default_factory=dict)


LEVEL, SCALE = "price_mean_168", "price_std_168"
MIN_SCALE = 5.0  # EUR/MWh


def _price_like(col: str) -> bool:
    return col.startswith("price_lag_") or col in ("price_mean_24", "price_max_24",
                                                   "price_min_24")


class PriceForecaster:
    """Quantile GBMs. With `normalize`, prices are modelled relative to the trailing weekly
    level and volatility (both known at forecast time): z = (price - level) / scale. Trees
    cannot extrapolate beyond the training range, so this is what keeps the model usable
    through regime shifts such as a doubling of the price level."""

    def __init__(self, quantiles=(0.1, 0.5, 0.9), max_iter: int = 400,
                 learning_rate: float = 0.05, random_state: int = 42,
                 normalize: bool = True, calibrate_hours: int = 24 * 28) -> None:
        self.normalize = normalize
        self.calibrate_hours = calibrate_hours
        self.q_hat = 0.0  # conformal widening of the outer quantiles (model units)
        self.quantiles = tuple(sorted(quantiles))
        self.params = dict(max_iter=max_iter, learning_rate=learning_rate,
                           random_state=random_state)
        self.models: dict[float, HistGradientBoostingRegressor] = {}
        self.features: list[str] = []
        self.card: ModelCard | None = None

    def _transform(self, X: pd.DataFrame):
        if not (self.normalize and LEVEL in X and SCALE in X):
            return X, None, None
        level = X[LEVEL]
        scale = X[SCALE].clip(lower=MIN_SCALE)
        Xn = X.copy()
        for c in X.columns:
            if _price_like(c):
                Xn[c] = (X[c] - level) / scale
        if "price_std_24" in X:
            Xn["price_std_24"] = X["price_std_24"] / scale
        return Xn, level, scale

    def fit(self, X: pd.DataFrame, y: pd.Series) -> PriceForecaster:
        mask = y.notna()
        if self.normalize and LEVEL in X and SCALE in X:
            mask &= X[LEVEL].notna() & X[SCALE].notna()
        else:
            self.normalize = False
        X, y = X.loc[mask], y.loc[mask]
        self.features = list(X.columns)
        X, level, scale = self._transform(X)
        if level is not None:
            y = (y - level) / scale
        self.q_hat = self._conformal(X, y)
        self._fit_models(X, y)
        self.card = ModelCard(
            trained_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
            n_train=int(len(y)),
            train_start=str(X.index.min()),
            train_end=str(X.index.max()),
            features=self.features,
            quantiles=list(self.quantiles),
            params=self.params | {"normalize": self.normalize,
                                   "conformal_q_hat": round(self.q_hat, 4)},
        )
        return self

    def _fit_models(self, X: pd.DataFrame, y: pd.Series) -> None:
        cat_mask = [c in CATEGORICAL for c in X.columns]
        self.models = {}
        for q in self.quantiles:
            model = HistGradientBoostingRegressor(
                loss="quantile", quantile=q, categorical_features=cat_mask,
                l2_regularization=1.0, max_leaf_nodes=31, min_samples_leaf=40,
                early_stopping=False, **self.params,
            )
            model.fit(X, y)
            self.models[q] = model

    def _conformal(self, X: pd.DataFrame, y: pd.Series) -> float:
        """Conformalized quantile regression (Romano et al., 2019): fit on all but the most
        recent `calibrate_hours`, score how far held-out prices fall outside the outer
        quantiles, and widen the interval by the finite-sample-corrected quantile of those
        scores so the nominal coverage holds on recent data."""
        n_cal = self.calibrate_hours
        if n_cal <= 0 or len(y) < 3 * n_cal or len(self.quantiles) < 2:
            return 0.0
        self._fit_models(X.iloc[:-n_cal], y.iloc[:-n_cal])
        Xc, yc = X.iloc[-n_cal:], y.iloc[-n_cal:].to_numpy()
        lo = self.models[self.quantiles[0]].predict(Xc)
        hi = self.models[self.quantiles[-1]].predict(Xc)
        scores = np.maximum(lo - yc, yc - hi)
        target = self.quantiles[-1] - self.quantiles[0]
        level = min(1.0, np.ceil((len(scores) + 1) * target) / len(scores))
        return float(max(0.0, np.quantile(scores, level)))

    def predict(self, X: pd.DataFrame) -> pd.DataFrame:
        X = X.reindex(columns=self.features)
        Xt, level, scale = self._transform(X)
        preds = np.column_stack([self.models[q].predict(Xt) for q in self.quantiles])
        preds[:, 0] -= self.q_hat
        preds[:, -1] += self.q_hat
        if level is not None:
            lv = level.fillna(level.mean()).to_numpy()[:, None]
            sc = scale.fillna(scale.mean()).to_numpy()[:, None]
            preds = preds * sc + lv
        preds = np.sort(preds, axis=1)  # no crossing quantiles
        cols = [f"p{int(round(q * 100))}" for q in self.quantiles]
        return pd.DataFrame(preds, index=X.index, columns=cols)

    def save(self, directory: str | Path) -> None:
        d = Path(directory)
        d.mkdir(parents=True, exist_ok=True)
        joblib.dump({"models": self.models, "features": self.features,
                     "quantiles": self.quantiles, "params": self.params,
                     "normalize": self.normalize, "q_hat": self.q_hat}, d / "model.joblib")
        if self.card:
            (d / "model_card.json").write_text(json.dumps(asdict(self.card), indent=2))

    @classmethod
    def load(cls, directory: str | Path) -> PriceForecaster:
        d = Path(directory)
        blob = joblib.load(d / "model.joblib")
        obj = cls(quantiles=blob["quantiles"], **{k: v for k, v in blob["params"].items()})
        obj.models, obj.features = blob["models"], blob["features"]
        obj.normalize = blob.get("normalize", False)
        obj.q_hat = blob.get("q_hat", 0.0)
        card = d / "model_card.json"
        if card.exists():
            obj.card = ModelCard(**json.loads(card.read_text()))
        return obj
