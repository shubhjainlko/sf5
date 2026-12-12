"""Baseline models, Bayes cost threshold, and core classification metric helpers."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import RandomForestClassifier
from sklearn.frozen import FrozenEstimator
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from ml.config import HIGH_RISK_LOG10_THRESHOLD


def bayes_cost_threshold(fn_to_fp_cost_ratio: float) -> float:
    """Return exact Bayes cost-optimal threshold P(high-risk) >= 1 / (1 + R)."""
    return round(float(np.clip(1.0 / (1.0 + float(fn_to_fp_cost_ratio)), 0.001, 0.99)), 4)


def compute_f2(tp: int, fp: int, fn: int) -> float:
    """Compute F2 score weighting recall 4x relative to precision."""
    denom = 5 * tp + 4 * fn + fp
    return float((5 * tp) / denom) if denom > 0 else 0.0


_compute_f2 = compute_f2


def compute_confusion_counts(y_true: np.ndarray, y_pred: np.ndarray) -> tuple[int, int, int, int]:
    """Return integer confusion counts (tn, fp, fn, tp) for binary labels [0, 1]."""
    tn, fp, fn, tp = (
        int(v) for v in confusion_matrix(y_true, y_pred, labels=[0, 1]).ravel()
    )
    return tn, fp, fn, tp


class PersistenceBaseline:
    """Operational T-48h persistence baseline flagging when latest pre-48h log10(risk) >= -6.0."""

    def __init__(self, risk_threshold: float = HIGH_RISK_LOG10_THRESHOLD) -> None:
        self.risk_threshold = float(risk_threshold)

    def fit(self, X: Any = None, y: Any = None) -> PersistenceBaseline:
        """No-op fit for sklearn-style estimator compatibility."""
        return self

    @staticmethod
    def _extract_last_risk(
        X: pd.DataFrame | np.ndarray | Sequence[float],
    ) -> np.ndarray:
        if isinstance(X, pd.DataFrame):
            if "last_risk" in X.columns:
                return np.asarray(X["last_risk"], dtype=np.float64)
            if "risk" in X.columns:
                return np.asarray(X["risk"], dtype=np.float64)
            raise KeyError("DataFrame must contain 'last_risk' or 'risk' column.")
        arr = np.asarray(X, dtype=np.float64)
        if arr.ndim == 2:
            raise ValueError("Pass a 1D last_risk array or DataFrame with 'last_risk' column.")
        return arr

    def predict_risk(self, X: pd.DataFrame | np.ndarray | Sequence[float]) -> np.ndarray:
        """Return predicted final log10(risk) equal to the latest pre-48h log10(risk)."""
        return self._extract_last_risk(X)

    def predict_proba(self, X: pd.DataFrame | np.ndarray | Sequence[float]) -> np.ndarray:
        """Convert latest pre-48h log10(risk) to clipped probability pairs [P(safe), P(high)]."""
        last_risk = self._extract_last_risk(X)
        p_pos = np.clip(np.power(10.0, last_risk), 0.0, 1.0)
        return np.column_stack([1.0 - p_pos, p_pos])

    def predict(self, X: pd.DataFrame | np.ndarray | Sequence[float]) -> np.ndarray:
        """Predict binary high-risk label from latest pre-48h log10(risk) >= risk_threshold."""
        last_risk = self._extract_last_risk(X)
        return (last_risk >= self.risk_threshold).astype(int)


def fit_platt_calibrated_baseline(
    estimator: BaseEstimator,
    x_train: np.ndarray,
    y_train: np.ndarray,
    x_cal: np.ndarray,
    y_cal: np.ndarray,
) -> CalibratedClassifierCV:
    """Fit a baseline classifier on train split and Platt-calibrate on disjoint cal split."""
    estimator.fit(x_train, y_train)
    calibrated = CalibratedClassifierCV(estimator=FrozenEstimator(estimator), method="sigmoid")
    calibrated.fit(x_cal, y_cal)
    return calibrated


def build_logistic_regression_baseline(seed: int = 42) -> Pipeline:
    """Create standardized class-balanced Logistic Regression baseline pipeline."""
    return Pipeline(
        [
            ("scaler", StandardScaler()),
            ("lr", LogisticRegression(class_weight="balanced", max_iter=1000, random_state=seed)),
        ]
    )


def build_random_forest_baseline(seed: int = 42, n_jobs: int = 1) -> RandomForestClassifier:
    """Create class-balanced Random Forest baseline classifier."""
    return RandomForestClassifier(
        n_estimators=200,
        max_depth=8,
        min_samples_leaf=5,
        class_weight="balanced_subsample",
        random_state=seed,
        n_jobs=n_jobs,
    )


@dataclass(frozen=True)
class BaselineModels:
    """Trained Logistic Regression, Random Forest, and Persistence baseline models."""

    logistic_regression: CalibratedClassifierCV
    random_forest: CalibratedClassifierCV
    persistence: PersistenceBaseline


def train_baseline_models(
    x_train: np.ndarray,
    y_train: np.ndarray,
    x_cal: np.ndarray,
    y_cal: np.ndarray,
    seed: int = 42,
    n_jobs: int = 1,
) -> BaselineModels:
    """Train and Platt-calibrate Logistic Regression and Random Forest baselines."""
    lr_cal = fit_platt_calibrated_baseline(
        build_logistic_regression_baseline(seed=seed),
        x_train,
        y_train,
        x_cal,
        y_cal,
    )
    rf_cal = fit_platt_calibrated_baseline(
        build_random_forest_baseline(seed=seed, n_jobs=n_jobs),
        x_train,
        y_train,
        x_cal,
        y_cal,
    )
    return BaselineModels(
        logistic_regression=lr_cal,
        random_forest=rf_cal,
        persistence=PersistenceBaseline(risk_threshold=HIGH_RISK_LOG10_THRESHOLD),
    )
