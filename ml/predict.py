"""Unified T-48h leakage-guarded inference module for XGBoost + LightGBM models."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib
import lightgbm as lgb
import numpy as np
import pandas as pd
import xgboost as xgb
from sklearn.calibration import CalibratedClassifierCV
from xgboost import XGBClassifier

from ml.baselines import bayes_cost_threshold
from ml.calibration import eval_platt_1d
from ml.config import (
    ARTIFACTS_DIR,
    CUTOFF_DAYS,
    DEFAULT_FN_TO_FP_COST_RATIO,
    ELEVATED_RISK_LOG10_THRESHOLD,
    HIGH_RISK_LOG10_THRESHOLD,
)
from ml.data_loader import truncate_at_cutoff, validate_cdm_schema
from ml.features import build_event_features


def resolve_threshold(
    threshold_override: float | None = None,
    cost_ratio: float | None = None,
    default_cost_ratio: float = DEFAULT_FN_TO_FP_COST_RATIO,
) -> float:
    """Resolve decision threshold via exact override or 4-decimal Bayes rule 1 / (1 + R)."""
    if threshold_override is not None:
        return float(np.clip(float(threshold_override), 0.001, 0.99))
    ratio = float(default_cost_ratio) if cost_ratio is None else float(cost_ratio)
    return bayes_cost_threshold(ratio)


def decide_action(prob: float, threshold: float) -> str:
    """Compare full-precision probability against threshold to return 'MANOEUVRE' or 'SAFE'."""
    return "MANOEUVRE" if float(prob) >= float(threshold) else "SAFE"


def classify_risk_tier(prob: float, pred_log10: float, threshold: float) -> str:
    """Classify conjunction risk tier ('HIGH', 'ELEVATED', or 'NOMINAL') at full precision."""
    if float(prob) >= float(threshold) or float(pred_log10) >= HIGH_RISK_LOG10_THRESHOLD:
        return "HIGH"
    if float(prob) >= float(threshold) * 0.5 or float(pred_log10) >= ELEVATED_RISK_LOG10_THRESHOLD:
        return "ELEVATED"
    return "NOMINAL"


@dataclass(frozen=True)
class FeatureDriver:
    """Signed TreeSHAP attribution summary for an individual event prediction."""

    feature: str
    value: float
    importance: float
    z_score: float
    shap_value: float
    narrative: str


@dataclass(frozen=True)
class EventPrediction:
    """Dual-model T-48h conjunction risk prediction for one event_id."""

    event_id: str
    cdm_count_used: int
    dropped_post_cutoff_rows: int
    latest_time_to_tca: float
    last_risk: float
    max_risk: float
    last_miss_distance: float
    manoeuvre_probability: float
    predicted_final_log10_risk: float
    risk_ci_low: float
    risk_ci_high: float
    decision: str
    risk_tier: str
    decision_threshold: float
    key_drivers: list[FeatureDriver]
    prob_threshold_55: float = 0.0
    prob_threshold_65: float = 0.0
    lgbm_probability: float = 0.0


class _LightGBMTreeEvaluator:
    """Pure-NumPy LightGBM tree evaluator avoiding Windows native C-API predict crashes."""

    def __init__(self, model_dump: dict[str, Any]) -> None:
        self._trees: list[dict[str, Any]] = [
            tree["tree_structure"] for tree in model_dump.get("tree_info", [])
        ]
        self._average_output = bool(model_dump.get("average_output", False))

    def _eval_node(
        self,
        node: dict[str, Any],
        mat: np.ndarray,
        indices: np.ndarray,
        acc: np.ndarray,
    ) -> None:
        if "leaf_value" in node:
            acc[indices] += float(node["leaf_value"])
            return

        vals = mat[indices, int(node["split_feature"])]
        thr = float(node["threshold"])
        is_nan = np.isnan(vals)
        default_left = bool(node.get("default_left", True))
        go_left = (is_nan | (vals <= thr)) if default_left else (~is_nan & (vals <= thr))
        if go_left.any():
            self._eval_node(node["left_child"], mat, indices[go_left], acc)
        go_right = ~go_left
        if go_right.any():
            self._eval_node(node["right_child"], mat, indices[go_right], acc)

    def predict(self, mat: np.ndarray) -> np.ndarray:
        """Evaluate all regression trees on a 2D float64 feature matrix."""
        if len(mat) == 0:
            return np.empty(0, dtype=np.float64)
        acc = np.zeros(len(mat), dtype=np.float64)
        all_idx = np.arange(len(mat))
        for tree in self._trees:
            self._eval_node(tree, mat, all_idx, acc)
        if self._average_output and self._trees:
            acc /= float(len(self._trees))
        return acc


class ConjunctionPredictor:
    """Loads persisted XGBoost classifier and LightGBM regressor for T-48h inference."""

    def __init__(
        self,
        classifier: XGBClassifier,
        calibrated_classifier: CalibratedClassifierCV,
        regressor: _LightGBMTreeEvaluator,
        metadata: dict[str, Any],
    ) -> None:
        self._classifier = classifier
        self._calibrated_classifier = calibrated_classifier
        self._regressor = regressor
        self.metadata = metadata
        self.cutoff_days = float(metadata.get("cutoff_days", CUTOFF_DAYS))
        self.feature_columns: list[str] = list(metadata["feature_columns"])
        self.default_cost_ratio = float(
            metadata.get("metrics", {}).get("fn_to_fp_cost_ratio", 50.0)
        )
        self.default_threshold = float(metadata["metrics"]["tuned_threshold"])
        self.feature_means: dict[str, float] = dict(metadata.get("feature_means", {}))
        self.feature_stds: dict[str, float] = dict(metadata.get("feature_stds", {}))
        self.importances: dict[str, float] = dict(metadata.get("xgb_feature_importances", {}))
        self.residual_std = float(metadata.get("metrics", {}).get("regressor_rmse", 2.0))
        raw_cost_map = metadata.get("cost_ratio_thresholds", {})
        self.cost_ratio_thresholds: dict[float, float] = {
            float(k): float(v) for k, v in raw_cost_map.items()
        }
        self.stability_calibrators: dict[str, dict[str, float]] = {
            str(k): {str(pk): float(pv) for pk, pv in v.items()}
            for k, v in metadata.get("stability_calibrators", {}).items()
            if isinstance(v, dict)
        }

    def resolve_threshold(
        self,
        threshold_override: float | None = None,
        cost_ratio: float | None = None,
    ) -> float:
        """Resolve decision threshold via explicit override or exact Bayes rule 1 / (1 + R)."""
        return resolve_threshold(
            threshold_override=threshold_override,
            cost_ratio=cost_ratio,
            default_cost_ratio=self.default_cost_ratio,
        )

    @staticmethod
    def _describe_driver(col: str, val: float, shap_val: float) -> str:
        direction = "increases" if shap_val >= 0 else "reduces"
        if "slope" in col or "delta" in col:
            trend = "rising" if val > 0 else ("falling" if val < 0 else "flat")
            if "miss_distance" in col:
                trend = "widening" if val > 0 else ("closing" if val < 0 else "steady")
            return f"{col.replace('_', ' ').title()} {trend} ({val:+.2f}); {direction} risk"
        if "miss_distance" in col:
            return f"Miss distance at {val:.0f}m; {direction} collision risk"
        if "mahalanobis" in col:
            return f"Mahalanobis separation {val:.2f} sigma; {direction} risk"
        if "cov_shrinkage" in col:
            return f"Covariance shrinkage ratio {val:.2f}x; {direction} risk"
        if "sigma" in col or "cov_volume" in col:
            return f"Uncertainty term ({col}) = {val:.2f}; {direction} risk"
        if "risk" in col:
            return f"Pre-48h {col.replace('_', ' ')} = {val:.2f}; {direction} risk"
        return f"{col.replace('_', ' ')} = {val:.2f}; {direction} risk"

    def _compute_shap_drivers(
        self,
        row: pd.Series,
        shap_row: np.ndarray,
        top_k: int = 5,
    ) -> list[FeatureDriver]:
        """Rank top contributing features using exact signed XGBoost TreeSHAP values."""
        scored: list[tuple[float, FeatureDriver]] = []
        for idx, col in enumerate(self.feature_columns):
            val = float(row[col])
            mean = self.feature_means.get(col, 0.0)
            std = max(self.feature_stds.get(col, 1.0), 1e-6)
            z_score = float((val - mean) / std)
            imp = self.importances.get(col, 0.0)
            shap_val = float(shap_row[idx])
            scored.append(
                (
                    abs(shap_val),
                    FeatureDriver(
                        feature=col,
                        value=round(val, 4),
                        importance=round(imp, 4),
                        z_score=round(z_score, 2),
                        shap_value=round(shap_val, 4),
                        narrative=self._describe_driver(col, val, shap_val),
                    ),
                )
            )
        scored.sort(key=lambda item: item[0], reverse=True)
        return [driver for _, driver in scored[:top_k]]

    @classmethod
    def from_artifacts(cls, artifacts_dir: Path = ARTIFACTS_DIR) -> ConjunctionPredictor:
        """Load trained model artifacts from disk."""
        meta_path = artifacts_dir / "model_metadata.json"
        clf_path = artifacts_dir / "xgb_classifier.json"
        cal_path = artifacts_dir / "calibrated_classifier.joblib"
        reg_path = artifacts_dir / "lgb_regressor.txt"

        required = (meta_path, clf_path, cal_path, reg_path)
        if not all(path.exists() for path in required):
            raise FileNotFoundError(
                f"Model artifacts missing in {artifacts_dir}. Run `python -m ml.train` first."
            )

        metadata = json.loads(meta_path.read_text(encoding="utf-8"))
        booster = lgb.Booster(model_file=str(reg_path))
        regressor = _LightGBMTreeEvaluator(booster.dump_model())
        classifier = XGBClassifier(n_jobs=1)
        classifier.load_model(clf_path)
        calibrated_classifier: CalibratedClassifierCV = joblib.load(cal_path)
        return cls(
            classifier=classifier,
            calibrated_classifier=calibrated_classifier,
            regressor=regressor,
            metadata=metadata,
        )

    @staticmethod
    def _classify_tier(prob: float, pred_log10: float, threshold: float) -> str:
        return classify_risk_tier(prob, pred_log10, threshold)

    def predict_events(
        self,
        raw_df: pd.DataFrame,
        threshold_override: float | None = None,
        cost_ratio: float | None = None,
        compute_drivers: bool = True,
    ) -> list[EventPrediction]:
        """Enforce T-48h cutoff, engineer features, and run XGBoost + LightGBM + TreeSHAP."""
        validated = validate_cdm_schema(raw_df)
        truncated, dropped_rows = truncate_at_cutoff(validated, cutoff_days=self.cutoff_days)
        if truncated.empty:
            return []

        features_df = build_event_features(truncated, cutoff_days=self.cutoff_days)
        x_mat = np.ascontiguousarray(
            features_df[self.feature_columns].to_numpy(dtype=np.float64)
        )

        reg_preds = self._regressor.predict(x_mat)
        probs = self._calibrated_classifier.predict_proba(x_mat)[:, 1]
        best_iter = getattr(self._classifier, "best_iteration", None)
        iter_range = (0, int(best_iter) + 1) if best_iter is not None else (0, 0)
        margins = np.asarray(
            self._classifier.get_booster().predict(
                xgb.DMatrix(x_mat),
                output_margin=True,
                iteration_range=iter_range,
            ),
            dtype=np.float64,
        )

        cal_55 = self.stability_calibrators.get("threshold_minus_55")
        cal_65 = self.stability_calibrators.get("threshold_minus_65")
        cal_lgbm = self.stability_calibrators.get("lgbm_risk_to_prob")

        probs_55 = (
            np.minimum(probs, eval_platt_1d(margins, cal_55))
            if cal_55 is not None
            else np.clip(probs * 0.6, 0.0, 1.0)
        )
        probs_65 = (
            np.maximum(probs, eval_platt_1d(margins, cal_65))
            if cal_65 is not None
            else np.clip(probs * 1.4, 0.0, 1.0)
        )
        probs_lgbm = (
            eval_platt_1d(reg_preds, cal_lgbm)
            if cal_lgbm is not None
            else np.clip(1.0 / (1.0 + np.exp(-(reg_preds + 6.0))), 0.0, 1.0)
        )

        shap_contribs: np.ndarray | None = None
        if compute_drivers:
            shap_contribs = self._classifier.get_booster().predict(
                xgb.DMatrix(x_mat, feature_names=self.feature_columns),
                pred_contribs=True,
                iteration_range=iter_range,
            )

        threshold = self.resolve_threshold(
            threshold_override=threshold_override,
            cost_ratio=cost_ratio,
        )
        half_ci = 1.645 * self.residual_std

        # Count dropped post-cutoff rows per event accurately when multiple events are passed
        dropped_per_event = (
            validated.loc[validated["time_to_tca"] < self.cutoff_days]
            .groupby("event_id")
            .size()
            .to_dict()
        )
        single_event = len(features_df) == 1

        results: list[EventPrediction] = []
        for idx, row in features_df.iterrows():
            event_id = str(row["event_id"])
            prob = float(np.clip(probs[idx], 0.0, 1.0))
            p55 = min(prob, float(np.clip(probs_55[idx], 0.0, 1.0)))
            p65 = max(prob, float(np.clip(probs_65[idx], 0.0, 1.0)))
            plgb = float(np.clip(probs_lgbm[idx], 0.0, 1.0))
            pred_log10 = float(np.clip(reg_preds[idx], -30.0, 0.0))
            ci_low = float(np.clip(pred_log10 - half_ci, -30.0, 0.0))
            ci_high = float(np.clip(pred_log10 + half_ci, -30.0, 0.0))
            decision = decide_action(prob, threshold)
            tier = classify_risk_tier(prob, pred_log10, threshold)
            event_dropped = (
                dropped_rows if single_event else int(dropped_per_event.get(event_id, 0))
            )

            results.append(
                EventPrediction(
                    event_id=event_id,
                    cdm_count_used=int(row["cdm_count"]),
                    dropped_post_cutoff_rows=event_dropped,
                    latest_time_to_tca=round(float(row["latest_time_to_tca"]), 3),
                    last_risk=round(float(row["last_risk"]), 4),
                    max_risk=round(float(row["max_risk"]), 4),
                    last_miss_distance=round(float(row["last_miss_distance"]), 2),
                    manoeuvre_probability=prob,
                    predicted_final_log10_risk=round(pred_log10, 4),
                    risk_ci_low=round(ci_low, 4),
                    risk_ci_high=round(ci_high, 4),
                    decision=decision,
                    risk_tier=tier,
                    decision_threshold=threshold,
                    key_drivers=(
                        self._compute_shap_drivers(row, shap_contribs[idx])
                        if shap_contribs is not None
                        else []
                    ),
                    prob_threshold_55=p55,
                    prob_threshold_65=p65,
                    lgbm_probability=plgb,
                )
            )
        return results
