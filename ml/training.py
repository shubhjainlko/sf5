"""CPU training and evaluation for the 48/72/96/120-hour forecast models."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path
import platform
from time import perf_counter, sleep

from lightgbm import LGBMRegressor
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits
from xgboost import XGBClassifier

from ml.data import (
    RAW, ROOT, SEED, audit_dataset, digest, download_train, load_training, make_labels,
    prepare_features, save_joblib, split_events,
)
from ml.evaluation import (
    MISS_COST, UNNECESSARY_COST, choose_threshold, classification, decisions,
    expected_calibration_error, interval_metrics, kelvins_loss, regression, reliability,
)
from ml.features import (
    DEFAULT_RISK_THRESHOLD, HORIZONS, OBSERVATION_COLUMNS, TIME, InsufficientHistory, eligible_rows,
)
from ml.inference import calibrated_scores, forecast_frame, logit, predict, risk_estimates

MODEL_SCHEMA_VERSION = 1
COVERAGE = .90
TARGET_FLOOR_CLIP = -12.0
MIN_CALIBRATION_PER_CLASS = 15
METRICS_DIR = ROOT / "registry" / "metrics"
MODEL_PATH = ROOT / "registry" / "models" / "orbitguard.joblib"
SPLIT_METHOD = "Seeded event-disjoint stratified holdout within the labeled ESA competition training set"


def write_json(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".json.part")
    temp.write_text(json.dumps(payload, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    for attempt in range(8):
        try:
            temp.replace(path)
            break
        except PermissionError:
            if attempt == 7:
                raise
            sleep(0.25 * (attempt + 1))


def pipeline(estimator, scale: bool = False) -> Pipeline:
    steps = [("impute", SimpleImputer(strategy="median", keep_empty_features=True))]
    if scale:
        steps.append(("scale", StandardScaler()))
    return Pipeline([*steps, ("model", estimator)])


def classifiers(scale_pos_weight: float = 1.0) -> dict[str, Pipeline]:
    return {
        "logistic_regression": pipeline(LogisticRegression(C=.3, max_iter=700, random_state=SEED), True),
        "random_forest": pipeline(RandomForestClassifier(n_estimators=160, min_samples_leaf=5,
                                                        max_features=.6, n_jobs=4, random_state=SEED)),
        "hist_gradient_boosting": pipeline(HistGradientBoostingClassifier(
            max_iter=160, max_leaf_nodes=16, learning_rate=.06, l2_regularization=3, random_state=SEED)),
        "xgboost": pipeline(XGBClassifier(n_estimators=180, max_depth=4, learning_rate=.055,
                                          min_child_weight=4, subsample=.85, colsample_bytree=.8,
                                          reg_lambda=4, scale_pos_weight=scale_pos_weight,
                                          n_jobs=4, tree_method="hist", random_state=SEED)),
    }


def regressor() -> Pipeline:
    return pipeline(LGBMRegressor(n_estimators=220, num_leaves=31, learning_rate=.05,
                                  min_child_samples=20, subsample=.85, colsample_bytree=.8,
                                  reg_lambda=2., n_jobs=4, random_state=SEED, verbose=-1))


def calibrate(scores: np.ndarray, y: np.ndarray) -> LogisticRegression | None:
    if min(int(y.sum()), int((~y).sum())) < MIN_CALIBRATION_PER_CLASS:
        return None
    return LogisticRegression(C=1.0, random_state=SEED).fit(scores.reshape(-1, 1), y)


def calibrate_on_validation(scores: np.ndarray, y: np.ndarray) -> tuple[object | None, str, dict[str, float | None]]:
    y_b = np.asarray(y, dtype=bool)
    n_pos = int(y_b.sum())
    n_neg = int((~y_b).sum())
    if min(n_pos, n_neg) < MIN_CALIBRATION_PER_CLASS:
        return None, "insufficient_uncalibrated", {"platt_val_brier": None, "isotonic_val_brier": None}

    x_1d = np.asarray(scores, dtype=float)
    x_2d = x_1d.reshape(-1, 1)

    n_splits = min(5, n_pos, n_neg)
    if n_splits >= 2:
        cv = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=SEED)
        platt_oof = cross_val_predict(LogisticRegression(C=1.0, random_state=SEED), x_2d, y_b, cv=cv, method="predict_proba")[:, 1]
        platt_brier = float(brier_score_loss(y_b, platt_oof))
        iso_oof = np.empty_like(x_1d)
        for tr_i, va_i in cv.split(x_2d, y_b):
            iso_cv = IsotonicRegression(out_of_bounds="clip").fit(x_1d[tr_i], y_b[tr_i].astype(float))
            iso_oof[va_i] = np.clip(iso_cv.predict(x_1d[va_i]), 1e-9, 1.0 - 1e-9)
        iso_brier = float(brier_score_loss(y_b, iso_oof))
    else:
        platt_brier = None
        iso_brier = None

    # Enforce validation Platt default when validation positives < 100 to prevent step overfitting.
    if n_pos < 100 or iso_brier is None or (platt_brier is not None and platt_brier <= iso_brier):
        fitted = LogisticRegression(C=1.0, random_state=SEED).fit(x_2d, y_b)
        method = "validation_platt_sigmoid"
    else:
        fitted = IsotonicRegression(out_of_bounds="clip").fit(x_1d, y_b.astype(float))
        method = "validation_isotonic"
    return fitted, method, {"platt_val_brier": platt_brier, "isotonic_val_brier": iso_brier}


def global_importance(model: Pipeline, cal_name: str, validation: pd.DataFrame, y: np.ndarray) -> dict:
    estimator = model.named_steps["model"]
    if hasattr(estimator, "feature_importances_"):
        values = estimator.feature_importances_
        method = "estimator_feature_importances"
    elif cal_name == "logistic_regression":
        values = np.abs(estimator.coef_[0])
        method = "absolute_standardized_coefficient"
    else:
        values = permutation_importance(model, validation, y, scoring="average_precision",
                                        n_repeats=2, random_state=SEED).importances_mean
        method = "validation_permutation_average_precision"
    top = np.argsort(-values, kind="stable")[:15]
    return {"method": method, "features": [{"feature": validation.columns[index], "importance": float(values[index])}
                                           for index in top]}


def train_horizon(cdm: pd.DataFrame, labels: pd.DataFrame, partitions: dict, horizon: int,
                  risk_threshold: float, checksum: str, version_source: str) -> tuple[dict, dict]:
    print(f"{horizon}h: extracting eligible temporal features", flush=True)
    features = prepare_features(cdm, labels, horizon, risk_threshold, checksum)
    ids = {key: features.index.intersection(values) for key, values in partitions.items()}
    if any(labels.loc[index, "dangerous"].nunique() != 2 for index in ids.values()):
        raise ValueError(f"{horizon}h: every partition needs events from both classes")
    training = features.loc[ids["train"]]
    schema = training.columns[training.nunique() > 1].to_list()
    schema = [name for name in training.columns if name == "risk_latest" or name in schema]
    x = {key: features.loc[index, schema] for key, index in ids.items()}
    y = {key: labels.loc[index, "dangerous"].to_numpy(dtype=bool) for key, index in ids.items()}
    targets = {key: labels.loc[index, "final_risk_log10"].to_numpy(dtype=float) for key, index in ids.items()}
    class_weight = min(20., float(np.sqrt((~y["train"]).sum() / y["train"].sum())))
    weights = np.where(y["train"], class_weight, 1.)

    print(f"{horizon}h: fitting classifiers and floor-clipped LightGBM regressors", flush=True)
    candidates = classifiers(scale_pos_weight=class_weight)
    validation_candidates = {}
    comparator_calibrators = {}
    for name, candidate in candidates.items():
        if name == "xgboost":
            candidate.fit(x["train"], y["train"])
        else:
            candidate.fit(x["train"], y["train"], model__sample_weight=weights)
        scores = candidate.predict_proba(x["validation"])[:, 1]
        validation_candidates[name] = float(average_precision_score(y["validation"], scores))
        if name in ("logistic_regression", "random_forest"):
            comp_cal, comp_method, _ = calibrate_on_validation(logit(scores), y["validation"])
            comparator_calibrators[name] = {"classifier": candidate, "calibrator": comp_cal, "method": comp_method}

    classifier_name = "xgboost"
    classifier = candidates[classifier_name]
    val_raw = classifier.predict_proba(x["validation"])[:, 1]
    calibrator, calibration_method, cal_diag = calibrate_on_validation(logit(val_raw), y["validation"])
    baseline_calibrator, _, _ = calibrate_on_validation(x["validation"]["risk_latest"].to_numpy(), y["validation"])

    # Clip LightGBM training target floor at -12.0 to eliminate -30.0 drag in the active hazard range.
    regression_weights = np.where(y["train"], 25., 1.)
    train_clipped = np.clip(targets["train"], TARGET_FLOOR_CLIP, 0.0)
    val_clipped = np.clip(targets["validation"], TARGET_FLOOR_CLIP, 0.0)
    direct = regressor().fit(x["train"], train_clipped, model__sample_weight=regression_weights)
    train_delta_clipped = train_clipped - np.clip(x["train"]["risk_latest"].to_numpy(), TARGET_FLOOR_CLIP, 0.0)
    residual = regressor().fit(x["train"], train_delta_clipped, model__sample_weight=regression_weights)

    bundle = {
        "classifier": classifier,
        "calibrator": calibrator,
        "direct": direct,
        "residual": residual,
        "target_floor_clip": TARGET_FLOOR_CLIP,
    }
    validation_estimates = risk_estimates(bundle, x["validation"])
    validation_regression = {
        name: regression(val_clipped, estimate, risk_threshold)
        for name, estimate in validation_estimates.items()
    }
    # Select on clipped validation MAE + unclipped high-risk MAE (identical for r >= -6.0)
    risk_model = min(
        ("direct", "residual"),
        key=lambda name: (
            validation_regression[name]["mae_log10"]
            + (regression(targets["validation"], validation_estimates[name], risk_threshold)["high_risk_mae_log10"] or 0.0)
        ),
    )
    val_selected_est = validation_estimates[risk_model]
    val_residuals_clipped = val_clipped - val_selected_est
    q05, q95 = np.quantile(val_residuals_clipped, [0.05, 0.95])
    residual_q05 = min(float(q05), 0.0)
    residual_q95 = max(float(q95), 0.0)
    radius = float(max(abs(residual_q05), abs(residual_q95)))
    bundle["residual_q05"] = residual_q05
    bundle["residual_q95"] = residual_q95
    bundle["validation_residuals"] = np.sort(val_residuals_clipped)

    validation_scores, _ = calibrated_scores(bundle, x["validation"])
    default_cost_ratio = float(MISS_COST / UNNECESSARY_COST)
    threshold = float(1.0 / (1.0 + default_cost_ratio))
    baseline_validation = validation_estimates["latest_cdm"] >= risk_threshold
    baseline_recall = decisions(y["validation"], baseline_validation)["recall"]
    matched_threshold = choose_threshold(validation_scores, y["validation"], minimum_recall=baseline_recall)
    quality_columns = ["risk_latest", "cdm_count", "cdm_risk_freshness_hours", "cdm_span_hours",
                       "miss_distance_latest", "relative_speed_latest", "t_sigma_r_latest", "c_sigma_r_latest"]
    bounds = {}
    for column in quality_columns:
        lo, hi = training[column].quantile([.005, .995])
        if np.isfinite(lo) and lo < hi:
            bounds[column] = (float(lo), float(hi))
    reference = x["train"].median()
    if classifier_name == "logistic_regression":
        reference = pd.Series(classifier.named_steps["scale"].mean_, index=schema)
    bundle.update(
        horizon_hours=horizon,
        features=schema,
        classifier_name=classifier_name,
        risk_model=risk_model,
        risk_threshold=risk_threshold,
        calibration_method=calibration_method,
        calibration_diagnostics=cal_diag,
        conformal_radius=radius,
        residual_q05=residual_q05,
        residual_q95=residual_q95,
        validation_residuals=np.sort(val_residuals_clipped),
        target_floor_clip=TARGET_FLOOR_CLIP,
        coverage=COVERAGE,
        decision_threshold=threshold,
        miss_cost=MISS_COST,
        unnecessary_cost=UNNECESSARY_COST,
        version=f"og-{version_source}-{horizon}h",
        quality_bounds=bounds,
        feature_reference=reference.to_dict(),
        global_importance=global_importance(classifier, classifier_name, x["validation"], y["validation"]),
        validation_scores=validation_scores,
        validation_labels=y["validation"],
        comparators=comparator_calibrators,
    )

    # Everything data-fitted above this point used only train or validation.
    test = forecast_frame(bundle, x["test"])
    baseline_log = test.estimates["latest_cdm"]
    if baseline_calibrator is not None and hasattr(baseline_calibrator, "predict_proba"):
        baseline_scores = baseline_calibrator.predict_proba(baseline_log.reshape(-1, 1))[:, 1]
    elif baseline_calibrator is not None:
        baseline_scores = np.clip(baseline_calibrator.predict(baseline_log), 1e-9, 1.0 - 1e-9)
    else:
        baseline_scores = None
    baseline_selected = baseline_log >= risk_threshold
    model_selected = test.score >= threshold
    update_mask = labels.loc[ids["test"], "final_time_to_tca_days"].to_numpy() < horizon / 24
    # Compute MSE_HR strictly on unclipped true high-risk events (r_true >= -6.0)
    risk_metrics = {}
    for name, estimate in test.estimates.items():
        reg = regression(targets["test"], estimate, risk_threshold)
        hr_rmse = reg.get("high_risk_rmse_log10")
        reg["mse_hr"] = float(hr_rmse ** 2) if hr_rmse is not None else None
        risk_metrics[name] = reg
    test_clipped = np.clip(targets["test"], TARGET_FLOOR_CLIP, 0.0)
    selected_clf_metrics = classification(y["test"], test.score, model_selected, test.score)
    selected_mse_hr = risk_metrics[risk_model]["mse_hr"]
    selected_clf_metrics["kelvins_loss_L"] = kelvins_loss(selected_mse_hr, selected_clf_metrics["f2"])
    selected_clf_metrics["ece"] = expected_calibration_error(y["test"], test.score)
    baseline_clf_metrics = classification(y["test"], baseline_log, baseline_selected, baseline_scores)
    baseline_clf_metrics["kelvins_loss_L"] = kelvins_loss(risk_metrics["latest_cdm"]["mse_hr"], baseline_clf_metrics["f2"])
    group_metrics = {}
    for name, mask in (("with_post_cutoff_update", update_mask), ("without_post_cutoff_update", ~update_mask)):
        if mask.any():
            group_metrics[name] = {
                "baseline": decisions(y["test"][mask], baseline_selected[mask]),
                "classifier": decisions(y["test"][mask], model_selected[mask]),
            }
    result = {
        "horizon_hours": horizon, "model_version": bundle["version"],
        "selected_classifier": classifier_name, "selected_risk_regression": risk_model,
        "physical_risk_threshold_log10": risk_threshold, "decision_threshold": threshold,
        "default_costs": {"miss_cost": MISS_COST, "unnecessary_cost": UNNECESSARY_COST},
        "partition_counts": {key: {"events": len(index), "high_risk": int(y[key].sum()),
                                   "low_risk": int((~y[key]).sum()), "initial_48h_events": len(partitions[key])}
                             for key, index in ids.items()},
        "validation_classifier_pr_auc": validation_candidates,
        "validation_regression": validation_regression,
        "training_positive_class_weight": class_weight,
        "baseline": baseline_clf_metrics,
        "classifier": selected_clf_metrics,
        "test_regression": risk_metrics,
        "regression_research_threshold": {
            name: classification(y["test"], estimate, estimate >= risk_threshold)
            for name, estimate in test.estimates.items() if name != "latest_cdm"
        },
        "update_subgroups": group_metrics,
        "validation_matched_recall": {
            "baseline_validation_recall": baseline_recall,
            "validation_fitted_threshold": matched_threshold,
            "classifier_test_metrics": decisions(y["test"], test.score >= matched_threshold),
        },
        "calibration": {
            "method": bundle["calibration_method"],
            "diagnostics": cal_diag,
            "calibration_events": len(x["validation"]),
            "calibration_high_risk": int(y["validation"].sum()),
            "calibration_min_examples_per_class": MIN_CALIBRATION_PER_CLASS,
            "test_raw_brier": reliability(y["test"], test.raw_score)["brier"],
            "test_diagnostics": reliability(y["test"], test.score),
            "baseline_probability_mapping": "sigmoid_of_eligible_log10_risk" if baseline_calibrator else None,
        },
        "prediction_interval": {
            **interval_metrics(test_clipped, test.lower, test.upper, COVERAGE),
            "empirical_coverage_active_clipped": interval_metrics(test_clipped, test.lower, test.upper, COVERAGE)["empirical_coverage"],
            "empirical_coverage_unclipped": interval_metrics(targets["test"], test.lower, test.upper, COVERAGE)["empirical_coverage"],
            "residual_q05": residual_q05,
            "residual_q95": residual_q95,
        },
        "prediction_interval_by_final_risk": {
            name: interval_metrics(targets["test"][mask], test.lower[mask], test.upper[mask], COVERAGE)
            for name, mask in (("high_risk", y["test"]), ("low_risk", ~y["test"]))
        },
    }
    print(f"{horizon}h: {classifier_name}, {risk_model} lgbm(-12 clip); test AP "
          f"{result['classifier']['pr_auc']:.4f} vs baseline {result['baseline']['pr_auc']:.4f}, "
          f"MSE_HR {selected_mse_hr:.4f}", flush=True)
    return bundle, result


def make_catalog(cdm: pd.DataFrame, ids: np.ndarray, labels: pd.DataFrame) -> tuple[dict, dict]:
    catalog = {}
    outcomes = {}
    eligible = cdm.loc[cdm.event_id.isin(ids) & cdm[TIME].ge(2),
                       ["event_id", *[name for name in OBSERVATION_COLUMNS if name in cdm.columns]]]
    for event_id, rows in eligible.groupby("event_id", sort=True):
        key = str(event_id)
        catalog[key] = eligible_rows(rows, 48).reset_index(drop=True)
        outcome = labels.loc[event_id]
        outcomes[key] = {"event_id": key, "final_risk_log10": float(outcome.final_risk_log10),
                         "final_time_to_tca_hours": float(outcome.final_time_to_tca_days * 24),
                         "dangerous": bool(outcome.dangerous)}
    return catalog, outcomes


def latency(bundle: dict, catalog: dict) -> dict:
    elapsed = []
    for key in list(catalog)[::max(1, len(catalog) // 64)]:
        started = perf_counter()
        try:
            predict(bundle, key, catalog[key])
        except InsufficientHistory:
            continue
        elapsed.append((perf_counter() - started) * 1000)
    return {"events": len(elapsed), "p50_ms": float(np.median(elapsed)), "p95_ms": float(np.quantile(elapsed, .95)),
            "scope": "Single-event CPU features plus two regressions and classification; no SHAP or HTTP"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, help="Verified original ESA ZIP or train_data.csv")
    parser.add_argument("--download", action="store_true", help="Acquire official Kelvins training data")
    parser.add_argument("--horizons", type=int, nargs="+", choices=HORIZONS, default=list(HORIZONS))
    parser.add_argument("--risk-threshold-log10", type=float, default=DEFAULT_RISK_THRESHOLD)
    args = parser.parse_args()
    if not np.isfinite(args.risk_threshold_log10) or args.risk_threshold_log10 >= 0:
        parser.error("A finite negative log10 research threshold is required")
    path = args.data or RAW / "train_data.zip"
    if args.download and args.data is None:
        path = download_train()
    if not path.is_file():
        parser.error(f"Missing ESA archive {path}; pass --download or --data")
    with threadpool_limits(limits=4):
        run(path, sorted({48, *args.horizons}), args.risk_threshold_log10)


def run(path: Path, horizons: list[int], risk_threshold: float) -> None:
    checksum = digest(path)
    cdm = load_training(path)
    labels = make_labels(cdm, risk_threshold)
    audit = audit_dataset(cdm, labels, path, checksum, risk_threshold)
    write_json(METRICS_DIR / "dataset_audit.json", audit)
    eligible = cdm.loc[cdm[TIME].ge(2) & np.isfinite(cdm.risk) & cdm.risk.le(0), "event_id"].unique()
    partitions = split_events(labels.loc[labels.index.intersection(eligible)])
    split = {key: [int(event_id) for event_id in values] for key, values in partitions.items()}
    write_json(METRICS_DIR / "split_manifest.json", {
        "method": SPLIT_METHOD, "chronological": False, "seed": SEED, "partitions": split,
    })
    versions = {name: version(name) for name in ("numpy", "pandas", "scikit-learn", "xgboost", "lightgbm", "joblib", "shap")}
    versions["python"] = platform.python_version()
    signature = sha256(f"{checksum}:{risk_threshold}:{SEED}:{MODEL_SCHEMA_VERSION}:{versions}".encode())
    for module in ("data.py", "evaluation.py", "features.py", "inference.py", "training.py"):
        signature.update((Path(__file__).parent / module).read_bytes())
    version_source = signature.hexdigest()[:12]
    print(f"Verified ESA data: {len(cdm):,} CDMs across {audit['events']:,} conjunctions", flush=True)
    catalog, outcomes = make_catalog(cdm, partitions["test"], labels)
    trained = {}
    metrics = {"split_method": SPLIT_METHOD, "chronological": False, "seed": SEED,
               "pr_auc_definition": "Average precision (step-weighted area under the precision-recall curve)",
               "software_versions": versions, "horizons": {}}
    from ml.stress import stress_benchmark

    stress = {}
    for horizon in horizons:
        model, result = train_horizon(cdm, labels, partitions, horizon, risk_threshold, checksum, version_source)
        result["latency"] = latency(model, catalog)
        trained[horizon] = model
        metrics["horizons"][str(horizon)] = result
        print(f"{horizon}h: testing degraded histories", flush=True)
        stress[str(horizon)] = stress_benchmark(model, catalog, outcomes)
        metrics["trained_at_utc"] = datetime.now(timezone.utc).isoformat()
        destination = {"schema_version": MODEL_SCHEMA_VERSION, "models": trained, "catalog": catalog,
                       "outcomes": outcomes, "audit": audit, "metrics": metrics, "reliability": stress}
        save_joblib(destination, MODEL_PATH)
        write_json(METRICS_DIR / "benchmark.json", metrics)
        write_json(METRICS_DIR / "reliability.json", stress)
        print(f"{horizon}h: checkpointed model, replay data and benchmark to {MODEL_PATH}", flush=True)


if __name__ == "__main__":
    main()
