"""Selective decisions (ESCALATE), cross-fitted validation error predictor, and risk-coverage curves."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from ml.data import RAW, ROOT, SEED, digest, load_training, make_labels, prepare_features, save_joblib
from ml.evaluation import DEFAULT_BOOTSTRAP_RESAMPLES, DEFAULT_BOOTSTRAP_SEED, LOW_POSITIVES_THRESHOLD
from ml.features import DEFAULT_RISK_THRESHOLD, extract_features
from ml.inference import calibrated_scores, risk_estimates
from ml.policies import _score_classifier_or_residual

SELECTIVE_ARTIFACT_PATH = ROOT / "registry" / "models" / "selective_error_predictor.joblib"
SPLIT_MANIFEST_PATH = ROOT / "registry" / "metrics" / "split_manifest.json"
SIGNAL_COLUMNS = [
    "margin",
    "interval_straddles",
    "interval_overlap_fraction",
    "stability_score",
    "model_disagreement",
    "regressor_spread",
    "cdm_count",
    "log1p_combined_sigma",
]
COVERAGE_GRID = (0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0)


def compute_uncertainty_signals(
    *,
    p_high: float,
    decision_threshold: float,
    risk_threshold_log10: float,
    lower_log10: float,
    upper_log10: float,
    direct_log10: float,
    residual_log10: float,
    selected_reg_log10: float,
    stability_score: float | None,
    cdm_count: int,
    sigma_values: list[float] | tuple[float, ...],
) -> tuple[dict[str, float], list[dict[str, str]]]:
    """Compute pre-cutoff uncertainty signals and plain-English escalation reasons."""
    margin = abs(float(p_high) - float(decision_threshold))
    straddles = bool(lower_log10 < risk_threshold_log10 <= upper_log10)
    width = max(1e-6, float(upper_log10) - float(lower_log10))
    if straddles:
        side_a = risk_threshold_log10 - lower_log10
        side_b = upper_log10 - risk_threshold_log10
        overlap = float(min(side_a, side_b) / width)
    else:
        overlap = 0.0

    stab = float(stability_score) if stability_score is not None and np.isfinite(stability_score) else 0.5
    clf_action = float(p_high) >= float(decision_threshold)
    reg_action = float(selected_reg_log10) >= float(risk_threshold_log10)
    disagree = bool(clf_action != reg_action)
    reg_spread = abs(float(direct_log10) - float(residual_log10))

    finite_sigmas = [float(s) for s in sigma_values if s is not None and np.isfinite(s) and s >= 0.0]
    combined_sigma = float(math.sqrt(sum(s * s for s in finite_sigmas))) if finite_sigmas else 0.0
    log1p_sigma = float(math.log1p(combined_sigma))

    signals = {
        "margin": float(margin),
        "interval_straddles": float(straddles),
        "interval_overlap_fraction": float(overlap),
        "stability_score": float(stab),
        "model_disagreement": float(disagree),
        "regressor_spread": float(reg_spread),
        "cdm_count": float(cdm_count),
        "log1p_combined_sigma": log1p_sigma,
    }

    reasons: list[dict[str, str]] = []
    if straddles:
        reasons.append({"code": "INTERVAL_STRADDLE", "text": "Prediction interval crosses the threshold"})
    if disagree:
        reasons.append({"code": "MODEL_DISAGREEMENT", "text": "Models disagree"})
    if stab < 0.8:
        reasons.append({"code": "FRAGILE_STABILITY", "text": "Fragile under stress tests"})
    if cdm_count < 3:
        reasons.append({"code": "SPARSE_CDMS", "text": "Few CDMs received"})
    if margin < 0.05:
        reasons.append({"code": "CLOSE_CALL", "text": "Close to decision cutoff"})
    if combined_sigma > 10000.0:
        reasons.append({"code": "LARGE_COVARIANCE", "text": "Large covariance uncertainty"})

    return signals, reasons


def _error_predictor_pipeline() -> Pipeline:
    return Pipeline(
        [
            ("impute", SimpleImputer(strategy="median")),
            ("scale", StandardScaler()),
            ("clf", LogisticRegression(C=0.5, class_weight="balanced", max_iter=500, random_state=SEED)),
        ]
    )


def fit_error_predictor_on_validation(
    *,
    signal_frame: pd.DataFrame,
    errors: np.ndarray,
    validation_ids: set[str] | None = None,
    test_ids: set[str] | None = None,
) -> dict[str, Any]:
    """Fit cross-fitted error predictor strictly on validation rows (zero test leakage)."""
    if validation_ids is not None and test_ids is not None:
        overlap = validation_ids.intersection(test_ids)
        if overlap:
            raise ValueError(f"Validation/test leakage detected: {len(overlap)} overlapping event IDs")

    x = signal_frame[SIGNAL_COLUMNS].to_numpy(dtype=float)
    y_err = np.asarray(errors, dtype=bool)
    n_val = len(y_err)
    n_err = int(y_err.sum())

    if n_val < 10 or n_err < 2 or n_err == n_val:
        # Fallback trust when validation has <2 errors
        oof_trust = np.clip(signal_frame["margin"].to_numpy(dtype=float) * 2.0, 0.0, 1.0)
        return {
            "schema_version": 1,
            "predictor": None,
            "oof_trust": oof_trust,
            "oof_errors": y_err,
            "validation_events": n_val,
            "validation_errors": n_err,
        }

    n_splits = min(5, n_err, n_val - n_err)
    if n_splits >= 2:
        cv = StratifiedKFold(n_splits=n_splits, shuffle=True, random_state=SEED)
        oof_p_err = cross_val_predict(_error_predictor_pipeline(), x, y_err, cv=cv, method="predict_proba")[:, 1]
    else:
        oof_p_err = np.full(n_val, n_err / n_val, dtype=float)

    fitted = _error_predictor_pipeline().fit(x, y_err)
    return {
        "schema_version": 1,
        "predictor": fitted,
        "oof_trust": np.clip(1.0 - oof_p_err, 0.0, 1.0),
        "oof_errors": y_err,
        "validation_events": n_val,
        "validation_errors": n_err,
    }


def predict_trust_from_signals(artifact: dict[str, Any] | None, signals: dict[str, float]) -> float:
    if artifact is not None and artifact.get("predictor") is not None:
        row = np.array([[signals[col] for col in SIGNAL_COLUMNS]], dtype=float)
        p_err = float(artifact["predictor"].predict_proba(row)[0, 1])
        return float(np.clip(1.0 - p_err, 0.0, 1.0))
    # Heuristic margin+stability trust fallback when predictor unavailable
    return float(np.clip(0.5 * min(1.0, signals["margin"] * 5.0) + 0.5 * signals["stability_score"], 0.0, 1.0))


def risk_coverage_curve(
    *,
    trust_scores: np.ndarray,
    errors: np.ndarray,
    missed_threats: np.ndarray,
    event_ids: list[str] | None = None,
    coverages: tuple[float, ...] = COVERAGE_GRID,
) -> list[dict[str, float]]:
    """Compute risk-coverage points sorted descending by trust."""
    trust = np.asarray(trust_scores, dtype=float)
    err = np.asarray(errors, dtype=float)
    fn = np.asarray(missed_threats, dtype=float)
    n = len(trust)
    if n == 0:
        return []

    ids = [str(i) for i in range(n)] if event_ids is None else [str(eid) for eid in event_ids]
    order = sorted(range(n), key=lambda idx: (-trust[idx], ids[idx]))
    err_sorted = err[order]
    fn_sorted = fn[order]
    cum_err = np.cumsum(err_sorted)
    cum_fn = np.cumsum(fn_sorted)

    points: list[dict[str, float]] = []
    for cov in coverages:
        k = max(1, min(n, int(round(cov * n))))
        points.append(
            {
                "coverage": float(cov),
                "auto_decided": int(k),
                "escalated": int(n - k),
                "error_rate": float(cum_err[k - 1] / k),
                "missed_threat_rate": float(cum_fn[k - 1] / k),
            }
        )
    return points


def compute_aurc(points: list[dict[str, float]], key: str = "error_rate") -> float | None:
    """Normalized area under the risk-coverage curve over [c_min, c_max]."""
    if len(points) < 2:
        return float(points[0][key]) if len(points) == 1 else None
    cov = np.array([p["coverage"] for p in points], dtype=float)
    vals = np.array([p[key] for p in points], dtype=float)
    span = float(cov[-1] - cov[0])
    if span <= 0:
        return None
    trap_fn = getattr(np, "trapezoid", None) or np.trapz
    return float(trap_fn(vals, cov) / span)


def fit_operating_point_on_validation(
    *,
    val_trust: np.ndarray,
    val_errors: np.ndarray,
    val_missed: np.ndarray,
    target_missed_rate: float | None = None,
    max_escalation_rate: float | None = None,
) -> dict[str, Any]:
    """Select trust cutoff strictly on validation cross-fitted scores."""
    trust = np.asarray(val_trust, dtype=float)
    err = np.asarray(val_errors, dtype=bool)
    fn = np.asarray(val_missed, dtype=bool)
    n = len(trust)
    if n == 0:
        raise ValueError("Validation split is empty")

    order = np.argsort(-trust, kind="stable")
    sorted_t = trust[order]
    sorted_err = err[order]
    sorted_fn = fn[order]

    best_cutoff = float(sorted_t[-1])
    best_cov = 1.0
    best_val_err = float(err.mean())
    best_val_fn = float(fn.mean())

    for k in range(n, 0, -1):
        cov = k / n
        esc = 1.0 - cov
        m_rate = float(sorted_fn[:k].mean())
        e_rate = float(sorted_err[:k].mean())
        ok_missed = True if target_missed_rate is None else (m_rate <= target_missed_rate)
        ok_esc = True if max_escalation_rate is None else (esc <= max_escalation_rate)
        if ok_missed and ok_esc:
            best_cutoff = float(sorted_t[k - 1])
            best_cov = float(cov)
            best_val_err = e_rate
            best_val_fn = m_rate
            if max_escalation_rate is not None:
                # Maximize coverage while respecting max_escalation_rate -> stop at largest k
                break

    return {
        "trust_cutoff": best_cutoff,
        "validation_coverage": best_cov,
        "validation_escalation_rate": float(1.0 - best_cov),
        "validation_error_rate": best_val_err,
        "validation_missed_threat_rate": best_val_fn,
    }


def _bootstrap_selective_aurc(
    trust_ours: np.ndarray,
    trust_base: np.ndarray,
    errors_ours: np.ndarray,
    missed_ours: np.ndarray,
    errors_base: np.ndarray,
    missed_base: np.ndarray,
    *,
    n_resamples: int = DEFAULT_BOOTSTRAP_RESAMPLES,
    seed: int = DEFAULT_BOOTSTRAP_SEED,
) -> dict[str, Any]:
    n = len(trust_ours)
    rng = np.random.default_rng(seed)

    pts_o = risk_coverage_curve(trust_scores=trust_ours, errors=errors_ours, missed_threats=missed_ours)
    pts_b = risk_coverage_curve(trust_scores=trust_base, errors=errors_base, missed_threats=missed_base)
    aurc_o = compute_aurc(pts_o)
    aurc_b = compute_aurc(pts_b)

    o_samples: np.ndarray
    b_samples: np.ndarray
    if n > 0 and len(pts_o) >= 2:
        cov_arr = np.array([p["coverage"] for p in pts_o], dtype=float)
        k_arr = np.array([max(1, min(n, int(round(c * n)))) for c in cov_arr], dtype=int)
        k_idx = k_arr - 1
        span = float(cov_arr[-1] - cov_arr[0])
        idx = rng.integers(0, n, size=(n_resamples, n))
        trap_fn = getattr(np, "trapezoid", None) or np.trapz

        def _batch_aurc(t_arr: np.ndarray, e_arr: np.ndarray) -> np.ndarray:
            t_m = t_arr[idx]
            e_m = e_arr[idx].astype(float)
            order = np.argsort(-t_m, axis=1, kind="stable")
            e_sorted = np.take_along_axis(e_m, order, axis=1)
            cum_e = np.cumsum(e_sorted, axis=1)[:, k_idx]
            rates = cum_e / k_arr[None, :]
            return trap_fn(rates, cov_arr, axis=1) / span

        o_samples = _batch_aurc(trust_ours, errors_ours)
        b_samples = _batch_aurc(trust_base, errors_base)
    else:
        o_samples = np.array([], dtype=float)
        b_samples = np.array([], dtype=float)

    def _pack(pt: float | None, arr: np.ndarray) -> dict[str, Any]:
        fin = arr[np.isfinite(arr)] if len(arr) else arr
        if pt is None or len(fin) == 0:
            return {"estimate": None, "ci_95": None}
        lo, hi = np.quantile(fin, [0.025, 0.975])
        return {"estimate": float(pt), "ci_95": [float(lo), float(hi)]}

    return {
        "ours_aurc": _pack(aurc_o, o_samples),
        "baseline_aurc": _pack(aurc_b, b_samples),
        "improvement_observed": bool(aurc_o is not None and aurc_b is not None and aurc_o < aurc_b),
        "ours_curve": pts_o,
        "baseline_curve": pts_b,
    }


def build_and_cache_selective_predictor(
    *,
    bundle: dict[str, Any],
    data_path: Path = RAW / "train_data.zip",
    manifest_path: Path = SPLIT_MANIFEST_PATH,
    output_path: Path = SELECTIVE_ARTIFACT_PATH,
) -> dict[str, Any]:
    """Train cross-fitted selective error predictor strictly on validation split."""
    base_48 = bundle["models"][48]
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    val_ids = [int(eid) for eid in manifest["partitions"]["validation"]]
    test_ids_str = {str(eid) for eid in manifest["partitions"]["test"]}
    val_ids_str = {str(eid) for eid in val_ids}

    checksum = digest(data_path)
    cdm = load_training(data_path)
    labels = make_labels(cdm, DEFAULT_RISK_THRESHOLD)
    features = prepare_features(cdm, labels, 48, DEFAULT_RISK_THRESHOLD, checksum)

    val_idx = features.index.intersection(val_ids)
    x_val = features.loc[val_idx, base_48["features"]]
    y_val_cont = labels.loc[val_idx, "final_risk_log10"].to_numpy(dtype=float)
    y_val_bin = y_val_cont >= DEFAULT_RISK_THRESHOLD

    p_high_arr, _ = calibrated_scores(base_48, x_val)
    estimates = risk_estimates(base_48, x_val)
    sel_reg = estimates[base_48["risk_model"]]
    radius = float(base_48["conformal_radius"])
    lower = sel_reg - radius
    upper = np.minimum(sel_reg + radius, 0.0)
    threshold = float(base_48["decision_threshold"])

    rows: list[dict[str, float]] = []
    errors: list[bool] = []
    missed: list[bool] = []
    base_trust: list[float] = []
    base_errors: list[bool] = []
    base_missed: list[bool] = []

    for idx_pos in range(len(x_val)):
        row = x_val.iloc[idx_pos]
        sigmas = [row.get(k, np.nan) for k in ("t_sigma_r_latest", "t_sigma_t_latest", "t_sigma_n_latest", "c_sigma_r_latest", "c_sigma_t_latest", "c_sigma_n_latest")]
        sig, _ = compute_uncertainty_signals(
            p_high=float(p_high_arr[idx_pos]),
            decision_threshold=threshold,
            risk_threshold_log10=DEFAULT_RISK_THRESHOLD,
            lower_log10=float(lower[idx_pos]),
            upper_log10=float(upper[idx_pos]),
            direct_log10=float(estimates["direct"][idx_pos]),
            residual_log10=float(estimates["residual"][idx_pos]),
            selected_reg_log10=float(sel_reg[idx_pos]),
            stability_score=None,
            cdm_count=int(row["cdm_count"]),
            sigma_values=sigmas,
        )
        rows.append(sig)
        pred_bin = bool(p_high_arr[idx_pos] >= threshold)
        true_bin = bool(y_val_bin[idx_pos])
        errors.append(pred_bin != true_bin)
        missed.append(true_bin and not pred_bin)

        latest_r = float(row["risk_latest"])
        base_bin = latest_r >= DEFAULT_RISK_THRESHOLD
        base_trust.append(abs(latest_r - DEFAULT_RISK_THRESHOLD))
        base_errors.append(base_bin != true_bin)
        base_missed.append(true_bin and not base_bin)

    sig_frame = pd.DataFrame(rows, columns=SIGNAL_COLUMNS)
    fitted = fit_error_predictor_on_validation(
        signal_frame=sig_frame,
        errors=np.asarray(errors, dtype=bool),
        validation_ids=val_ids_str,
        test_ids=test_ids_str,
    )
    payload = {
        **fitted,
        "model_version": str(base_48["version"]),
        "oof_missed": np.asarray(missed, dtype=bool),
        "baseline_trust_val": np.asarray(base_trust, dtype=float),
        "baseline_errors_val": np.asarray(base_errors, dtype=bool),
        "baseline_missed_val": np.asarray(base_missed, dtype=bool),
    }
    save_joblib(payload, output_path)
    return payload


def evaluate_selective_on_test(
    *,
    bundle: dict[str, Any],
    predictor_artifact: dict[str, Any],
    policy: dict[str, Any],
    policy_artifact: dict[str, Any] | None,
    cost_ratio: float = 20.0,
) -> dict[str, Any]:
    """Compute risk-coverage curve & AURC on held-out test catalog vs persistence baseline."""
    base_48 = bundle["models"][48]
    catalog = bundle["catalog"]
    outcomes = bundle["outcomes"]
    event_ids = sorted(catalog.keys())

    feat_rows: list[dict[str, float]] = []
    y_final: list[float] = []
    for eid in event_ids:
        feat_rows.append(extract_features(catalog[eid], 48, DEFAULT_RISK_THRESHOLD).values)
        y_final.append(float(outcomes[eid]["final_risk_log10"]))

    frame = pd.DataFrame(feat_rows, columns=base_48["features"], dtype=float)
    y_true = np.asarray(y_final, dtype=float) >= policy["red_log10"]
    residual_bins = (policy_artifact or {}).get("residual_bins") or {"global": np.array([-0.5, 0.0, 0.5])}
    p_high_arr, _ = _score_classifier_or_residual(
        policy_artifact if not policy["allow_custom_threshold"] else None,
        base_48,
        frame,
        policy["red_log10"],
        residual_bins,
    )
    estimates = risk_estimates(base_48, frame)
    sel_reg = estimates[base_48["risk_model"]]
    radius = float(base_48["conformal_radius"])
    lower = sel_reg - radius
    upper = np.minimum(sel_reg + radius, 0.0)
    threshold = float(1.0 / (1.0 + cost_ratio))

    trust_ours: list[float] = []
    errors_ours: list[bool] = []
    missed_ours: list[bool] = []
    trust_base: list[float] = []
    errors_base: list[bool] = []
    missed_base: list[bool] = []

    for i in range(len(frame)):
        row = frame.iloc[i]
        sigmas = [row.get(k, np.nan) for k in ("t_sigma_r_latest", "t_sigma_t_latest", "t_sigma_n_latest", "c_sigma_r_latest", "c_sigma_t_latest", "c_sigma_n_latest")]
        sig, _ = compute_uncertainty_signals(
            p_high=float(p_high_arr[i]),
            decision_threshold=threshold,
            risk_threshold_log10=policy["red_log10"],
            lower_log10=float(lower[i]),
            upper_log10=float(upper[i]),
            direct_log10=float(estimates["direct"][i]),
            residual_log10=float(estimates["residual"][i]),
            selected_reg_log10=float(sel_reg[i]),
            stability_score=None,
            cdm_count=int(row["cdm_count"]),
            sigma_values=sigmas,
        )
        trust_ours.append(predict_trust_from_signals(predictor_artifact, sig))
        pred_bin = bool(p_high_arr[i] >= threshold)
        true_bin = bool(y_true[i])
        errors_ours.append(pred_bin != true_bin)
        missed_ours.append(true_bin and not pred_bin)

        latest_r = float(row["risk_latest"])
        base_bin = latest_r >= policy["red_log10"]
        trust_base.append(abs(latest_r - policy["red_log10"]))
        errors_base.append(base_bin != true_bin)
        missed_base.append(true_bin and not base_bin)

    t_o = np.asarray(trust_ours, dtype=float)
    t_b = np.asarray(trust_base, dtype=float)
    e_o = np.asarray(errors_ours, dtype=bool)
    m_o = np.asarray(missed_ours, dtype=bool)
    e_b = np.asarray(errors_base, dtype=bool)
    m_b = np.asarray(missed_base, dtype=bool)

    boot = _bootstrap_selective_aurc(t_o, t_b, e_o, m_o, e_b, m_b)
    n_pos = int(y_true.sum())
    return {
        "policy_id": policy["id"],
        "model_version": str(base_48["version"]),
        "n_events": len(y_true),
        "n_positive": n_pos,
        "low_statistical_power": n_pos < LOW_POSITIVES_THRESHOLD,
        "status": "insufficient_positives" if n_pos == 0 else "ok",
        **boot,
        "trust_ours": t_o,
        "errors_ours": e_o,
        "missed_ours": m_o,
        "advisory_notice": "Recommendation only. An operator approves every action.",
    }
