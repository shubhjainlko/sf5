"""Sklearn-compatible log-odds adapter for Platt calibration on raw XGBoost margins."""

from __future__ import annotations

from collections.abc import Mapping

import numpy as np
import xgboost as xgb
from sklearn.base import BaseEstimator, ClassifierMixin
from sklearn.linear_model import LogisticRegression
from xgboost import XGBClassifier


class XGBLogitAdapter(BaseEstimator, ClassifierMixin):  # type: ignore[misc]
    """Wraps a fitted XGBClassifier to expose unbounded log-odds via decision_function."""

    def __init__(
        self,
        booster_model: XGBClassifier,
        feature_names: list[str] | None = None,
    ) -> None:
        self.booster_model = booster_model
        self.feature_names = feature_names
        self.classes_ = np.array([0, 1], dtype=int)

    def fit(self, X: np.ndarray, y: np.ndarray) -> XGBLogitAdapter:
        """No-op fit stub for sklearn Estimator interface (wrapped via FrozenEstimator)."""
        self.classes_ = np.unique(y)
        return self

    def decision_function(self, X: np.ndarray) -> np.ndarray:
        """Return raw log-odds margin sliced to best_iteration when early stopping was used."""
        arr = np.ascontiguousarray(X, dtype=np.float64)
        best_iter = getattr(self.booster_model, "best_iteration", None)
        iter_range = (0, int(best_iter) + 1) if best_iter is not None else (0, 0)
        dmat = xgb.DMatrix(arr)
        margins = self.booster_model.get_booster().predict(
            dmat,
            output_margin=True,
            iteration_range=iter_range,
        )
        return np.asarray(margins, dtype=np.float64)

    def predict_proba(self, X: np.ndarray) -> np.ndarray:
        """Return uncalibrated XGBClassifier probabilities."""
        arr = np.ascontiguousarray(X, dtype=np.float64)
        return np.asarray(self.booster_model.predict_proba(arr), dtype=np.float64)

    def predict(self, X: np.ndarray) -> np.ndarray:
        """Return binary class predictions from raw probabilities."""
        return (self.predict_proba(X)[:, 1] >= 0.5).astype(int)


def fit_platt_1d(scores: np.ndarray, targets: np.ndarray) -> dict[str, float]:
    """Fit an unregularized 1D Platt sigmoid P(y=1 | score) on held-out calibration targets."""
    arr = np.asarray(scores, dtype=np.float64).reshape(-1, 1)
    y = np.asarray(targets, dtype=int)
    unique = np.unique(y)
    if len(unique) < 2:
        prob = float(unique[0]) if len(unique) == 1 else 0.5
        clipped = float(np.clip(prob, 1e-4, 1.0 - 1e-4))
        return {"coef": 0.0, "intercept": round(float(np.log(clipped / (1.0 - clipped))), 6)}
    lr = LogisticRegression(C=1e6, solver="lbfgs", max_iter=1000)
    lr.fit(arr, y)
    return {
        "coef": round(float(lr.coef_[0, 0]), 6),
        "intercept": round(float(lr.intercept_[0]), 6),
    }


def eval_platt_1d(scores: np.ndarray, params: Mapping[str, float]) -> np.ndarray:
    """Evaluate 1D Platt sigmoid P(y=1 | score) cleanly without numeric overflow."""
    arr = np.asarray(scores, dtype=np.float64)
    logits = np.clip(float(params["coef"]) * arr + float(params["intercept"]), -40.0, 40.0)
    return np.asarray(1.0 / (1.0 + np.exp(-logits)), dtype=np.float64)
