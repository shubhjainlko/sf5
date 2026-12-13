"""Offline artifact inference shared by benchmarking and the HTTP service."""

from dataclasses import dataclass
import logging

import numpy as np
import pandas as pd

from ml.features import CRITICAL, EventFeatures, extract_features, probability

LOGGER = logging.getLogger(__name__)
CALIBRATION_EPSILON = 1e-9

WARNINGS = {
    "SPARSE_HISTORY": "Fewer than three eligible CDMs.",
    "STALE_RISK": "Latest usable risk observation is more than 24 hours older than the cutoff.",
    "MISSING_RISK": "At least one eligible CDM is missing a usable risk value.",
    "MISSING_CRITICAL_FEATURES": "At least one latest miss distance, speed or radial uncertainty is missing.",
    "ABNORMAL_MEASUREMENTS": "At least one latest distance, speed or radial uncertainty is negative.",
    "OUT_OF_DISTRIBUTION": "At least two monitored features exceed a train-only extreme range.",
    "WIDE_PREDICTION_INTERVAL": "The conformal interval spans more than four log10 units.",
    "INTERVAL_CROSSES_RISK_THRESHOLD": "Plausible recorded risks span the research threshold.",
    "MODEL_DISAGREEMENT": "Direct and residual regressions differ by over two log10 units.",
    "NEAR_DECISION_THRESHOLD": "Danger probability is within ten percent of the action threshold on the odds scale.",
    "CALIBRATION_INSUFFICIENT": "The independent calibration set had too few examples in at least one class.",
}


def logit(scores: np.ndarray) -> np.ndarray:
    clipped = np.clip(scores, CALIBRATION_EPSILON, 1 - CALIBRATION_EPSILON)
    return np.log(clipped / (1 - clipped))


def calibrated_scores(model: dict, frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray]:
    raw = model["classifier"].predict_proba(frame)[:, 1]
    calibrator = model["calibrator"]
    if calibrator is None:
        scores = raw
    elif hasattr(calibrator, "predict_proba"):
        scores = calibrator.predict_proba(logit(raw).reshape(-1, 1))[:, 1]
    else:
        # IsotonicRegression fit on logit or raw scores
        scores = calibrator.predict(logit(raw))
    return np.clip(scores, CALIBRATION_EPSILON, 1 - CALIBRATION_EPSILON), raw


def risk_estimates(model: dict, frame: pd.DataFrame) -> dict[str, np.ndarray]:
    baseline = frame["risk_latest"].to_numpy()
    direct = model["direct"].predict(frame)
    floor_clip = model.get("target_floor_clip")
    if floor_clip is not None:
        baseline_clipped = np.clip(baseline, float(floor_clip), 0.0)
        residual = baseline_clipped + model["residual"].predict(frame)
        return {
            "latest_cdm": baseline,
            "direct": np.clip(direct, float(floor_clip), 0.0),
            "residual": np.clip(residual, float(floor_clip), 0.0),
        }
    residual = baseline + model["residual"].predict(frame)
    return {"latest_cdm": baseline, "direct": np.minimum(direct, 0.0), "residual": np.minimum(residual, 0.0)}


def lgbm_exceedance_probability(model: dict, pred_log10: np.ndarray, threshold_log10: float = -6.0) -> np.ndarray:
    """Compute P(r_final >= threshold_log10) from point forecast and empirical validation residuals."""
    preds = np.asarray(pred_log10, dtype=float)
    resids = model.get("validation_residuals")
    if resids is None or len(resids) == 0:
        radius = float(model.get("conformal_radius", 1.0))
        resids = np.linspace(-radius, radius, 201)
    sorted_resids = np.asarray(resids, dtype=float)
    cutoffs = float(threshold_log10) - preds
    cdf = np.searchsorted(sorted_resids, cutoffs, side="right") / float(len(sorted_resids))
    return np.clip(1.0 - cdf, CALIBRATION_EPSILON, 1.0 - CALIBRATION_EPSILON)


@dataclass
class Forecast:
    score: np.ndarray
    raw_score: np.ndarray
    estimates: dict[str, np.ndarray]
    lower: np.ndarray
    upper: np.ndarray


def forecast_frame(model: dict, frame: pd.DataFrame) -> Forecast:
    frame = frame.reindex(columns=model["features"])
    scores, raw = calibrated_scores(model, frame)
    estimates = risk_estimates(model, frame)
    selected = estimates[model["risk_model"]]
    if "residual_q05" in model and "residual_q95" in model:
        q05 = min(float(model["residual_q05"]), 0.0)
        q95 = max(float(model["residual_q95"]), 0.0)
        lower = selected + q05
        upper = np.minimum(selected + q95, 0.0)
    else:
        radius = model["conformal_radius"]
        lower = selected - radius
        upper = np.minimum(selected + radius, 0.0)
    return Forecast(scores, raw, estimates, lower, upper)


def quality_warnings(model: dict, features: dict, score: float, low: float, high: float,
                     direct: float, residual: float) -> list[str]:
    warnings = []
    critical = [features[f"{name}_latest"] for name in CRITICAL]
    if features["cdm_count"] < 3:
        warnings.append("SPARSE_HISTORY")
    if features["cdm_risk_freshness_hours"] > 24:
        warnings.append("STALE_RISK")
    if features["risk_missing_fraction"] > 0:
        warnings.append("MISSING_RISK")
    if not all(np.isfinite(critical)):
        warnings.append("MISSING_CRITICAL_FEATURES")
    if any(value < 0 for value in critical):
        warnings.append("ABNORMAL_MEASUREMENTS")
    outliers = sum(not lo <= features[name] <= hi for name, (lo, hi) in model["quality_bounds"].items()
                   if np.isfinite(features[name]))
    if outliers >= 2:
        warnings.append("OUT_OF_DISTRIBUTION")
    if high - low > 4:
        warnings.append("WIDE_PREDICTION_INTERVAL")
    if low < model["risk_threshold"] <= high:
        warnings.append("INTERVAL_CROSSES_RISK_THRESHOLD")
    if abs(direct - residual) > 2:
        warnings.append("MODEL_DISAGREEMENT")
    if abs(logit(np.array([score]))[0] - logit(np.array([model["decision_threshold"]]))[0]) < np.log(1.1):
        warnings.append("NEAR_DECISION_THRESHOLD")
    if model["calibrator"] is None:
        warnings.append("CALIBRATION_INSUFFICIENT")
    return warnings


def predict(model: dict, event_id: str, rows: pd.DataFrame,
            explainer: "Explainer | None" = None) -> tuple[dict, EventFeatures]:
    event = extract_features(rows, model["horizon_hours"], model["risk_threshold"])
    frame = pd.DataFrame([event.values], columns=model["features"], dtype=float)
    forecast = forecast_frame(model, frame)
    score = float(forecast.score[0])
    latest = float(forecast.estimates["latest_cdm"][0])
    final = float(forecast.estimates[model["risk_model"]][0])
    low, high = float(forecast.lower[0]), float(forecast.upper[0])
    manoeuvre = score >= model["decision_threshold"]
    warnings = quality_warnings(model, event.values, score, low, high,
                                forecast.estimates["direct"][0], forecast.estimates["residual"][0])
    return {
        "event_id": event_id,
        "horizon_hours": model["horizon_hours"],
        "cutoff_time_to_tca_hours": model["horizon_hours"],
        "eligible_cdm_count": len(event.rows),
        "latest_observed_risk_log10": latest,
        "latest_observed_risk_probability": probability(latest),
        "predicted_final_risk_log10": final,
        "predicted_final_risk_probability": probability(final),
        "dangerous_event_probability": score,
        "probability_calibration": model["calibration_method"],
        "recommendation_confidence": ((score if manoeuvre else 1 - score)
                                      if model["calibrator"] is not None else None),
        "prediction_interval": {"lower_log10": low, "upper_log10": high,
                                "lower_probability": probability(low), "upper_probability": probability(high),
                                "nominal_coverage": model["coverage"], "method": "split_conformal_log10"},
        "recommendation": "MANOEUVRE" if manoeuvre else "NO_MANOEUVRE",
        "physical_risk_threshold_log10": model["risk_threshold"],
        "physical_risk_threshold_probability": probability(model["risk_threshold"]),
        "decision_threshold": model["decision_threshold"],
        "miss_cost": model["miss_cost"],
        "unnecessary_cost": model["unnecessary_cost"],
        "data_quality_warnings": warnings,
        "human_review_required": bool(warnings),
        "model_version": model["version"],
        "model_name": model["classifier_name"],
        "risk_model_name": model["risk_model"],
        "advisory": True,
        "explanation": explainer.explain(event.values) if explainer else None,
    }, event


class Explainer:
    """Use model-native SHAP where possible and report the actual output scale."""

    def __init__(self, bundle: dict):
        self.bundle = bundle
        self.pipeline = bundle["classifier"]
        self.estimator = self.pipeline.named_steps["model"]
        self.tree_explainer = None
        if bundle["classifier_name"] in ("random_forest", "hist_gradient_boosting"):
            try:
                import shap

                self.tree_explainer = shap.TreeExplainer(self.estimator)
            except Exception as error:
                LOGGER.warning("Tree SHAP unavailable for %s: %s", bundle["version"], error)

    def contributions(self, frame: pd.DataFrame) -> tuple[np.ndarray, str, str, float]:
        transformed = self.pipeline[:-1].transform(frame)
        reference = pd.DataFrame([self.bundle["feature_reference"]], columns=frame.columns, dtype=float)
        if self.bundle["classifier_name"] == "xgboost":
            from xgboost import DMatrix

            output = self.estimator.get_booster().predict(DMatrix(transformed), pred_contribs=True)[0]
            return output[:-1], "tree_shap_xgboost", "uncalibrated_log_odds", float(output[-1])
        if self.bundle["classifier_name"] == "logistic_regression":
            coefficients = self.estimator.coef_[0]
            background = self.pipeline[:-1].transform(reference)[0]
            contributions = (transformed[0] - background) * coefficients
            base = self.estimator.intercept_[0] + background @ coefficients
            return contributions, "linear_shap_training_mean", "uncalibrated_log_odds", float(base)
        if self.tree_explainer is not None:
            try:
                explanation = self.tree_explainer(transformed)
                values = explanation.values[0]
                if values.ndim == 2:
                    return values[:, 1], "tree_shap", "uncalibrated_probability", float(explanation.base_values[0, 1])
                return values, "tree_shap", "uncalibrated_log_odds", float(explanation.base_values[0])
            except Exception as error:
                LOGGER.warning("Tree SHAP failed for %s: %s", self.bundle["version"], error)
        perturbed = np.repeat(frame.to_numpy(), frame.shape[1], axis=0)
        np.fill_diagonal(perturbed, reference.to_numpy()[0])
        alternatives = pd.DataFrame(perturbed, columns=frame.columns)
        observed = float(self.pipeline.predict_proba(frame)[0, 1])
        impacts = observed - self.pipeline.predict_proba(alternatives)[:, 1]
        base = float(self.pipeline.predict_proba(reference)[0, 1])
        return impacts, "single_feature_reference_replacement", "uncalibrated_probability", base

    def explain(self, values: dict[str, float]) -> dict:
        frame = pd.DataFrame([values], columns=self.bundle["features"], dtype=float)
        impacts, method, scale, base = self.contributions(frame)
        indexes = np.argsort(-np.abs(impacts), kind="stable")[:8]
        factors = []
        for index in indexes:
            name = frame.columns[index]
            value = values[name]
            change = float(impacts[index])
            direction = "increases" if change > 0 else "decreases" if change < 0 else "neutral"
            label = name.replace("_", " ").capitalize()
            text = (f"{label} {direction} the classifier score relative to its reference."
                    if direction != "neutral" else f"{label} has zero contribution for this event.")
            factors.append({"feature": name, "value": value if np.isfinite(value) else None,
                            "contribution": change, "direction": direction, "description": text})
        return {
            "method": method, "scale": scale, "reference_output": base,
            "model_version": self.bundle["version"], "main_contributing_factors": factors,
            "global_importance": self.bundle["global_importance"],
            "interpretation": "Contributions describe model associations with the classifier score.",
        }
