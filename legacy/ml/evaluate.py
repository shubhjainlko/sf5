"""Held-out evaluation benchmarks, ECE calibration, 1000x bootstrap CIs, and stability."""

from __future__ import annotations

import argparse
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV, calibration_curve
from sklearn.metrics import (
    average_precision_score,
    brier_score_loss,
    mean_absolute_error,
    roc_auc_score,
    root_mean_squared_error,
)

from ml.baselines import (
    PersistenceBaseline,
    bayes_cost_threshold,
    compute_confusion_counts,
    compute_f2,
)
from ml.calibration import XGBLogitAdapter, eval_platt_1d
from ml.config import ARTIFACTS_DIR, CUTOFF_DAYS, HIGH_RISK_LOG10_THRESHOLD
from ml.data_loader import (
    extract_event_targets,
    load_cdm_dataset_with_provenance,
    split_event_ids_four_way,
    truncate_at_cutoff,
)
from ml.features import FEATURE_COLUMNS, build_event_features
from ml.predict import ConjunctionPredictor, decide_action


@dataclass(frozen=True)
class HeldOutEvaluationResult:
    """Complete held-out evaluation output for metadata persistence and reporting."""

    evaluation_report: dict[str, Any]
    reliability_bins: list[dict[str, float | int]]
    expected_calibration_error: float
    uncalibrated_brier_score: float
    mean_predicted_prob: float
    uncalibrated_mean_prob: float
    regressor_rmse: float
    regressor_mae: float
    regressor_elevated_mae: float
    xgb_benchmark: dict[str, Any]
    persistence_benchmark: dict[str, Any]
    tp: int
    fp: int
    tn: int
    fn: int
    stability_score: float


def compute_kelvins_score(
    y_true_cls: np.ndarray,
    y_true_reg: np.ndarray,
    reg_preds: np.ndarray,
    f2_score: float,
) -> float:
    """Compute official ESA Kelvins score: MSE(true_high_risk) / F2^2 (lower is better)."""
    high_mask = y_true_cls == 1
    mse_high = (
        float(np.mean(np.square(y_true_reg[high_mask] - reg_preds[high_mask])))
        if high_mask.any()
        else float(np.mean(np.square(y_true_reg - reg_preds)))
    )
    return round(float(mse_high / max(f2_score**2, 1e-4)), 4)


_compute_kelvins_score = compute_kelvins_score


def compute_ece_and_bins(
    y_true: np.ndarray,
    y_prob: np.ndarray,
    n_bins: int = 8,
) -> tuple[float, list[dict[str, float | int]]]:
    """Compute Expected Calibration Error (quantile bins) and reliability curve points."""
    if len(y_true) == 0:
        return 0.0, []
    prob_true, prob_pred = calibration_curve(y_true, y_prob, n_bins=n_bins, strategy="quantile")
    edges = np.quantile(y_prob, np.linspace(0.0, 1.0, n_bins + 1))
    ece = 0.0
    bins_out: list[dict[str, float | int]] = []
    for idx, (frac_pos, mean_pred) in enumerate(zip(prob_true, prob_pred, strict=False)):
        lo = edges[idx]
        hi = edges[idx + 1]
        if idx == len(edges) - 2:
            count = int(((y_prob >= lo) & (y_prob <= hi)).sum())
        else:
            count = int(((y_prob >= lo) & (y_prob < hi)).sum())
        weight = count / max(len(y_true), 1)
        ece += weight * abs(float(frac_pos) - float(mean_pred))
        bins_out.append(
            {
                "mean_pred": round(float(mean_pred), 4),
                "fraction_pos": round(float(frac_pos), 4),
                "count": count,
            }
        )
    return round(float(ece), 4), bins_out


_compute_ece_and_bins = compute_ece_and_bins


def bootstrap_metric_cis(
    y_true_cls: np.ndarray,
    y_true_reg: np.ndarray,
    y_prob: np.ndarray,
    y_pred: np.ndarray,
    reg_preds: np.ndarray,
    boot_indices: np.ndarray,
) -> dict[str, list[float]]:
    """Compute 95% bootstrap confidence intervals for F2, Recall, PR-AUC, and ESA Kelvins."""
    f2_vals: list[float] = []
    rec_vals: list[float] = []
    pr_vals: list[float] = []
    kelvins_vals: list[float] = []

    for idx_row in boot_indices:
        yt = y_true_cls[idx_row]
        if yt.sum() == 0 or yt.sum() == len(yt):
            continue
        yp = y_prob[idx_row]
        yd = y_pred[idx_row]
        yr = y_true_reg[idx_row]
        rp = reg_preds[idx_row]

        tp = int(((yd == 1) & (yt == 1)).sum())
        fp = int(((yd == 1) & (yt == 0)).sum())
        fn = int(((yd == 0) & (yt == 1)).sum())
        f2 = compute_f2(tp, fp, fn)
        rec = float(tp / max(tp + fn, 1))
        pr = float(average_precision_score(yt, yp))
        ks = compute_kelvins_score(yt, yr, rp, f2)

        f2_vals.append(f2)
        rec_vals.append(rec)
        pr_vals.append(pr)
        kelvins_vals.append(ks)

    def _ci(vals: list[float]) -> list[float]:
        if not vals:
            return [0.0, 0.0]
        lo, hi = np.percentile(vals, [2.5, 97.5])
        return [round(float(lo), 4), round(float(hi), 4)]

    return {
        "f2_ci": _ci(f2_vals),
        "recall_ci": _ci(rec_vals),
        "pr_auc_ci": _ci(pr_vals),
        "kelvins_ci": _ci(kelvins_vals),
    }


_bootstrap_metric_cis = bootstrap_metric_cis


def evaluate_model_benchmark(
    name: str,
    y_true_cls: np.ndarray,
    y_true_reg: np.ndarray,
    y_prob: np.ndarray,
    y_pred: np.ndarray,
    reg_preds: np.ndarray,
    boot_indices: np.ndarray,
) -> dict[str, Any]:
    """Evaluate a model with point metrics, ESA Kelvins score, and 1000x bootstrap 95% CIs."""
    _, fp, fn, tp = compute_confusion_counts(y_true_cls, y_pred)
    f2 = compute_f2(tp, fp, fn)
    recall = float(tp / max(tp + fn, 1))
    precision = float(tp / max(tp + fp, 1))
    pr_auc = float(average_precision_score(y_true_cls, y_prob))
    roc_auc = float(roc_auc_score(y_true_cls, y_prob)) if len(np.unique(y_true_cls)) > 1 else 0.0
    brier = float(brier_score_loss(y_true_cls, y_prob))
    kelvins = compute_kelvins_score(y_true_cls, y_true_reg, reg_preds, f2)
    cis = bootstrap_metric_cis(y_true_cls, y_true_reg, y_prob, y_pred, reg_preds, boot_indices)

    return {
        "model": name,
        "f2": round(f2, 4),
        "recall": round(recall, 4),
        "precision": round(precision, 4),
        "pr_auc": round(pr_auc, 4),
        "roc_auc": round(roc_auc, 4),
        "brier": round(brier, 4),
        "esa_kelvins_score": kelvins,
        "tp": tp,
        "fp": fp,
        "fn": fn,
        **cis,
    }


_evaluate_model_benchmark = evaluate_model_benchmark


def compute_tradeoff_curve(
    y_true_cls: np.ndarray,
    model_probs: dict[str, np.ndarray],
    ratios: tuple[int, ...] = (5, 10, 15, 20, 30, 50, 75, 100, 150),
) -> list[dict[str, Any]]:
    """Compute Missed-Threat Rate vs. Burn Rate across Bayes cost ratios [5..150]."""
    n_pos = max(int(y_true_cls.sum()), 1)
    n_total = max(len(y_true_cls), 1)
    points: list[dict[str, Any]] = []

    for model_name, probs in model_probs.items():
        for ratio in ratios:
            thr = bayes_cost_threshold(float(ratio))
            preds = np.array(
                [int(decide_action(float(p), thr) == "MANOEUVRE") for p in probs],
                dtype=int,
            )
            tp = int(((preds == 1) & (y_true_cls == 1)).sum())
            fp = int(((preds == 1) & (y_true_cls == 0)).sum())
            fn = int(((preds == 0) & (y_true_cls == 1)).sum())
            points.append(
                {
                    "model": model_name,
                    "cost_ratio": ratio,
                    "threshold": thr,
                    "missed_threat_rate": round(float(fn / n_pos), 4),
                    "burn_rate": round(float((tp + fp) / n_total), 4),
                    "missed_threats": fn,
                    "false_positives": fp,
                    "f2": round(compute_f2(tp, fp, fn), 4),
                }
            )
    return points


_compute_tradeoff_curve = compute_tradeoff_curve


def _probs_to_decisions(probs: np.ndarray, threshold: float) -> np.ndarray:
    """Convert full-precision probability vector into binary decisions via decide_action."""
    return np.array(
        [int(decide_action(float(p), threshold) == "MANOEUVRE") for p in probs],
        dtype=int,
    )


def compute_empirical_stability_validation(
    calibrated_clf: CalibratedClassifierCV,
    truncated_df: pd.DataFrame,
    test_df: pd.DataFrame,
    test_probs: np.ndarray,
    test_margins: np.ndarray,
    test_reg_preds: np.ndarray,
    stability_calibrators: dict[str, dict[str, float]],
    threshold: float,
) -> dict[str, Any]:
    """Run batched 5-scenario Stability Lab across test set and measure FIRM vs. FLAGGED errors."""
    test_ids = test_df["event_id"].astype(str).to_numpy()
    y_true = test_df["target_high_risk"].to_numpy()
    base_dec = _probs_to_decisions(test_probs, threshold)

    prob_55 = np.minimum(
        test_probs,
        eval_platt_1d(test_margins, stability_calibrators["threshold_minus_55"]),
    )
    prob_65 = np.maximum(
        test_probs,
        eval_platt_1d(test_margins, stability_calibrators["threshold_minus_65"]),
    )
    prob_lgbm = eval_platt_1d(test_reg_preds, stability_calibrators["lgbm_risk_to_prob"])

    strict_dec = _probs_to_decisions(prob_55, threshold)
    loose_dec = _probs_to_decisions(prob_65, threshold)
    lgb_dec = _probs_to_decisions(prob_lgbm, threshold)

    test_pre = truncated_df[truncated_df["event_id"].astype(str).isin(set(test_ids))].copy()
    ordered = test_pre.sort_values(["event_id", "time_to_tca"], ascending=[True, False])
    counts = ordered.groupby("event_id").size().to_dict()

    def _batch_drop_decisions(drop_n: int) -> dict[str, int]:
        eligible_ids = {str(eid) for eid, cnt in counts.items() if cnt >= drop_n + 1}
        if not eligible_ids:
            return {}
        eligible = ordered[ordered["event_id"].astype(str).isin(eligible_ids)]
        tail_idx = eligible.groupby("event_id").tail(drop_n).index
        dropped_df = eligible.drop(index=tail_idx)
        feats = build_event_features(dropped_df, cutoff_days=CUTOFF_DAYS)
        x_drop = np.ascontiguousarray(feats[list(FEATURE_COLUMNS)].to_numpy(dtype=np.float64))
        probs = calibrated_clf.predict_proba(x_drop)[:, 1]
        return {
            str(eid): int(decide_action(float(probs[i]), threshold) == "MANOEUVRE")
            for i, eid in enumerate(feats["event_id"].astype(str))
        }

    drop1_map = _batch_drop_decisions(1)
    drop2_map = _batch_drop_decisions(2)

    is_flagged = np.zeros(len(test_df), dtype=bool)
    held_drop1 = 0
    eligible_drop1 = 0
    for i, eid in enumerate(test_ids):
        cdm_flip = False
        if eid in drop1_map:
            eligible_drop1 += 1
            if drop1_map[eid] == int(base_dec[i]):
                held_drop1 += 1
            else:
                cdm_flip = True
        if eid in drop2_map and drop2_map[eid] != int(base_dec[i]):
            cdm_flip = True

        sec_flips = (
            int(strict_dec[i] != base_dec[i])
            + int(loose_dec[i] != base_dec[i])
            + int(lgb_dec[i] != base_dec[i])
        )
        if cdm_flip or sec_flips >= 1:
            is_flagged[i] = True

    errors = (base_dec != y_true).astype(int)
    firm_mask = ~is_flagged
    flagged_mask = is_flagged

    def _rate(mask: np.ndarray, numerator: np.ndarray) -> float:
        return round(float(numerator[mask].mean()), 4) if mask.any() else 0.0

    pos_mask = y_true == 1
    missed = ((base_dec == 0) & pos_mask).astype(int)

    firm_err = _rate(firm_mask, errors)
    flagged_err = _rate(flagged_mask, errors)
    return {
        "stability_score": round(float(held_drop1 / max(eligible_drop1, 1)), 4),
        "firm_count": int(firm_mask.sum()),
        "flagged_count": int(flagged_mask.sum()),
        "firm_error_rate": firm_err,
        "flagged_error_rate": flagged_err,
        "error_rate_ratio": round(float(flagged_err / max(firm_err, 1e-4)), 2),
        "firm_missed_threat_rate": (
            round(float(missed[firm_mask & pos_mask].mean()), 4)
            if (firm_mask & pos_mask).any()
            else 0.0
        ),
        "flagged_missed_threat_rate": (
            round(float(missed[flagged_mask & pos_mask].mean()), 4)
            if (flagged_mask & pos_mask).any()
            else 0.0
        ),
    }


_compute_empirical_stability_validation = compute_empirical_stability_validation


def evaluate_held_out_suite(
    *,
    calibrated_clf: CalibratedClassifierCV,
    logit_adapter: XGBLogitAdapter,
    lr_cal: CalibratedClassifierCV | None,
    rf_cal: CalibratedClassifierCV | None,
    persistence: PersistenceBaseline,
    truncated_df: pd.DataFrame,
    test_df: pd.DataFrame,
    x_test: np.ndarray,
    y_test_cls: np.ndarray,
    y_test_reg: np.ndarray,
    test_reg_preds: np.ndarray,
    stability_calibrators: dict[str, dict[str, float]],
    tuned_threshold: float,
    seed: int = 42,
    bootstrap_resamples: int = 1000,
) -> HeldOutEvaluationResult:
    """Evaluate primary XGBoost + LightGBM models and baselines on the held-out test split."""
    uncal_test_probs = logit_adapter.predict_proba(x_test)[:, 1]
    cal_test_probs = calibrated_clf.predict_proba(x_test)[:, 1]
    test_margins = logit_adapter.decision_function(x_test)

    test_preds = _probs_to_decisions(cal_test_probs, tuned_threshold)
    lgb_cls_preds = (test_reg_preds >= HIGH_RISK_LOG10_THRESHOLD).astype(int)
    lgb_pseudo_probs = np.clip(
        1.0 / (1.0 + np.exp(-(test_reg_preds - HIGH_RISK_LOG10_THRESHOLD))),
        0.0,
        1.0,
    )

    baseline_last_risk = persistence.predict_risk(test_df)
    baseline_preds = persistence.predict(test_df)
    baseline_probs = persistence.predict_proba(test_df)[:, 1]

    rng = np.random.default_rng(seed)
    boot_indices = rng.integers(0, len(y_test_cls), size=(bootstrap_resamples, len(y_test_cls)))

    xgb_bench = evaluate_model_benchmark(
        "XGBoost (Calibrated)",
        y_test_cls,
        y_test_reg,
        cal_test_probs,
        test_preds,
        test_reg_preds,
        boot_indices,
    )
    models_out: list[dict[str, Any]] = [xgb_bench]
    tradeoff_inputs: dict[str, np.ndarray] = {"XGBoost (Calibrated)": cal_test_probs}

    if lr_cal is not None:
        lr_test_probs = lr_cal.predict_proba(x_test)[:, 1]
        lr_preds = _probs_to_decisions(lr_test_probs, tuned_threshold)
        models_out.append(
            evaluate_model_benchmark(
                "Logistic Regression (Platt)",
                y_test_cls,
                y_test_reg,
                lr_test_probs,
                lr_preds,
                test_reg_preds,
                boot_indices,
            )
        )
        tradeoff_inputs["Logistic Regression (Platt)"] = lr_test_probs

    if rf_cal is not None:
        rf_test_probs = rf_cal.predict_proba(x_test)[:, 1]
        rf_preds = _probs_to_decisions(rf_test_probs, tuned_threshold)
        models_out.append(
            evaluate_model_benchmark(
                "Random Forest (Platt)",
                y_test_cls,
                y_test_reg,
                rf_test_probs,
                rf_preds,
                test_reg_preds,
                boot_indices,
            )
        )
        tradeoff_inputs["Random Forest (Platt)"] = rf_test_probs

    lgb_bench = evaluate_model_benchmark(
        "LightGBM Regressor (-6.0)",
        y_test_cls,
        y_test_reg,
        lgb_pseudo_probs,
        lgb_cls_preds,
        test_reg_preds,
        boot_indices,
    )
    pers_bench = evaluate_model_benchmark(
        "Persistence Baseline",
        y_test_cls,
        y_test_reg,
        baseline_probs,
        baseline_preds,
        baseline_last_risk,
        boot_indices,
    )
    models_out.extend([lgb_bench, pers_bench])

    tradeoff_curve = compute_tradeoff_curve(y_test_cls, tradeoff_inputs)
    empirical_stability = compute_empirical_stability_validation(
        calibrated_clf,
        truncated_df,
        test_df,
        cal_test_probs,
        test_margins,
        test_reg_preds,
        stability_calibrators,
        tuned_threshold,
    )

    tn, fp, fn, tp = compute_confusion_counts(y_test_cls, test_preds)
    ece, reliability_bins = compute_ece_and_bins(y_test_cls, cal_test_probs)
    uncal_brier = float(brier_score_loss(y_test_cls, uncal_test_probs))

    reg_rmse = float(root_mean_squared_error(y_test_reg, test_reg_preds))
    reg_mae = float(mean_absolute_error(y_test_reg, test_reg_preds))
    elevated_mask = y_test_reg >= -10.0
    reg_elevated_mae = (
        float(mean_absolute_error(y_test_reg[elevated_mask], test_reg_preds[elevated_mask]))
        if elevated_mask.any()
        else reg_mae
    )

    evaluation_report = {
        "bootstrap_resamples": bootstrap_resamples,
        "test_event_count": int(len(y_test_cls)),
        "test_positive_count": int(y_test_cls.sum()),
        "models": models_out,
        "tradeoff_curve": tradeoff_curve,
        "empirical_stability": empirical_stability,
    }
    return HeldOutEvaluationResult(
        evaluation_report=evaluation_report,
        reliability_bins=reliability_bins,
        expected_calibration_error=ece,
        uncalibrated_brier_score=round(uncal_brier, 4),
        mean_predicted_prob=round(float(cal_test_probs.mean()), 5),
        uncalibrated_mean_prob=round(float(uncal_test_probs.mean()), 5),
        regressor_rmse=round(reg_rmse, 4),
        regressor_mae=round(reg_mae, 4),
        regressor_elevated_mae=round(reg_elevated_mae, 4),
        xgb_benchmark=xgb_bench,
        persistence_benchmark=pers_bench,
        tp=tp,
        fp=fp,
        tn=tn,
        fn=fn,
        stability_score=float(empirical_stability["stability_score"]),
    )


def evaluate_persisted_artifacts(
    artifacts_dir: Path = ARTIFACTS_DIR,
    recompute: bool = False,
    csv_path: Path | None = None,
    seed: int = 42,
) -> dict[str, Any]:
    """Load and validate persisted evaluation metadata or recompute persisted-model metrics."""
    meta_path = artifacts_dir / "model_metadata.json"
    if not meta_path.exists():
        raise FileNotFoundError(
            f"Model metadata missing in {artifacts_dir}. Run `python -m ml.train` first."
        )

    predictor = ConjunctionPredictor.from_artifacts(artifacts_dir=artifacts_dir)
    metadata = predictor.metadata
    if not recompute:
        return {
            "model_version": metadata.get("model_version"),
            "dataset_sha256": metadata.get("dataset_sha256"),
            "metrics": metadata.get("metrics", {}),
            "reliability_bins": metadata.get("reliability_bins", []),
            "evaluation_report": metadata.get("evaluation_report", {}),
        }

    raw_df, dataset_source, dataset_sha256 = load_cdm_dataset_with_provenance(
        csv_path=csv_path,
        seed=seed,
    )
    targets_df = extract_event_targets(raw_df, high_risk_threshold=HIGH_RISK_LOG10_THRESHOLD)
    truncated_df, _ = truncate_at_cutoff(raw_df, cutoff_days=CUTOFF_DAYS)
    features_df = build_event_features(truncated_df, cutoff_days=CUTOFF_DAYS)
    dataset = features_df.merge(targets_df, on="event_id", how="inner")

    splits = split_event_ids_four_way(
        dataset[["event_id", "target_high_risk"]],
        early_stop_fraction=0.10,
        cal_fraction=0.15,
        test_fraction=0.15,
        seed=seed,
    )
    test_df = dataset[dataset["event_id"].isin(splits.test_ids)].reset_index(drop=True)
    x_test = np.ascontiguousarray(test_df[predictor.feature_columns].to_numpy(dtype=np.float64))
    y_test_cls = test_df["target_high_risk"].to_numpy()
    y_test_reg = test_df["final_risk"].to_numpy()
    test_reg_preds = predictor._regressor.predict(x_test)

    logit_adapter = XGBLogitAdapter(predictor._classifier, predictor.feature_columns)
    result = evaluate_held_out_suite(
        calibrated_clf=predictor._calibrated_classifier,
        logit_adapter=logit_adapter,
        lr_cal=None,
        rf_cal=None,
        persistence=PersistenceBaseline(risk_threshold=HIGH_RISK_LOG10_THRESHOLD),
        truncated_df=truncated_df,
        test_df=test_df,
        x_test=x_test,
        y_test_cls=y_test_cls,
        y_test_reg=y_test_reg,
        test_reg_preds=test_reg_preds,
        stability_calibrators=predictor.stability_calibrators,
        tuned_threshold=predictor.default_threshold,
        seed=seed,
    )
    return {
        "model_version": metadata.get("model_version"),
        "dataset_source": dataset_source,
        "dataset_sha256": dataset_sha256,
        "expected_calibration_error": result.expected_calibration_error,
        "uncalibrated_brier_score": result.uncalibrated_brier_score,
        "reliability_bins": result.reliability_bins,
        "evaluation_report": result.evaluation_report,
    }


def _parse_cli_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Inspect or recompute held-out evaluation benchmarks for persisted models."
    )
    parser.add_argument(
        "--artifacts-dir",
        type=Path,
        default=ARTIFACTS_DIR,
        help="Directory containing trained model artifacts and model_metadata.json.",
    )
    parser.add_argument(
        "--recompute",
        action="store_true",
        help="Re-run held-out test evaluation using the persisted XGBoost + LightGBM models.",
    )
    parser.add_argument(
        "--csv-path",
        type=Path,
        default=None,
        help="Optional CDM CSV override when --recompute is passed.",
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=42,
        help="Random seed for split reproduction when --recompute is passed.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    cli_args = _parse_cli_args()
    summary = evaluate_persisted_artifacts(
        artifacts_dir=cli_args.artifacts_dir,
        recompute=cli_args.recompute,
        csv_path=cli_args.csv_path,
        seed=cli_args.seed,
    )
    print(json.dumps(summary, indent=2))
