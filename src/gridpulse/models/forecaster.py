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


class PriceForecaster:
    def __init__(self, quantiles=(0.1, 0.5, 0.9), max_iter: int = 400,
                 learning_rate: float = 0.05, random_state: int = 42) -> None:
        self.quantiles = tuple(sorted(quantiles))
        self.params = dict(max_iter=max_iter, learning_rate=learning_rate,
                           random_state=random_state)
        self.models: dict[float, HistGradientBoostingRegressor] = {}
        self.features: list[str] = []
        self.card: ModelCard | None = None

    def fit(self, X: pd.DataFrame, y: pd.Series) -> PriceForecaster:
        mask = y.notna()
        X, y = X.loc[mask], y.loc[mask]
        self.features = list(X.columns)
        cat_mask = [c in CATEGORICAL for c in self.features]
        for q in self.quantiles:
            model = HistGradientBoostingRegressor(
                loss="quantile", quantile=q, categorical_features=cat_mask,
                l2_regularization=1.0, max_leaf_nodes=31, min_samples_leaf=40,
                early_stopping=False, **self.params,
            )
            model.fit(X, y)
            self.models[q] = model
        self.card = ModelCard(
            trained_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
            n_train=int(len(y)),
            train_start=str(X.index.min()),
            train_end=str(X.index.max()),
            features=self.features,
            quantiles=list(self.quantiles),
            params=self.params,
        )
        return self

    def predict(self, X: pd.DataFrame) -> pd.DataFrame:
        X = X.reindex(columns=self.features)
        preds = np.column_stack([self.models[q].predict(X) for q in self.quantiles])
        preds = np.sort(preds, axis=1)  # no crossing quantiles
        cols = [f"p{int(round(q * 100))}" for q in self.quantiles]
        return pd.DataFrame(preds, index=X.index, columns=cols)

    def save(self, directory: str | Path) -> None:
        d = Path(directory)
        d.mkdir(parents=True, exist_ok=True)
        joblib.dump({"models": self.models, "features": self.features,
                     "quantiles": self.quantiles, "params": self.params}, d / "model.joblib")
        if self.card:
            (d / "model_card.json").write_text(json.dumps(asdict(self.card), indent=2))

    @classmethod
    def load(cls, directory: str | Path) -> PriceForecaster:
        d = Path(directory)
        blob = joblib.load(d / "model.joblib")
        obj = cls(quantiles=blob["quantiles"], **{k: v for k, v in blob["params"].items()})
        obj.models, obj.features = blob["models"], blob["features"]
        card = d / "model_card.json"
        if card.exists():
            obj.card = ModelCard(**json.loads(card.read_text()))
        return obj
