"""Policy-preset thresholding, per-policy XGBoost calibration, residual CDF fallback, and test evaluation."""

from __future__ import annotations

from hashlib import sha256
import math
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss
from xgboost import XGBClassifier
import yaml

from ml.data import RAW, ROOT, SEED, digest, load_training, make_labels, prepare_features, save_joblib, split_events
from ml.evaluation import (
    DEFAULT_BOOTSTRAP_RESAMPLES,
    DEFAULT_BOOTSTRAP_SEED,
    LOW_POSITIVES_THRESHOLD,
    bootstrap_metric_ci,
)
from ml.features import DEFAULT_RISK_THRESHOLD, HORIZONS, extract_features
from ml.inference import CALIBRATION_EPSILON, calibrated_scores, logit, risk_estimates
from ml.training import pipeline

DEFAULT_POLICIES_PATH = ROOT / "config" / "policies.yaml"
POLICY_MODELS_DIR = ROOT / "registry" / "models" / "policies"
BASE_MODEL_PATH = ROOT / "registry" / "models" / "orbitguard.joblib"
MIN_TRAIN_POSITIVES = 10
MIN_VAL_POSITIVES = 5
CURVE_COST_RATIOS = (2.0, 5.0, 10.0, 20.0, 40.0, 60.0, 100.0)


def log10_to_pc(log10_risk: float) -> float:
    """Convert base-10 log collision risk to probability in (0, 1]."""
    value = float(log10_risk)
    if not np.isfinite(value) or value > 0.0:
        raise ValueError("log10_risk must be finite and <= 0.0")
    return float(10.0 ** max(value, -300.0))


def pc_to_log10(pc: float) -> float:
    """Convert collision probability in (0, 1] to base-10 log risk."""
    value = float(pc)
    if not np.isfinite(value) or value <= 0.0 or value > 1.0:
        raise ValueError("Pc must be finite and in (0, 1]")
    return float(math.log10(value))


def load_policies(path: Path = DEFAULT_POLICIES_PATH) -> list[dict[str, Any]]:
    """Load and validate policy presets from YAML config."""
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    items = raw.get("policies", [])
    if not isinstance(items, list) or not items:
        raise ValueError("policies.yaml must define a non-empty 'policies' list")

    parsed: list[dict[str, Any]] = []
    for entry in items:
        red = float(entry["red_log10"])
        watch = None if entry.get("watch_log10") is None else float(entry["watch_log10"])
        attention = None if entry.get("attention_log10") is None else float(entry["attention_log10"])
        if watch is not None and watch > red:
            raise ValueError(f"Policy {entry['id']}: watch_log10 ({watch}) must be <= red_log10 ({red})")
        parsed.append(
            {
                "id": str(entry["id"]),
                "name": str(entry["name"]),
                "description": str(entry["description"]),
                "red_log10": red,
                "red_pc": log10_to_pc(red),
                "watch_log10": watch,
                "watch_pc": None if watch is None else log10_to_pc(watch),
                "attention_log10": attention,
                "attention_pc": None if attention is None else log10_to_pc(attention),
                "source_note": str(entry["source_note"]),
                "cost_ratio_default": float(entry.get("cost_ratio_default", 20.0)),
                "allow_custom_threshold": bool(entry.get("allow_custom_threshold", False)),
            }
        )
    return parsed


def resolve_policy(
    policy_id: str,
    *,
    red_log10: float | None = None,
    watch_log10: float | None = None,
    policies_path: Path = DEFAULT_POLICIES_PATH,
) -> dict[str, Any]:
    """Resolve a preset or custom policy definition."""
    catalog = {p["id"]: p for p in load_policies(policies_path)}
    if policy_id not in catalog:
        raise ValueError(f"Unknown policy_id: {policy_id}")
    policy = dict(catalog[policy_id])
    if policy["allow_custom_threshold"] and red_log10 is not None:
        policy["red_log10"] = float(red_log10)
        policy["red_pc"] = log10_to_pc(policy["red_log10"])
        if watch_log10 is not None:
            w = float(watch_log10)
            if w > policy["red_log10"]:
                raise ValueError("Custom watch_log10 must be <= red_log10")
            policy["watch_log10"] = w
            policy["watch_pc"] = log10_to_pc(w)
    elif policy["allow_custom_threshold"] and watch_log10 is not None:
        w = float(watch_log10)
        if w > policy["red_log10"]:
            raise ValueError("Custom watch_log10 must be <= red_log10")
        policy["watch_log10"] = w
        policy["watch_pc"] = log10_to_pc(w)
    return policy


def decide_policy_tier(
    *,
    p_high: float,
    cost_ratio: float,
    watch_log10: float | None = None,
    p_watch: float | None = None,
) -> dict[str, Any]:
    """Apply cost-sensitive Bayes cutoff and optional WATCH tier."""
    if cost_ratio <= 0 or not np.isfinite(cost_ratio):
        raise ValueError("cost_ratio must be positive and finite")
    threshold = float(1.0 / (1.0 + cost_ratio))
    watch_threshold = threshold if watch_log10 is not None else None

    if p_high >= threshold:
        decision = "MANOEUVRE"
        tier = "MANOEUVRE"
        confidence = float(p_high)
    elif watch_log10 is not None and p_watch is not None and p_watch >= threshold:
        decision = "NO_MANOEUVRE"
        tier = "WATCH"
        confidence = float(1.0 - p_high)
    else:
        decision = "NO_MANOEUVRE"
        tier = "NO_MANOEUVRE"
        confidence = float(1.0 - p_high)

    return {
        "decision": decision,
        "tier": tier,
        "threshold_used": threshold,
        "watch_threshold_used": watch_threshold,
        "confidence": float(np.clip(confidence, 0.0, 1.0)),
    }


def _sorted_residuals_by_cdm_bin(residuals: np.ndarray, cdm_counts: np.ndarray) -> dict[str, np.ndarray]:
    sparse_mask = cdm_counts <= 3
    dense_mask = ~sparse_mask
    bins: dict[str, np.ndarray] = {"global": np.sort(np.asarray(residuals, dtype=float))}
    if int(sparse_mask.sum()) >= 30:
        bins["sparse"] = np.sort(np.asarray(residuals[sparse_mask], dtype=float))
    if int(dense_mask.sum()) >= 30:
        bins["dense"] = np.sort(np.asarray(residuals[dense_mask], dtype=float))
    return bins


def residual_cdf_exceedance(
    y_hat: np.ndarray,
    threshold_log10: float,
    residual_bins: dict[str, np.ndarray],
    cdm_counts: np.ndarray | None = None,
) -> np.ndarray:
    """Compute P(final >= tau) = 1 - F_resid(tau - y_hat) from validation residuals."""
    y_hat_arr = np.asarray(y_hat, dtype=float)
    global_resid = residual_bins["global"]
    probs = np.empty(len(y_hat_arr), dtype=float)

    for idx, pred in enumerate(y_hat_arr):
        pool = global_resid
        if cdm_counts is not None:
            key = "sparse" if cdm_counts[idx] <= 3 else "dense"
            pool = residual_bins.get(key, global_resid)
        cutoff = float(threshold_log10) - float(pred)
        # Empirical CDF F_resid(cutoff) = fraction of validation residuals <= cutoff
        cdf = float(np.searchsorted(pool, cutoff, side="right") / len(pool))
        probs[idx] = float(np.clip(1.0 - cdf, CALIBRATION_EPSILON, 1.0 - CALIBRATION_EPSILON))
    return probs


def _fit_xgb_for_threshold(
    x_train: pd.DataFrame,
    y_train: np.ndarray,
    x_val: pd.DataFrame,
    y_val: np.ndarray,
) -> dict[str, Any]:
    """Fit class-weighted XGBoost on train and Platt calibrator on validation only."""
    pos_train = int(y_train.sum())
    pos_val = int(y_val.sum())
    if pos_train < MIN_TRAIN_POSITIVES or pos_val < MIN_VAL_POSITIVES or (len(y_val) - pos_val) < MIN_VAL_POSITIVES:
        return {
            "mode": "regression_based_estimate",
            "classifier": None,
            "calibrator": None,
            "reason": f"insufficient_positives (train={pos_train}, val={pos_val})",
        }

    neg_train = len(y_train) - pos_train
    class_weight = min(20.0, float(np.sqrt(neg_train / pos_train)))
    weights = np.where(y_train, class_weight, 1.0)
    clf = pipeline(
        XGBClassifier(
            n_estimators=180,
            max_depth=4,
            learning_rate=0.055,
            min_child_weight=4,
            subsample=0.85,
            colsample_bytree=0.8,
            reg_lambda=4,
            n_jobs=4,
            tree_method="hist",
            random_state=SEED,
        )
    )
    clf.fit(x_train, y_train, model__sample_weight=weights)
    val_raw = clf.predict_proba(x_val)[:, 1]
    calibrator = LogisticRegression(C=1.0, random_state=SEED).fit(logit(val_raw).reshape(-1, 1), y_val)
    return {
        "mode": "calibrated_classifier",
        "classifier": clf,
        "calibrator": calibrator,
        "reason": "trained_on_train_calibrated_on_validation",
    }


def train_policy_artifacts(
    *,
    data_path: Path = RAW / "train_data.zip",
    base_model_path: Path = BASE_MODEL_PATH,
    policies_path: Path = DEFAULT_POLICIES_PATH,
    output_dir: Path = POLICY_MODELS_DIR,
) -> dict[str, Path]:
    """Train and cache per-policy classifiers + validation residual CDF artifacts."""
    base_bundle = joblib.load(base_model_path)
    base_48 = base_bundle["models"][48]
    model_version = str(base_48["version"])
    features_schema = list(base_48["features"])

    checksum = digest(data_path)
    cdm = load_training(data_path)
    labels = make_labels(cdm, DEFAULT_RISK_THRESHOLD)
    eligible_ids = cdm.loc[cdm["time_to_tca"].ge(2.0) & np.isfinite(cdm["risk"]) & cdm["risk"].le(0), "event_id"].unique()
    partitions = split_events(labels.loc[labels.index.intersection(eligible_ids)])

    features = prepare_features(cdm, labels, 48, DEFAULT_RISK_THRESHOLD, checksum)
    train_idx = features.index.intersection(partitions["train"])
    val_idx = features.index.intersection(partitions["validation"])

    x_train = features.loc[train_idx, features_schema]
    x_val = features.loc[val_idx, features_schema]
    y_train_cont = labels.loc[train_idx, "final_risk_log10"].to_numpy(dtype=float)
    y_val_cont = labels.loc[val_idx, "final_risk_log10"].to_numpy(dtype=float)

    # Validation residuals from the base 48h regressor (zero test leakage)
    val_yhat = risk_estimates(base_48, x_val)[base_48["risk_model"]]
    val_residuals = y_val_cont - val_yhat
    val_cdm_counts = x_val["cdm_count"].to_numpy(dtype=float)
    residual_bins = _sorted_residuals_by_cdm_bin(val_residuals, val_cdm_counts)

    output_dir.mkdir(parents=True, exist_ok=True)
    written: dict[str, Path] = {}
    for policy in load_policies(policies_path):
        pid = policy["id"]
        if policy["allow_custom_threshold"]:
            payload = {
                "schema_version": 1,
                "policy_id": pid,
                "model_version": model_version,
                "dataset_sha256": checksum,
                "features": features_schema,
                "red_log10": policy["red_log10"],
                "watch_log10": policy["watch_log10"],
                "mode": "regression_based_estimate",
                "classifier": None,
                "calibrator": None,
                "watch_artifact": None,
                "residual_bins": residual_bins,
            }
        else:
            y_train_bin = y_train_cont >= policy["red_log10"]
            y_val_bin = y_val_cont >= policy["red_log10"]
            fitted = _fit_xgb_for_threshold(x_train, y_train_bin, x_val, y_val_bin)
            watch_art = None
            if policy["watch_log10"] is not None:
                y_train_w = y_train_cont >= policy["watch_log10"]
                y_val_w = y_val_cont >= policy["watch_log10"]
                watch_art = _fit_xgb_for_threshold(x_train, y_train_w, x_val, y_val_w)
            payload = {
                "schema_version": 1,
                "policy_id": pid,
                "model_version": model_version,
                "dataset_sha256": checksum,
                "features": features_schema,
                "red_log10": policy["red_log10"],
                "watch_log10": policy["watch_log10"],
                "mode": fitted["mode"],
                "reason": fitted["reason"],
                "classifier": fitted["classifier"],
                "calibrator": fitted["calibrator"],
                "watch_artifact": watch_art,
                "residual_bins": residual_bins,
            }
        dest = output_dir / f"clf_{pid}.joblib"
        save_joblib(payload, dest)
        written[pid] = dest
    return written


def _score_classifier_or_residual(
    artifact: dict[str, Any] | None,
    base_48: dict[str, Any],
    frame: pd.DataFrame,
    threshold_log10: float,
    residual_bins: dict[str, np.ndarray],
) -> tuple[np.ndarray, str]:
    if artifact is not None and artifact.get("classifier") is not None and artifact.get("calibrator") is not None:
        raw = artifact["classifier"].predict_proba(frame[artifact["features"]])[:, 1]
        probs = artifact["calibrator"].predict_proba(logit(raw).reshape(-1, 1))[:, 1]
        return np.clip(probs, CALIBRATION_EPSILON, 1.0 - CALIBRATION_EPSILON), "calibrated_classifier"

    if threshold_log10 == base_48.get("risk_threshold"):
        scores, _ = calibrated_scores(base_48, frame[base_48["features"]])
        return scores, "calibrated_classifier"
    if not residual_bins:
        raise ValueError("Verified validation residuals are required for this risk threshold.")
    y_hat = risk_estimates(base_48, frame[base_48["features"]])[base_48["risk_model"]]
    cdm_counts = frame["cdm_count"].to_numpy(dtype=float) if "cdm_count" in frame else None
    return residual_cdf_exceedance(y_hat, threshold_log10, residual_bins, cdm_counts), "regression_based_estimate"


def predict_policy_for_event(
    *,
    event_id: str,
    rows: pd.DataFrame,
    base_48: dict[str, Any],
    policy: dict[str, Any],
    policy_artifact: dict[str, Any] | None,
    cost_ratio: float,
) -> dict[str, Any]:
    """Compute policy-aware probability, decision, and tier for one held-out event."""
    extracted = extract_features(rows, 48, DEFAULT_RISK_THRESHOLD)
    frame = pd.DataFrame([extracted.values], columns=base_48["features"], dtype=float)
    residual_bins = (policy_artifact or {}).get("residual_bins") or {}

    p_high_arr, mode = _score_classifier_or_residual(
        policy_artifact if not policy["allow_custom_threshold"] else None,
        base_48,
        frame,
        policy["red_log10"],
        residual_bins,
    )
    p_high = float(p_high_arr[0])

    p_watch: float | None = None
    if policy["watch_log10"] is not None:
        watch_art = (policy_artifact or {}).get("watch_artifact") if not policy["allow_custom_threshold"] else None
        if watch_art is not None and watch_art.get("classifier") is not None:
            watch_payload = {
                "features": policy_artifact["features"],
                "classifier": watch_art["classifier"],
                "calibrator": watch_art["calibrator"],
            }
        else:
            watch_payload = None
        p_watch_arr, _ = _score_classifier_or_residual(
            watch_payload,
            base_48,
            frame,
            policy["watch_log10"],
            residual_bins,
        )
        p_watch = float(max(p_watch_arr[0], p_high))

    tiered = decide_policy_tier(
        p_high=p_high,
        cost_ratio=cost_ratio,
        watch_log10=policy["watch_log10"],
        p_watch=p_watch,
    )
    return {
        "event_id": event_id,
        "policy_id": policy["id"],
        "policy_name": policy["name"],
        "decision": tiered["decision"],
        "tier": tiered["tier"],
        "p_high": p_high,
        "p_watch": p_watch,
        "threshold_used": tiered["threshold_used"],
        "watch_threshold_used": tiered["watch_threshold_used"],
        "confidence": tiered["confidence"],
        "red_log10": policy["red_log10"],
        "watch_log10": policy["watch_log10"],
        "cost_ratio": float(cost_ratio),
        "estimation_mode": mode,
        "estimation_label": "Calibrated XGBoost" if mode == "calibrated_classifier" else "Regression-based estimate",
        "source_note": policy["source_note"],
        "advisory_notice": "Recommendation only. An operator approves every action.",
    }


def _fast_bootstrap_ci(
    values: np.ndarray,
    *,
    point_estimate: float | None,
    n_events: int,
    positive_count: int,
    n_resamples: int,
    seed: int,
    min_positives: int = 1,
) -> dict[str, Any]:
    low_positives_warning = positive_count < LOW_POSITIVES_THRESHOLD
    base = {
        "sample_size": n_events,
        "positive_count": positive_count,
        "low_positives_warning": low_positives_warning,
        "bootstrap_resamples": n_resamples,
        "bootstrap_seed": seed,
    }
    if n_events < 1 or positive_count < min_positives or point_estimate is None or not np.isfinite(point_estimate):
        return {**base, "status": "not_enough_data", "message": "Not enough data", "estimate": None, "ci_95": None}
    finite = values[np.isfinite(values)]
    if len(finite) == 0:
        return {**base, "status": "not_enough_data", "message": "Not enough data", "estimate": None, "ci_95": None}
    lo, hi = np.quantile(finite, [0.025, 0.975])
    return {**base, "status": "ok", "message": None, "estimate": float(point_estimate), "ci_95": [float(lo), float(hi)]}


def _summarize_policy_predictions(
    *,
    y_true: np.ndarray,
    scores: np.ndarray,
    selected: np.ndarray,
    n_resamples: int = DEFAULT_BOOTSTRAP_RESAMPLES,
    seed: int = DEFAULT_BOOTSTRAP_SEED,
) -> dict[str, Any]:
    if n_resamples < DEFAULT_BOOTSTRAP_RESAMPLES:
        raise ValueError(f"At least {DEFAULT_BOOTSTRAP_RESAMPLES} bootstrap resamples are required.")
    y_b = np.asarray(y_true, dtype=bool)
    sel_b = np.asarray(selected, dtype=bool)
    sc = np.clip(np.asarray(scores, dtype=float), 0.0, 1.0)
    n_events = len(y_b)
    pos = int(y_b.sum())

    tp = int(np.count_nonzero(y_b & sel_b))
    fn = int(np.count_nonzero(y_b & ~sel_b))
    fp = int(np.count_nonzero(~y_b & sel_b))

    pt_recall = float(tp / pos) if pos > 0 else None
    pt_f2 = float(5 * tp / (5 * tp + 4 * fn + fp)) if (pos > 0 and (5 * tp + 4 * fn + fp) > 0) else None
    pt_pr_auc = float(average_precision_score(y_b, sc)) if len(np.unique(y_b)) == 2 else None
    pt_brier = float(brier_score_loss(y_b, sc)) if n_events > 0 else None

    rng = np.random.default_rng(seed)
    idx_matrix = rng.integers(0, n_events, size=(n_resamples, n_events)) if n_events > 0 else np.empty((0, 0), dtype=int)
    yi = y_b[idx_matrix]
    si = sel_b[idx_matrix]
    sci = sc[idx_matrix]

    tp_b = np.count_nonzero(yi & si, axis=1)
    fn_b = np.count_nonzero(yi & ~si, axis=1)
    fp_b = np.count_nonzero(~yi & si, axis=1)
    pos_b = tp_b + fn_b

    recall_vals = np.where(pos_b > 0, tp_b / np.maximum(pos_b, 1), np.nan)
    f2_denom = 5 * tp_b + 4 * fn_b + fp_b
    f2_vals = np.where((pos_b > 0) & (f2_denom > 0), 5 * tp_b / np.maximum(f2_denom, 1), np.nan)
    brier_vals = np.mean((sci - yi.astype(float)) ** 2, axis=1) if n_events > 0 else np.array([], dtype=float)

    # Fast exact average precision over sorted scores per resample only when positives exist
    pr_vals = np.full(n_resamples, np.nan, dtype=float)
    if pos > 0 and pos < n_events:
        for b in range(n_resamples):
            yb_row = yi[b]
            p_cnt = int(pos_b[b])
            if 0 < p_cnt < n_events:
                order = np.argsort(-sci[b], kind="mergesort")
                sorted_y = yb_row[order]
                tp_cum = np.cumsum(sorted_y)
                ranks = np.arange(1, n_events + 1)
                pr_vals[b] = float(np.sum(tp_cum[sorted_y] / ranks[sorted_y]) / p_cnt)

    missed_ci = _fast_bootstrap_ci(
        fn_b.astype(float), point_estimate=float(fn), n_events=n_events, positive_count=pos,
        n_resamples=n_resamples, seed=seed, min_positives=0,
    )
    unnec_ci = _fast_bootstrap_ci(
        fp_b.astype(float), point_estimate=float(fp), n_events=n_events, positive_count=pos,
        n_resamples=n_resamples, seed=seed, min_positives=0,
    )

    return {
        "positives": pos,
        "recall": _fast_bootstrap_ci(
            recall_vals, point_estimate=pt_recall, n_events=n_events, positive_count=pos,
            n_resamples=n_resamples, seed=seed, min_positives=1,
        ),
        "missed_threats": fn,
        "missed_threats_ci_95": missed_ci["ci_95"],
        "unnecessary_manoeuvres": fp,
        "unnecessary_manoeuvres_ci_95": unnec_ci["ci_95"],
        "pr_auc": _fast_bootstrap_ci(
            pr_vals, point_estimate=pt_pr_auc, n_events=n_events, positive_count=pos,
            n_resamples=n_resamples, seed=seed, min_positives=1,
        ),
        "f2": _fast_bootstrap_ci(
            f2_vals, point_estimate=pt_f2, n_events=n_events, positive_count=pos,
            n_resamples=n_resamples, seed=seed, min_positives=1,
        ),
        "brier": _fast_bootstrap_ci(
            brier_vals, point_estimate=pt_brier, n_events=n_events, positive_count=pos,
            n_resamples=n_resamples, seed=seed, min_positives=0,
        ),
    }


def held_out_catalog_frame(bundle: dict[str, Any]) -> tuple[list[str], pd.DataFrame, np.ndarray]:
    catalog = bundle["catalog"]
    event_ids = sorted(catalog)
    frame = bundle.get("_catalog_features_48")
    if frame is None:
        rows = [extract_features(catalog[event_id], 48, DEFAULT_RISK_THRESHOLD).values for event_id in event_ids]
        frame = pd.DataFrame(rows, columns=bundle["models"][48]["features"], dtype=float)
    else:
        frame = frame.loc[event_ids].reset_index(drop=True)
    targets = np.asarray([bundle["outcomes"][event_id]["final_risk_log10"] for event_id in event_ids], dtype=float)
    return event_ids, frame, targets


def evaluate_policy_on_test(
    *,
    bundle: dict[str, Any],
    policy: dict[str, Any],
    policy_artifact: dict[str, Any] | None,
    cost_ratio: float,
    model_version: str,
    data_hash: str,
    n_resamples: int = DEFAULT_BOOTSTRAP_RESAMPLES,
    seed: int = DEFAULT_BOOTSTRAP_SEED,
) -> dict[str, Any]:
    """Evaluate baseline vs model on the held-out test catalog under a given policy."""
    base_48 = bundle["models"][48]
    _, frame, y_final = held_out_catalog_frame(bundle)
    y_true = y_final >= policy["red_log10"]
    n_events = len(y_true)
    n_positive = int(y_true.sum())

    residual_bins = (policy_artifact or {}).get("residual_bins") or {}
    model_scores, mode = _score_classifier_or_residual(
        policy_artifact if not policy["allow_custom_threshold"] else None,
        base_48,
        frame,
        policy["red_log10"],
        residual_bins,
    )
    threshold = float(1.0 / (1.0 + cost_ratio))
    model_selected = model_scores >= threshold

    latest_risk = frame["risk_latest"].to_numpy(dtype=float)
    baseline_scores = np.clip(np.power(10.0, np.minimum(latest_risk, 0.0)), CALIBRATION_EPSILON, 1.0 - CALIBRATION_EPSILON)
    baseline_selected = latest_risk >= policy["red_log10"]

    baseline_summary = _summarize_policy_predictions(
        y_true=y_true, scores=baseline_scores, selected=baseline_selected, n_resamples=n_resamples, seed=seed
    )
    model_summary = _summarize_policy_predictions(
        y_true=y_true, scores=model_scores, selected=model_selected, n_resamples=n_resamples, seed=seed
    )

    curve = []
    for ratio in sorted(set([*CURVE_COST_RATIOS, float(cost_ratio)])):
        thr = float(1.0 / (1.0 + ratio))
        m_sel = model_scores >= thr
        # For baseline probability cutoff sweep, map ratio threshold against 10^latest_risk
        b_sel = baseline_scores >= thr
        curve.append(
            {
                "cost_ratio": float(ratio),
                "threshold": thr,
                "baseline_missed": int(np.count_nonzero(y_true & ~b_sel)),
                "baseline_unnecessary": int(np.count_nonzero(~y_true & b_sel)),
                "model_missed": int(np.count_nonzero(y_true & ~m_sel)),
                "model_unnecessary": int(np.count_nonzero(~y_true & m_sel)),
            }
        )

    return {
        "policy_id": policy["id"],
        "policy_name": policy["name"],
        "split_name": "test",
        "model_version": model_version,
        "data_hash": data_hash,
        "red_log10": policy["red_log10"],
        "watch_log10": policy["watch_log10"],
        "cost_ratio": float(cost_ratio),
        "decision_threshold": threshold,
        "n_events": n_events,
        "n_positive": n_positive,
        "low_statistical_power": n_positive < LOW_POSITIVES_THRESHOLD,
        "status": "insufficient_positives" if n_positive == 0 else "ok",
        "estimation_mode": mode,
        "estimation_label": "Calibrated XGBoost" if mode == "calibrated_classifier" else "Regression-based estimate",
        "source_note": policy["source_note"],
        "baseline": baseline_summary,
        "model": model_summary,
        "curve": curve,
        "advisory_notice": "Recommendation only. An operator approves every action.",
        "dataset_caveats": [
            "Final recorded CDM risk is a proxy label, not an observed collision.",
            "ESA Kelvins sets over-represent high-risk events; relative baseline comparison on identical events is the primary claim.",
        ],
    }


def dataset_hash(path: Path = RAW / "train_data.zip") -> str:
    if path.is_file():
        return digest(path)
    return sha256(b"missing-raw-archive").hexdigest()
