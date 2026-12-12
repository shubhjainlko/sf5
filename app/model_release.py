"""Checksum-verified loading of the selective 48-hour classifier release."""

from hashlib import file_digest
from importlib.metadata import version
import json
import os
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from ml import features
from ml.inference import CALIBRATION_EPSILON, logit

CLASSIFIER_NAME = "catboost_persistence_gate"
CALIBRATION_METHOD = "post_gate_sigmoid"
THREADS = min(4, os.process_cpu_count() or 1)


def sha256(path: Path) -> str:
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


def checked_file(directory: Path, record: dict) -> Path:
    path = (directory / record["path"]).resolve()
    if not path.is_relative_to(directory.resolve()) or sha256(path) != record["sha256"]:
        raise ValueError(f"Release artifact failed its path or checksum check: {path.name}")
    return path


def json_file(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def probability(calibrator, values: np.ndarray) -> np.ndarray:
    scores = calibrator.predict_proba(values.reshape(-1, 1))[:, 1]
    return np.clip(scores, CALIBRATION_EPSILON, 1 - CALIBRATION_EPSILON)


class CatBoostPersistenceGate:
    """Supply the frozen pre-sigmoid blend to the shared calibration path."""

    def __init__(self, candidate: dict):
        component = candidate["classifier"]
        self.features = component["features"]
        self.pipeline = component["estimator"]
        self.calibrators = candidate["probability_calibrators"]
        self.gate = candidate["gate"]

    def parts(self, frame: pd.DataFrame) -> dict[str, np.ndarray]:
        latest = frame["risk_latest"].to_numpy(float)
        freshness = frame["cdm_risk_freshness_hours"].to_numpy(float)
        elevated = (latest >= self.gate["risk_log10_gte"]) & (freshness <= self.gate["freshness_hours_lte"])
        weights = self.gate["classification_persistence_weight"]
        weight = np.where(elevated, weights["fresh_elevated"], weights["otherwise"])
        raw = self.pipeline.predict_proba(frame[self.features], thread_count=THREADS)[:, 1]
        catboost = probability(self.calibrators["catboost"], logit(raw))
        persistence = probability(self.calibrators["persistence"], latest)
        blended = (1 - weight) * catboost + weight * persistence
        return {"catboost_raw_probability": raw, "catboost_calibrated_probability": catboost,
                "persistence_calibrated_probability": persistence, "persistence_weight": weight,
                "blended_probability_before_final_calibration": blended}

    def predict_proba(self, frame: pd.DataFrame) -> np.ndarray:
        blended = self.parts(frame)["blended_probability_before_final_calibration"]
        return np.column_stack((1 - blended, blended))


class CatBoostGateExplainer:
    def __init__(self, model: dict):
        self.version = model["version"]
        self.classifier = model["classifier"]
        self.estimator = self.classifier.pipeline.named_steps["model"]
        importance = self.estimator.get_feature_importance(type="PredictionValuesChange", thread_count=THREADS)
        indices = np.argsort(-importance, kind="stable")[:15]
        self.global_importance = {"method": "catboost_prediction_values_change", "features": [
            {"feature": self.classifier.features[i], "importance": float(importance[i])} for i in indices]}

    def explain(self, values: dict) -> dict:
        from catboost import Pool

        classifier = self.classifier
        frame = pd.DataFrame([values], dtype=float)
        trained = frame[classifier.features]
        data = classifier.pipeline[:-1].transform(trained)
        shap = self.estimator.get_feature_importance(Pool(data), type="ShapValues", thread_count=THREADS)[0]
        contributions, reference = shap[:-1], float(shap[-1])
        factors = []
        for i in np.argsort(-np.abs(contributions), kind="stable")[:8]:
            feature, value, delta = classifier.features[i], trained.iloc[0, i], float(contributions[i])
            direction = "increases" if delta > 0 else "decreases" if delta < 0 else "neutral"
            label = feature.replace("_", " ").capitalize()
            factors.append({"feature": feature, "value": float(value) if np.isfinite(value) else None, "contribution": delta,
                            "direction": direction, "description": f"{label} contribution to the uncalibrated CatBoost score."})
        gate = {key: float(score[0]) for key, score in classifier.parts(frame).items()}
        before = gate["blended_probability_before_final_calibration"]
        after = float(probability(classifier.calibrators[CALIBRATION_METHOD], logit(np.array([before])))[0])
        gate.update(latest_observed_risk_log10=float(values["risk_latest"]),
                    observation_freshness_hours=float(values["cdm_risk_freshness_hours"]),
                    elevated_risk_log10=classifier.gate["risk_log10_gte"],
                    freshness_limit_hours=classifier.gate["freshness_hours_lte"],
                    catboost_raw_log_odds=float(reference + contributions.sum()),
                    displayed_shap_sum=float(sum(factor["contribution"] for factor in factors)),
                    remaining_shap_sum=float(contributions.sum() - sum(factor["contribution"] for factor in factors)),
                    persistence_gate_delta=before - gate["catboost_calibrated_probability"],
                    post_gate_calibration_delta=after - before, final_calibrated_probability=after)
        return {"method": "tree_shap_catboost", "scale": "uncalibrated_log_odds", "reference_output": reference,
                "model_version": self.version, "main_contributing_factors": factors, "global_importance": self.global_importance,
                "interpretation": "Tree SHAP explains the CatBoost component before calibration and blending. The gate details show both sigmoid stages and the effect of persistence on the advisory probability.",
                "catboost_persistence_gate": gate}


def locked_metrics(benchmark: dict, paired: dict, version_id: str) -> dict:
    results = benchmark["results"]
    phase4, deployed, persistence = (results[name]["classification"] for name in ("phase4", "deployed", "persistence"))

    def reduction(value: str, comparator: dict) -> float:
        return round(100 * (comparator[value] - phase4[value]) / comparator[value], 1)

    return {"cohort": "Event-disjoint, risk-enriched ESA Kelvins competition test within the same ESA collection",
            "model_version": version_id, "horizon_hours": 48, "events": benchmark["events"],
            "dangerous_events": benchmark["dangerous_events"], "target": benchmark["target"],
            "recall": phase4["recall"], "false_negatives": phase4["false_negatives"], "false_positives": phase4["false_positives"],
            "decision_cost": phase4["relative_cost"], "persistence_decision_cost": persistence["relative_cost"],
            "previous_deployed_decision_cost": deployed["relative_cost"],
            "cost_reduction_vs_previous_percent": reduction("relative_cost", deployed),
            "cost_reduction_vs_persistence_percent": reduction("relative_cost", persistence),
            "dangerous_miss_reduction_vs_previous_percent": reduction("false_negatives", deployed),
            "paired_cost_difference_95_ci": {name: paired["intervals_95_percent"][name]["decision_cost_20to1"]
                                             for name in ("deployed", "persistence")},
            "paired_cost_difference_direction": paired["delta_direction"],
            "retained_regression_log10_mae": results["deployed"]["regression"]["mae_log10"],
            "retained_interval_coverage": results["deployed"]["interval"]["empirical_coverage"],
            "retained_interval_nominal_coverage": results["deployed"]["interval"]["target_coverage"],
            "limitations": ["The existing regression and intervals are retained. Interval coverage was below nominal on this cohort.",
                            "Separate development mission holdouts showed mixed classification results.",
                            "This risk-enriched cohort supports retrospective comparison within ESA. Operational prevalence and cross-provider performance remain unmeasured."]}


def load_classifier_release(manifest_path: Path, artifact: Path, base: dict) -> tuple[dict, CatBoostGateExplainer, dict]:
    manifest = json_file(manifest_path)
    if (manifest["schema_version"] != 1 or manifest["horizon_hours"] != 48 or base["horizon_hours"] != 48
            or manifest["regression_model_version"] != base["version"]
            or manifest["base_bundle_sha256"] != sha256(artifact)
            or manifest["feature_pipeline_sha256"] != sha256(Path(features.__file__))):
        raise ValueError("Classifier release does not match the serving base or frozen features.")
    files = {name: checked_file(artifact.parent, record) for name, record in manifest["files"].items()}
    protocol = json_file(files["protocol"])
    benchmark = json_file(files["benchmark"])
    if (manifest["files"]["candidate"]["sha256"] != protocol["candidate"]["sha256"]
            or manifest["files"]["protocol"]["sha256"] != benchmark["protocol_sha256"]
            or benchmark["status"] != "completed_single_locked_evaluation" or benchmark["label_joins"] != 1
            or not all(benchmark["gates"]["point_estimate_gates"]["classification"].values())
            or not all(benchmark["gates"]["paired_statistical_support"]["classification"].values())
            or version("catboost") != protocol["package_versions"]["catboost"]):
        raise ValueError("Release evidence, benchmark or required CatBoost version is incompatible.")
    candidate = joblib.load(files["candidate"])
    classifier = CatBoostPersistenceGate(candidate)
    calibrator = classifier.calibrators[CALIBRATION_METHOD]
    if (candidate["probability_method"] != CALIBRATION_METHOD or candidate["horizon_hours"] != 48
            or candidate["risk_threshold"] != base["risk_threshold"] or candidate["gate"] != protocol["candidate"]["gating"]
            or candidate["decision_threshold"] != protocol["phase4_decision_threshold"]
            or classifier.features != protocol["candidate"]["classifier_features"]
            or classifier.features != classifier.pipeline.feature_names_in_.tolist()
            or not {*classifier.features, "risk_latest", "cdm_risk_freshness_hours"}.issubset(base["features"])):
        raise ValueError("Frozen classifier feature order, calibration or decision policy is incompatible.")
    validation = pd.read_csv(files["development_policy"], usecols=["event_id", CALIBRATION_METHOD, "final_risk_log10"],
                             float_precision="round_trip")
    scores = validation[CALIBRATION_METHOD].to_numpy(float)
    targets = validation["final_risk_log10"].to_numpy(float)
    if (len(validation) != 6269 or not validation.event_id.is_unique or not np.isfinite(targets).all()
            or not np.isfinite(scores).all() or not ((0 < scores) & (scores < 1)).all()):
        raise ValueError("Frozen dev-only policy evidence is invalid.")
    model = {**base, "version": manifest["model_version"], "regression_model_version": base["version"],
             "classifier_name": CLASSIFIER_NAME, "classifier": classifier, "calibrator": calibrator,
             "calibration_method": CALIBRATION_METHOD, "decision_threshold": candidate["decision_threshold"],
             "validation_scores": scores, "validation_labels": targets >= base["risk_threshold"],
             "validation_source": "Phase 4C second-seed development out-of-fold predictions"}
    explainer = CatBoostGateExplainer(model)
    # Probe a missing-value frame during activation so incompatible serialization stays on the rollback path.
    example = pd.DataFrame([base["feature_reference"]], columns=base["features"], dtype=float)
    example.loc[0, "miss_distance_latest"] = np.nan
    if not np.isfinite(classifier.predict_proba(example)).all():
        raise ValueError("The released classifier could not score a startup probe.")
    return model, explainer, locked_metrics(benchmark, json_file(files["paired_uncertainty"]), model["version"])
