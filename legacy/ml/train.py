"""Train calibrated XGBoost, LightGBM, and baseline benchmarks with 1000x bootstrap CIs."""

from __future__ import annotations

import argparse
import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import joblib
import lightgbm as lgb
import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.frozen import FrozenEstimator
from xgboost import XGBClassifier

from ml.baselines import (
    PersistenceBaseline,
    _compute_f2,
    bayes_cost_threshold,
    compute_f2,
    train_baseline_models,
)
from ml.calibration import XGBLogitAdapter, fit_platt_1d
from ml.config import (
    ARTIFACTS_DIR,
    CUTOFF_DAYS,
    DEFAULT_FN_TO_FP_COST_RATIO,
    HIGH_RISK_LOG10_THRESHOLD,
    MODEL_VERSION,
)
from ml.data_loader import (
    extract_event_targets,
    load_cdm_dataset_with_provenance,
    split_event_ids_four_way,
    truncate_at_cutoff,
)
from ml.evaluate import (
    _bootstrap_metric_cis,
    _compute_ece_and_bins,
    _compute_empirical_stability_validation,
    _compute_kelvins_score,
    _compute_tradeoff_curve,
    _evaluate_model_benchmark,
    bootstrap_metric_cis,
    compute_ece_and_bins,
    compute_empirical_stability_validation,
    compute_kelvins_score,
    compute_tradeoff_curve,
    evaluate_held_out_suite,
    evaluate_model_benchmark,
)
from ml.features import FEATURE_COLUMNS, build_event_features
from ml.predict import decide_action

__all__ = [
    "PersistenceBaseline",
    "TrainingMetrics",
    "_bootstrap_metric_cis",
    "_compute_ece_and_bins",
    "_compute_empirical_stability_validation",
    "_compute_f2",
    "_compute_kelvins_score",
    "_compute_tradeoff_curve",
    "_evaluate_model_benchmark",
    "bayes_cost_threshold",
    "bootstrap_metric_cis",
    "compute_ece_and_bins",
    "compute_empirical_stability_validation",
    "compute_f2",
    "compute_kelvins_score",
    "compute_tradeoff_curve",
    "evaluate_model_benchmark",
    "train_pipeline",
]


@dataclass(frozen=True)
class TrainingMetrics:
    """Held-out test metrics, calibration statistics, and baseline comparison."""

    model_version: str
    dataset_source: str
    is_synthetic: bool
    total_events: int
    predictable_events: int
    excluded_late_events: int
    dropped_post_cutoff_rows: int
    positive_rate: float
    test_positive_rate: float
    mean_predicted_prob: float
    uncalibrated_mean_prob: float
    scale_pos_weight: float
    fn_to_fp_cost_ratio: float
    tuned_threshold: float
    pr_auc: float
    roc_auc: float
    brier_score: float
    uncalibrated_brier_score: float
    expected_calibration_error: float
    precision: float
    recall: float
    f2_score: float
    esa_kelvins_score: float
    tp: int
    fp: int
    tn: int
    fn: int
    baseline_precision: float
    baseline_recall: float
    baseline_f2: float
    baseline_kelvins_score: float
    baseline_fp: int
    baseline_fn: int
    stability_score: float
    regressor_rmse: float
    regressor_mae: float
    regressor_elevated_mae: float
    dataset_sha256: str = ""


def train_pipeline(
    csv_path: Path | None = None,
    artifacts_dir: Path = ARTIFACTS_DIR,
    fn_to_fp_cost_ratio: float = DEFAULT_FN_TO_FP_COST_RATIO,
    seed: int = 42,
    max_events: int | None = None,
) -> TrainingMetrics:
    """Run leakage-proof 4-way split training with Platt calibration, baselines, and 1000x CIs."""
    raw_df, dataset_source, dataset_sha256 = load_cdm_dataset_with_provenance(
        csv_path,
        max_events=max_events,
        seed=seed,
    )
    total_events = int(raw_df["event_id"].nunique())

    # 1. Extract targets separately from features
    targets_df = extract_event_targets(raw_df, high_risk_threshold=HIGH_RISK_LOG10_THRESHOLD)

    # 2. Enforce hard T-48h cutoff BEFORE any feature calculation
    truncated_df, dropped_rows = truncate_at_cutoff(raw_df, cutoff_days=CUTOFF_DAYS)
    features_df = build_event_features(truncated_df, cutoff_days=CUTOFF_DAYS)

    dataset = features_df.merge(targets_df, on="event_id", how="inner")
    predictable_events = len(dataset)
    excluded_late_events = total_events - predictable_events

    # 3. Disjoint 4-way event split: train (60%) / early_stop (10%) / calibration (15%) / test (15%)
    splits = split_event_ids_four_way(
        dataset[["event_id", "target_high_risk"]],
        early_stop_fraction=0.10,
        cal_fraction=0.15,
        test_fraction=0.15,
        seed=seed,
    )

    train_df = dataset[dataset["event_id"].isin(splits.train_ids)].reset_index(drop=True)
    es_df = dataset[dataset["event_id"].isin(splits.early_stop_ids)].reset_index(drop=True)
    cal_df = dataset[dataset["event_id"].isin(splits.cal_ids)].reset_index(drop=True)
    test_df = dataset[dataset["event_id"].isin(splits.test_ids)].reset_index(drop=True)

    feature_cols = list(FEATURE_COLUMNS)
    x_train = np.ascontiguousarray(train_df[feature_cols].to_numpy(dtype=np.float64))
    x_es = np.ascontiguousarray(es_df[feature_cols].to_numpy(dtype=np.float64))
    x_cal = np.ascontiguousarray(cal_df[feature_cols].to_numpy(dtype=np.float64))
    x_test = np.ascontiguousarray(test_df[feature_cols].to_numpy(dtype=np.float64))

    y_train_cls = train_df["target_high_risk"].to_numpy()
    y_es_cls = es_df["target_high_risk"].to_numpy()
    y_cal_cls = cal_df["target_high_risk"].to_numpy()
    y_test_cls = test_df["target_high_risk"].to_numpy()

    y_train_reg = train_df["final_risk"].to_numpy()
    y_es_reg = es_df["final_risk"].to_numpy()
    y_test_reg = test_df["final_risk"].to_numpy()

    n_pos = int(y_train_cls.sum())
    n_neg = int(len(y_train_cls) - n_pos)
    scale_pos_weight = float(n_neg / max(n_pos, 1))

    # 4. Primary Model 1: Regularized XGBoost + Platt Scaling on disjoint cal_df
    clf = XGBClassifier(
        n_estimators=450,
        max_depth=3,
        min_child_weight=10,
        reg_lambda=8.0,
        reg_alpha=1.0,
        learning_rate=0.04,
        subsample=0.8,
        colsample_bytree=0.75,
        scale_pos_weight=scale_pos_weight,
        eval_metric="aucpr",
        early_stopping_rounds=30,
        random_state=seed,
        n_jobs=1,
    )
    clf.fit(x_train, y_train_cls, eval_set=[(x_es, y_es_cls)], verbose=False)

    logit_adapter = XGBLogitAdapter(clf, feature_cols)
    calibrated_clf = CalibratedClassifierCV(
        estimator=FrozenEstimator(logit_adapter),
        method="sigmoid",
    )
    calibrated_clf.fit(x_cal, y_cal_cls)

    tuned_threshold = bayes_cost_threshold(fn_to_fp_cost_ratio)
    cost_ratio_thresholds = {
        str(int(ratio)): bayes_cost_threshold(ratio)
        for ratio in (10.0, 20.0, 30.0, 50.0, 75.0, 100.0)
    }

    # 5. Primary Model 2: LightGBM Regressor (deterministic row-wise single-threaded)
    reg = lgb.LGBMRegressor(
        objective="regression",
        n_estimators=500,
        learning_rate=0.04,
        num_leaves=31,
        subsample=0.85,
        colsample_bytree=0.85,
        random_state=seed,
        deterministic=True,
        force_row_wise=True,
        n_jobs=1,
        verbose=-1,
    )
    reg.fit(
        x_train,
        y_train_reg,
        eval_X=x_es,
        eval_y=y_es_reg,
        callbacks=[lgb.early_stopping(stopping_rounds=30, verbose=False)],
    )
    cal_reg_preds = np.asarray(reg.predict(x_cal), dtype=np.float64)
    test_reg_preds = np.asarray(reg.predict(x_test), dtype=np.float64)

    # 6. Baseline Benchmark Models (Logistic Regression, Random Forest, Persistence)
    baselines = train_baseline_models(
        x_train=x_train,
        y_train=y_train_cls,
        x_cal=x_cal,
        y_cal=y_cal_cls,
        seed=seed,
        n_jobs=1,
    )

    # 7. Fit stability boundary calibrators on cal_df & evaluate strictly on held-out test split
    cal_margins = logit_adapter.decision_function(x_cal)
    y_cal_reg = cal_df["final_risk"].to_numpy()
    stability_calibrators = {
        "threshold_minus_55": fit_platt_1d(cal_margins, (y_cal_reg >= -5.5).astype(int)),
        "threshold_minus_65": fit_platt_1d(cal_margins, (y_cal_reg >= -6.5).astype(int)),
        "lgbm_risk_to_prob": fit_platt_1d(cal_reg_preds, y_cal_cls),
    }

    eval_result = evaluate_held_out_suite(
        calibrated_clf=calibrated_clf,
        logit_adapter=logit_adapter,
        lr_cal=baselines.logistic_regression,
        rf_cal=baselines.random_forest,
        persistence=baselines.persistence,
        truncated_df=truncated_df,
        test_df=test_df,
        x_test=x_test,
        y_test_cls=y_test_cls,
        y_test_reg=y_test_reg,
        test_reg_preds=test_reg_preds,
        stability_calibrators=stability_calibrators,
        tuned_threshold=tuned_threshold,
        seed=seed,
    )

    xgb_bench = eval_result.xgb_benchmark
    pers_bench = eval_result.persistence_benchmark
    _ = decide_action  # keep comparator dependency explicit for orchestrator contract

    metrics = TrainingMetrics(
        model_version=MODEL_VERSION,
        dataset_source=dataset_source,
        is_synthetic=dataset_source.startswith("synthetic:"),
        total_events=total_events,
        predictable_events=predictable_events,
        excluded_late_events=excluded_late_events,
        dropped_post_cutoff_rows=dropped_rows,
        positive_rate=round(float(dataset["target_high_risk"].mean()), 5),
        test_positive_rate=round(float(y_test_cls.mean()), 5),
        mean_predicted_prob=eval_result.mean_predicted_prob,
        uncalibrated_mean_prob=eval_result.uncalibrated_mean_prob,
        scale_pos_weight=round(scale_pos_weight, 2),
        fn_to_fp_cost_ratio=fn_to_fp_cost_ratio,
        tuned_threshold=tuned_threshold,
        pr_auc=float(xgb_bench["pr_auc"]),
        roc_auc=float(xgb_bench["roc_auc"]),
        brier_score=float(xgb_bench["brier"]),
        uncalibrated_brier_score=eval_result.uncalibrated_brier_score,
        expected_calibration_error=eval_result.expected_calibration_error,
        precision=float(xgb_bench["precision"]),
        recall=float(xgb_bench["recall"]),
        f2_score=float(xgb_bench["f2"]),
        esa_kelvins_score=float(xgb_bench["esa_kelvins_score"]),
        tp=eval_result.tp,
        fp=eval_result.fp,
        tn=eval_result.tn,
        fn=eval_result.fn,
        baseline_precision=float(pers_bench["precision"]),
        baseline_recall=float(pers_bench["recall"]),
        baseline_f2=float(pers_bench["f2"]),
        baseline_kelvins_score=float(pers_bench["esa_kelvins_score"]),
        baseline_fp=int(pers_bench["fp"]),
        baseline_fn=int(pers_bench["fn"]),
        stability_score=eval_result.stability_score,
        regressor_rmse=eval_result.regressor_rmse,
        regressor_mae=eval_result.regressor_mae,
        regressor_elevated_mae=eval_result.regressor_elevated_mae,
        dataset_sha256=dataset_sha256,
    )

    # 8. Persist artifacts
    artifacts_dir.mkdir(parents=True, exist_ok=True)
    clf.save_model(artifacts_dir / "xgb_classifier.json")
    joblib.dump(calibrated_clf, artifacts_dir / "calibrated_classifier.joblib")
    reg.booster_.save_model(str(artifacts_dir / "lgb_regressor.txt"))

    feature_means = train_df[feature_cols].mean().to_dict()
    feature_stds = train_df[feature_cols].std().replace(0.0, 1.0).to_dict()
    xgb_importances = {
        col: round(float(imp), 6)
        for col, imp in zip(feature_cols, clf.feature_importances_, strict=True)
    }

    metadata: dict[str, Any] = {
        "model_version": MODEL_VERSION,
        "dataset_sha256": dataset_sha256,
        "cutoff_days": CUTOFF_DAYS,
        "high_risk_log10_threshold": HIGH_RISK_LOG10_THRESHOLD,
        "calibration_method": "sigmoid",
        "feature_columns": feature_cols,
        "feature_means": {k: float(v) for k, v in feature_means.items()},
        "feature_stds": {k: float(v) for k, v in feature_stds.items()},
        "xgb_feature_importances": xgb_importances,
        "cost_ratio_thresholds": cost_ratio_thresholds,
        "stability_calibrators": stability_calibrators,
        "reliability_bins": eval_result.reliability_bins,
        "evaluation_report": eval_result.evaluation_report,
        "metrics": asdict(metrics),
    }
    (artifacts_dir / "model_metadata.json").write_text(
        json.dumps(metadata, indent=2), encoding="utf-8"
    )
    return metrics


def _parse_cli_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Train OrbitGuard AI T-48h conjunction risk models and calibration heads."
    )
    parser.add_argument(
        "--csv-path",
        type=Path,
        default=None,
        help="Optional CDM CSV override (defaults to data/train_data.csv or synthetic CSV).",
    )
    parser.add_argument(
        "--max-events",
        type=int,
        default=None,
        help="Optional stratified fast-subset cap on unique events (e.g., 2449).",
    )
    parser.add_argument(
        "--cost-ratio",
        type=float,
        default=DEFAULT_FN_TO_FP_COST_RATIO,
        help="False-Negative to False-Positive cost ratio R for Bayes threshold 1/(1+R).",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Random seed for event splits and training.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    cli_args = _parse_cli_args()
    trained_metrics = train_pipeline(
        csv_path=cli_args.csv_path,
        fn_to_fp_cost_ratio=cli_args.cost_ratio,
        seed=cli_args.seed,
        max_events=cli_args.max_events,
    )
    print(json.dumps(asdict(trained_metrics), indent=2))
