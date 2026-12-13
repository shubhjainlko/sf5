"""Full held-out ESA-eligible evaluation suite persisted to SQLite evaluation_runs."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from xgboost import XGBClassifier

from app.audit import DecisionAudit
from ml.data import RAW, ROOT, SEED, digest, load_training, make_labels, prepare_features
from ml.evaluation import (
    DEFAULT_BOOTSTRAP_RESAMPLES,
    DEFAULT_BOOTSTRAP_SEED,
    LOW_POSITIVES_THRESHOLD,
    MISS_COST,
    UNNECESSARY_COST,
    kelvins_loss,
    vectorized_bootstrap_summary,
)
from ml.features import DEFAULT_RISK_THRESHOLD, TIME, extract_features
from ml.inference import CALIBRATION_EPSILON, calibrated_scores, forecast_frame, lgbm_exceedance_probability, logit, quality_warnings
from ml.policies import POLICY_MODELS_DIR, resolve_policy, _score_classifier_or_residual
from ml.selective import (
    SELECTIVE_ARTIFACT_PATH,
    compute_aurc,
    compute_uncertainty_signals,
    fit_operating_point_on_validation,
    predict_trust_from_signals,
    risk_coverage_curve,
)
from ml.stability import DEFAULT_REVIEW_CUTOFF, MIN_VALID_SCENARIOS, QUALITY_CODES
from ml.stability_eval import make_bank

DEFAULT_DB_PATH = ROOT / "registry" / "decisions.sqlite"
DEFAULT_BUNDLE_PATH = ROOT / "registry" / "models" / "orbitguard.joblib"
SPLIT_MANIFEST_PATH = ROOT / "registry" / "metrics" / "split_manifest.json"
FEATURE_KEY = "esa_eligible_benchmark"


def _comparator_probs(comp_entry: dict[str, Any], frame: pd.DataFrame) -> np.ndarray:
    raw = comp_entry["classifier"].predict_proba(frame)[:, 1]
    cal = comp_entry.get("calibrator")
    if cal is None:
        scores = raw
    elif hasattr(cal, "predict_proba"):
        scores = cal.predict_proba(logit(raw).reshape(-1, 1))[:, 1]
    else:
        scores = cal.predict(logit(raw))
    return np.clip(scores, CALIBRATION_EPSILON, 1.0 - CALIBRATION_EPSILON)


def compute_lomo_summary(
    *,
    cdm: pd.DataFrame,
    labels: pd.DataFrame,
    features_48: pd.DataFrame,
    schema: list[str],
    risk_threshold: float = DEFAULT_RISK_THRESHOLD,
    cost_ratio: float = MISS_COST / UNNECESSARY_COST,
) -> dict[str, Any]:
    """Leave-One-Mission-Out evaluation across ESA-eligible events grouped by mission_id."""
    if "mission_id" not in cdm.columns:
        return {
            "available": False,
            "reason": "mission_id column not present in dataset",
            "n_missions": 0,
            "n_events": 0,
            "n_pos": 0,
            "missions": [],
        }

    # Filter strictly to ESA-eligible events: max(time_to_tca) >= 2.0 and min(time_to_tca) < 1.0
    t_bounds = cdm.groupby("event_id")[TIME].agg(["min", "max"])
    esa_ids = t_bounds.index[(t_bounds["max"] >= 2.0) & (t_bounds["min"] < 1.0)]
    usable_ids = features_48.index.intersection(esa_ids).intersection(labels.index)

    mission_map = (
        cdm.loc[cdm["event_id"].isin(usable_ids), ["event_id", "mission_id"]]
        .drop_duplicates("event_id")
        .set_index("event_id")["mission_id"]
    )
    valid_ids = usable_ids.intersection(mission_map.dropna().index)
    if len(valid_ids) < 20:
        return {
            "available": False,
            "reason": "insufficient mission-labeled ESA-eligible events",
            "n_missions": 0,
            "n_events": 0,
            "n_pos": 0,
            "missions": [],
        }

    x_all = features_48.loc[valid_ids, schema]
    y_all = labels.loc[valid_ids, "dangerous"].to_numpy(dtype=bool)
    missions_arr = mission_map.loc[valid_ids].to_numpy()
    unique_missions = sorted(np.unique(missions_arr).tolist())
    bayes_thr = float(1.0 / (1.0 + cost_ratio))

    all_true: list[bool] = []
    all_prob: list[float] = []
    all_sel: list[bool] = []
    mission_rows: list[dict[str, Any]] = []

    for mission_val in unique_missions:
        test_mask = missions_arr == mission_val
        train_mask = ~test_mask
        y_m_test = y_all[test_mask]
        x_m_test = x_all.iloc[test_mask]
        x_m_pool = x_all.iloc[train_mask]
        y_m_pool = y_all[train_mask]

        n_m = int(test_mask.sum())
        n_pos_m = int(y_m_test.sum())
        if y_m_pool.sum() < 10 or (~y_m_pool).sum() < 10:
            continue

        tr_idx, val_idx = train_test_split(
            np.arange(len(y_m_pool)),
            test_size=0.20,
            random_state=SEED,
            stratify=y_m_pool,
        )
        y_tr = y_m_pool[tr_idx]
        y_va = y_m_pool[val_idx]
        pos_w = min(20.0, float(np.sqrt((~y_tr).sum() / max(1, int(y_tr.sum())))))
        pipe = Pipeline([
            ("impute", SimpleImputer(strategy="median", keep_empty_features=True)),
            ("model", XGBClassifier(
                n_estimators=100,
                max_depth=4,
                learning_rate=0.06,
                min_child_weight=4,
                subsample=0.85,
                colsample_bytree=0.8,
                reg_lambda=4,
                scale_pos_weight=pos_w,
                n_jobs=4,
                tree_method="hist",
                random_state=SEED,
            )),
        ])
        pipe.fit(x_m_pool.iloc[tr_idx], y_tr)
        val_raw = pipe.predict_proba(x_m_pool.iloc[val_idx])[:, 1]
        if y_va.sum() >= 5 and (~y_va).sum() >= 5:
            cal = LogisticRegression(C=1.0, random_state=SEED).fit(logit(val_raw).reshape(-1, 1), y_va)
            p_m = np.clip(cal.predict_proba(logit(pipe.predict_proba(x_m_test)[:, 1]).reshape(-1, 1))[:, 1], 1e-9, 1.0 - 1e-9)
        else:
            p_m = np.clip(pipe.predict_proba(x_m_test)[:, 1], 1e-9, 1.0 - 1e-9)

        sel_m = p_m >= bayes_thr
        tp = int(np.count_nonzero(y_m_test & sel_m))
        fn = int(np.count_nonzero(y_m_test & ~sel_m))
        fp = int(np.count_nonzero(~y_m_test & sel_m))
        rec = float(tp / n_pos_m) if n_pos_m > 0 else None
        f2 = float(5 * tp / (5 * tp + 4 * fn + fp)) if (n_pos_m > 0 and (5 * tp + 4 * fn + fp) > 0) else None
        pr_auc = float(average_precision_score(y_m_test, p_m)) if (0 < n_pos_m < n_m) else None

        mission_rows.append({
            "mission_id": str(int(mission_val)) if isinstance(mission_val, (int, np.integer)) else str(mission_val),
            "n_events": n_m,
            "n_pos": n_pos_m,
            "low_positive_warning": n_pos_m < LOW_POSITIVES_THRESHOLD,
            "recall": rec,
            "pr_auc": pr_auc,
            "f2": f2,
            "missed_threats": fn,
            "unnecessary_burns": fp,
        })
        all_true.extend(y_m_test.tolist())
        all_prob.extend(p_m.tolist())
        all_sel.extend(sel_m.tolist())

    mission_rows.sort(key=lambda item: (-item["n_pos"], -item["n_events"], item["mission_id"]))
    y_pool = np.asarray(all_true, dtype=bool)
    p_pool = np.asarray(all_prob, dtype=float)
    s_pool = np.asarray(all_sel, dtype=bool)
    tot_pos = int(y_pool.sum())
    tp_all = int(np.count_nonzero(y_pool & s_pool))
    fn_all = int(np.count_nonzero(y_pool & ~s_pool))
    fp_all = int(np.count_nonzero(~y_pool & s_pool))
    return {
        "available": True,
        "reason": None,
        "n_missions": len(mission_rows),
        "n_events": len(y_pool),
        "n_pos": tot_pos,
        "overall_recall": float(tp_all / tot_pos) if tot_pos > 0 else None,
        "overall_pr_auc": float(average_precision_score(y_pool, p_pool)) if (0 < tot_pos < len(y_pool)) else None,
        "overall_missed_threats": fn_all,
        "overall_unnecessary_burns": fp_all,
        "missions": mission_rows,
    }


def compute_stability_lab_audit(
    *,
    model_48: dict[str, Any],
    eligible_ids: list[str],
    catalog: dict[str, pd.DataFrame],
    y_true: np.ndarray,
    model_selected: np.ndarray,
    n_resamples: int = DEFAULT_BOOTSTRAP_RESAMPLES,
    seed: int = DEFAULT_BOOTSTRAP_SEED,
) -> dict[str, Any]:
    """Evaluate empirical error rate on Stability-flagged vs unflagged ESA-eligible events."""
    bank = make_bank([catalog[eid] for eid in eligible_ids], 48, DEFAULT_RISK_THRESHOLD)
    result = forecast_frame(model_48, bank.features)
    orig = bank.positions[:, 0]
    pos = bank.positions[:, 1:]
    valid_m = pos >= 0
    thr = float(model_48["decision_threshold"])
    orig_prob = result.score[orig]
    orig_sel = orig_prob >= thr
    pert_scores = np.where(valid_m, result.score[pos], np.nan)
    lgbm_pred = result.estimates[model_48["risk_model"]][orig]
    lower = result.lower[orig]
    upper = result.upper[orig]
    lgbm_p = lgbm_exceedance_probability(model_48, lgbm_pred, float(model_48["risk_threshold"]))
    lgbm_sel = lgbm_p >= thr
    lgbm_disagrees = (lgbm_sel != orig_sel) | (orig_sel & (upper < float(model_48["risk_threshold"])))

    counts = np.isfinite(pert_scores).sum(axis=1) + 1
    agree_cnt = (((pert_scores >= thr) == orig_sel[:, None]) & np.isfinite(pert_scores)).sum(axis=1) + (~lgbm_disagrees).astype(int)
    stab_scores = np.divide(agree_cnt, counts, out=np.full(len(counts), np.nan), where=counts >= MIN_VALID_SCENARIOS)

    feat_dicts = bank.features.iloc[orig].to_dict(orient="records")
    sig_quality = np.array(
        [
            bool(
                QUALITY_CODES.intersection(
                    quality_warnings(
                        model_48,
                        feats,
                        float(result.score[idx_row]),
                        float(result.lower[idx_row]),
                        float(result.upper[idx_row]),
                        float(result.estimates["direct"][idx_row]),
                        float(result.estimates["residual"][idx_row]),
                    )
                )
            )
            for idx_row, feats in zip(orig, feat_dicts)
        ],
        dtype=bool,
    )
    flagged = (~np.isfinite(stab_scores)) | (stab_scores < DEFAULT_REVIEW_CUTOFF) | sig_quality | ((upper - lower) > 4.0) | lgbm_disagrees
    errors = np.asarray(model_selected, dtype=bool) != np.asarray(y_true, dtype=bool)
    missed = np.asarray(y_true, dtype=bool) & ~np.asarray(model_selected, dtype=bool)
    n_events = len(errors)
    n_flagged = int(flagged.sum())
    n_unflagged = int((~flagged).sum())

    err_flagged = float(errors[flagged].mean()) if flagged.any() else None
    err_unflagged = float(errors[~flagged].mean()) if (~flagged).any() else None
    diff = (err_flagged - err_unflagged) if (err_flagged is not None and err_unflagged is not None) else None

    rng = np.random.default_rng(seed)
    idx = rng.integers(0, n_events, size=(n_resamples, n_events))
    f_b = flagged[idx]
    e_b = errors[idx].astype(float)
    f_cnt = f_b.sum(axis=1)
    u_cnt = (~f_b).sum(axis=1)
    valid = (f_cnt > 0) & (u_cnt > 0)
    rf_b = np.where(valid, (e_b * f_b).sum(axis=1) / np.maximum(f_cnt, 1), np.nan)
    ru_b = np.where(valid, (e_b * (~f_b)).sum(axis=1) / np.maximum(u_cnt, 1), np.nan)
    diff_b = rf_b - ru_b
    fin_diff = diff_b[np.isfinite(diff_b)]
    diff_ci = [float(x) for x in np.quantile(fin_diff, [0.025, 0.975])] if len(fin_diff) else None

    return {
        "n_events": n_events,
        "flagged_events": n_flagged,
        "unflagged_events": n_unflagged,
        "flagged_pct": float(100.0 * n_flagged / n_events) if n_events else None,
        "error_rate_flagged": err_flagged,
        "error_rate_unflagged": err_unflagged,
        "error_rate_difference": diff,
        "error_rate_difference_95_ci": diff_ci,
        "missed_threats_flagged": int(missed[flagged].sum()) if flagged.any() else 0,
        "missed_threats_unflagged": int(missed[~flagged].sum()) if (~flagged).any() else 0,
        "flagged_mask": flagged,
    }


def _policy_row(
    *,
    name: str,
    threshold_log10: float,
    y_final: np.ndarray,
    scores: np.ndarray,
    selected: np.ndarray,
) -> dict[str, Any]:
    y_b = y_final >= threshold_log10
    n_pos = int(y_b.sum())
    tp = int(np.count_nonzero(y_b & selected))
    fn = int(np.count_nonzero(y_b & ~selected))
    fp = int(np.count_nonzero(~y_b & selected))
    return {
        "policy_name": name,
        "threshold_log10": float(threshold_log10),
        "n_events": len(y_b),
        "n_pos": n_pos,
        "low_positive_warning": n_pos < LOW_POSITIVES_THRESHOLD,
        "missed_threats": fn,
        "unnecessary_burns": fp,
        "recall": float(tp / n_pos) if n_pos > 0 else None,
        "precision": float(tp / (tp + fp)) if (tp + fp) > 0 else None,
    }


def run_and_persist_evaluation(
    *,
    bundle_path: Path = DEFAULT_BUNDLE_PATH,
    data_path: Path = RAW / "train_data.zip",
    db_path: Path = DEFAULT_DB_PATH,
    cost_ratio: float = MISS_COST / UNNECESSARY_COST,
    n_resamples: int = DEFAULT_BOOTSTRAP_RESAMPLES,
    seed: int = DEFAULT_BOOTSTRAP_SEED,
) -> dict[str, Any]:
    """Compute complete ESA-eligible evaluation metrics and persist into evaluation_runs."""
    bundle = joblib.load(bundle_path)
    model_48 = bundle["models"][48]
    model_version = str(model_48["version"])
    audit_meta = bundle.get("audit", {})
    data_hash = str(audit_meta.get("sha256") or (digest(data_path) if data_path.is_file() else ""))
    dataset_label = str(audit_meta.get("dataset_label") or "ESA Kelvins Zenodo 4463683")
    is_synthetic = bool(audit_meta.get("is_synthetic", False))

    catalog: dict[str, pd.DataFrame] = bundle["catalog"]
    outcomes: dict[str, dict[str, Any]] = bundle["outcomes"]

    all_test_ids = sorted(catalog.keys())
    # Enforce official ESA Kelvins eligibility filter: max(time_to_tca) >= 2.0 AND min(time_to_tca) < 1.0 (< 24h)
    eligible_ids = [
        eid
        for eid in all_test_ids
        if float(outcomes[eid]["final_time_to_tca_hours"]) < 24.0
        and float(catalog[eid][TIME].max()) >= 2.0
    ]

    feat_rows: list[dict[str, float]] = []
    y_final_list: list[float] = []
    for eid in eligible_ids:
        feat_rows.append(extract_features(catalog[eid], 48, DEFAULT_RISK_THRESHOLD).values)
        y_final_list.append(float(outcomes[eid]["final_risk_log10"]))

    frame = pd.DataFrame(feat_rows, columns=model_48["features"], dtype=float)
    y_final = np.asarray(y_final_list, dtype=float)
    y_true = y_final >= DEFAULT_RISK_THRESHOLD
    bayes_thr = float(1.0 / (1.0 + cost_ratio))

    forecast = forecast_frame(model_48, frame)
    risk_model_name = str(model_48["risk_model"])
    lgbm_pred = forecast.estimates[risk_model_name]
    og_scores = forecast.score
    og_selected = og_scores >= bayes_thr

    y_clipped = np.clip(y_final, float(model_48.get("target_floor_clip", -12.0)), 0.0)
    emp_cov_active = float(np.mean((y_clipped >= forecast.lower) & (y_clipped <= forecast.upper)))
    emp_cov_unclipped = float(np.mean((y_final >= forecast.lower) & (y_final <= forecast.upper)))

    # 1. OrbitGuard AI
    og_summary = vectorized_bootstrap_summary(
        y_true=y_true,
        scores=og_scores,
        selected=og_selected,
        y_cont=y_final,
        y_pred_cont=lgbm_pred,
        risk_threshold=DEFAULT_RISK_THRESHOLD,
        n_resamples=n_resamples,
        seed=seed,
    )
    og_summary.update({
        "model_label": "OrbitGuard AI (XGBoost + Clipped LightGBM)",
        "empirical_90_coverage_active": emp_cov_active,
        "empirical_90_coverage_unclipped": emp_cov_unclipped,
        "residual_q05": model_48.get("residual_q05"),
        "residual_q95": model_48.get("residual_q95"),
    })

    # 2. Persistence (LRP)
    latest_risk = frame["risk_latest"].to_numpy(dtype=float)
    lrp_scores = np.clip(np.power(10.0, np.minimum(latest_risk, 0.0)), CALIBRATION_EPSILON, 1.0 - CALIBRATION_EPSILON)
    lrp_selected = latest_risk >= DEFAULT_RISK_THRESHOLD
    lrp_summary = vectorized_bootstrap_summary(
        y_true=y_true,
        scores=lrp_scores,
        selected=lrp_selected,
        y_cont=y_final,
        y_pred_cont=latest_risk,
        risk_threshold=DEFAULT_RISK_THRESHOLD,
        n_resamples=n_resamples,
        seed=seed,
    )
    lrp_summary["model_label"] = "Persistence (LRP)"

    # 3 & 4. Logistic Regression & Random Forest comparators
    comparators = model_48.get("comparators", {})
    comp_summaries: dict[str, dict[str, Any]] = {}
    for comp_key, comp_label in (
        ("logistic_regression", "Logistic Regression"),
        ("random_forest", "Random Forest"),
    ):
        if comp_key in comparators:
            c_scores = _comparator_probs(comparators[comp_key], frame)
            c_selected = c_scores >= bayes_thr
            c_sum = vectorized_bootstrap_summary(
                y_true=y_true,
                scores=c_scores,
                selected=c_selected,
                y_cont=None,
                y_pred_cont=None,
                risk_threshold=DEFAULT_RISK_THRESHOLD,
                n_resamples=n_resamples,
                seed=seed,
            )
            c_sum["model_label"] = comp_label
            comp_summaries[comp_key] = c_sum

    models_comparison = {
        "orbitguard_ai": og_summary,
        "persistence_lrp": lrp_summary,
        **comp_summaries,
    }

    # 5. Stability Lab Empirical Audit
    stab_audit = compute_stability_lab_audit(
        model_48=model_48,
        eligible_ids=eligible_ids,
        catalog=catalog,
        y_true=y_true,
        model_selected=og_selected,
        n_resamples=n_resamples,
        seed=seed,
    )
    flagged_mask = stab_audit.pop("flagged_mask")

    # 6. LOMO Summary
    if data_path.is_file():
        cdm = load_training(data_path)
        labels_all = make_labels(cdm, DEFAULT_RISK_THRESHOLD)
        feats_48_all = prepare_features(cdm, labels_all, 48, DEFAULT_RISK_THRESHOLD, data_hash)
        lomo_summary = compute_lomo_summary(
            cdm=cdm,
            labels=labels_all,
            features_48=feats_48_all,
            schema=list(model_48["features"]),
            cost_ratio=cost_ratio,
        )
    else:
        lomo_summary = {
            "available": False,
            "reason": "Raw dataset archive unavailable for mission-grouped LOMO",
            "n_missions": 0,
            "n_events": 0,
            "n_pos": 0,
            "missions": [],
        }

    # 7. Multi-Tier Operational Policies on identical ESA-eligible test events
    kelvins_art_path = POLICY_MODELS_DIR / "clf_kelvins_esa.joblib"
    nasa_art_path = POLICY_MODELS_DIR / "clf_nasa_cara.joblib"
    kelvins_art = joblib.load(kelvins_art_path) if kelvins_art_path.is_file() else None
    nasa_art = joblib.load(nasa_art_path) if nasa_art_path.is_file() else None
    if kelvins_art is not None and kelvins_art.get("model_version") != model_version:
        kelvins_art = None
    if nasa_art is not None and nasa_art.get("model_version") != model_version:
        nasa_art = None

    kelvins_scores = (
        _score_classifier_or_residual(kelvins_art, model_48, frame, -6.0, kelvins_art.get("residual_bins", {}))[0]
        if kelvins_art is not None
        else og_scores
    )
    watch_5_scores = lgbm_exceedance_probability(model_48, lgbm_pred, -5.0)
    if nasa_art is not None:
        nasa_scores, _ = _score_classifier_or_residual(nasa_art, model_48, frame, -4.0, nasa_art.get("residual_bins", {}))
    else:
        nasa_scores = lgbm_exceedance_probability(model_48, lgbm_pred, -4.0)

    multi_tier_policies = [
        _policy_row(
            name="Persistence (-6)",
            threshold_log10=-6.0,
            y_final=y_final,
            scores=lrp_scores,
            selected=lrp_selected,
        ),
        _policy_row(
            name="Kelvins Screening (-6)",
            threshold_log10=-6.0,
            y_final=y_final,
            scores=kelvins_scores,
            selected=kelvins_scores >= bayes_thr,
        ),
        _policy_row(
            name="Elevated Watch (-5)",
            threshold_log10=-5.0,
            y_final=y_final,
            scores=watch_5_scores,
            selected=watch_5_scores >= bayes_thr,
        ),
        _policy_row(
            name="NASA CARA / ESA SDO Operational Red CAM (-4)",
            threshold_log10=-4.0,
            y_final=y_final,
            scores=nasa_scores,
            selected=nasa_scores >= bayes_thr,
        ),
        _policy_row(
            name=f"OrbitGuard Bayes Policy (1/(1+R), R={cost_ratio:g})",
            threshold_log10=-6.0,
            y_final=y_final,
            scores=og_scores,
            selected=og_selected,
        ),
    ]

    # 8. Selective Risk-Coverage & Analyst Workload Triage on identical ESA-eligible test events
    sel_predictor = joblib.load(SELECTIVE_ARTIFACT_PATH) if SELECTIVE_ARTIFACT_PATH.is_file() else None
    if sel_predictor is not None and sel_predictor.get("model_version") != model_version:
        sel_predictor = None

    trust_ours = np.empty(len(eligible_ids), dtype=float)
    for i in range(len(eligible_ids)):
        row = frame.iloc[i]
        sigmas = [row.get(k, np.nan) for k in ("t_sigma_r_latest", "t_sigma_t_latest", "t_sigma_n_latest", "c_sigma_r_latest", "c_sigma_t_latest", "c_sigma_n_latest")]
        sig, _ = compute_uncertainty_signals(
            p_high=float(og_scores[i]),
            decision_threshold=bayes_thr,
            risk_threshold_log10=-6.0,
            lower_log10=float(forecast.lower[i]),
            upper_log10=float(forecast.upper[i]),
            direct_log10=float(forecast.estimates["direct"][i]),
            residual_log10=float(forecast.estimates["residual"][i]),
            selected_reg_log10=float(lgbm_pred[i]),
            stability_score=None,
            cdm_count=int(row["cdm_count"]),
            sigma_values=sigmas,
        )
        trust_ours[i] = predict_trust_from_signals(sel_predictor, sig)

    errors_ours = og_selected != y_true
    missed_ours = y_true & ~og_selected
    raw_curve = risk_coverage_curve(
        trust_scores=trust_ours,
        errors=errors_ours,
        missed_threats=missed_ours,
        event_ids=eligible_ids,
    )
    sel_curve = [
        {
            "coverage": float(pt["coverage"]),
            "auto_decided": int(pt["auto_decided"]),
            "escalated": int(pt["escalated"]),
            "selective_risk": float(pt["error_rate"]) if pt["auto_decided"] > 0 else None,
            "missed_threat_rate": float(pt["missed_threat_rate"]) if pt["auto_decided"] > 0 else None,
        }
        for pt in raw_curve
    ]
    aurc_ours = compute_aurc(raw_curve)
    trust_base = np.abs(latest_risk - DEFAULT_RISK_THRESHOLD)
    base_curve = risk_coverage_curve(
        trust_scores=trust_base,
        errors=lrp_selected != y_true,
        missed_threats=y_true & ~lrp_selected,
        event_ids=eligible_ids,
    )
    aurc_base = compute_aurc(base_curve)

    if sel_predictor is not None:
        val_op = fit_operating_point_on_validation(
            val_trust=sel_predictor["oof_trust"],
            val_errors=sel_predictor["oof_errors"],
            val_missed=sel_predictor["oof_missed"],
            max_escalation_rate=0.20,
        )
        trust_cutoff = float(val_op["trust_cutoff"])
    else:
        trust_cutoff = 0.50

    auto_decided_mask = trust_ours >= trust_cutoff
    retained_a = int(auto_decided_mask.sum())
    n_elig = len(eligible_ids)
    n_pos = int(y_true.sum())
    cov_op = float(retained_a / n_elig) if n_elig > 0 else None
    sel_risk_op = float(errors_ours[auto_decided_mask].mean()) if retained_a > 0 else None

    escalated_or_flagged = (~auto_decided_mask) | flagged_mask
    auto_cleared = (~escalated_or_flagged) & (~og_selected)
    human_review_needed = escalated_or_flagged | og_selected
    threats_caught_or_esc = y_true & (og_selected | escalated_or_flagged)

    analyst_workload = {
        "n_events": n_elig,
        "n_pos": n_pos,
        "auto_cleared_count": int(auto_cleared.sum()),
        "human_review_count": int(human_review_needed.sum()),
        "auto_cleared_pct": float(100.0 * auto_cleared.mean()) if n_elig > 0 else None,
        "human_review_pct": float(100.0 * human_review_needed.mean()) if n_elig > 0 else None,
        "threats_caught_or_escalated_pct": float(100.0 * threats_caught_or_esc.sum() / n_pos) if n_pos > 0 else None,
    }

    selective_risk_coverage = {
        "n_events": n_elig,
        "retained_count": retained_a,
        "coverage": cov_op,
        "selective_risk": sel_risk_op,
        "aurc": aurc_ours,
        "baseline_aurc": aurc_base,
        "trust_cutoff": trust_cutoff,
        "curve": sel_curve,
    }

    payload = {
        "evaluated_at_utc": datetime.now(timezone.utc).isoformat(),
        "split_name": "test",
        "model_version": model_version,
        "dataset_sha256": data_hash,
        "dataset_label": dataset_label,
        "is_synthetic": is_synthetic,
        "n_events_total": len(all_test_ids),
        "n_events_eligible": n_elig,
        "n_events": n_elig,
        "n_pos": n_pos,
        "low_positive_warning": n_pos < LOW_POSITIVES_THRESHOLD,
        "cost_ratio": float(cost_ratio),
        "decision_threshold": bayes_thr,
        "eligibility_filter": "max(time_to_tca) >= 2.0 AND min(time_to_tca) < 1.0",
        "calibration_method": model_48.get("calibration_method"),
        "calibration_diagnostics": model_48.get("calibration_diagnostics"),
        "models": models_comparison,
        "lomo_summary": lomo_summary,
        "stability_lab_audit": stab_audit,
        "multi_tier_policies": multi_tier_policies,
        "selective_risk_coverage": selective_risk_coverage,
        "analyst_workload": analyst_workload,
        "advisory_notice": "Recommendation only. An operator approves every action.",
        "dataset_caveats": [
            "Final recorded CDM risk is a proxy label, not an observed collision.",
            "ESA Kelvins sets over-represent high-risk events; relative baseline comparison on identical events is the primary claim.",
        ],
    }

    audit_store = DecisionAudit(db_path)
    recorded = audit_store.record_evaluation_run(
        feature_key=FEATURE_KEY,
        split_name="test",
        model_version=model_version,
        dataset_sha256=data_hash,
        sample_size=n_elig,
        positive_count=n_pos,
        payload=payload,
        bootstrap_resamples=n_resamples,
        bootstrap_seed=seed,
    )
    return recorded


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundle", type=Path, default=DEFAULT_BUNDLE_PATH)
    parser.add_argument("--data", type=Path, default=RAW / "train_data.zip")
    parser.add_argument("--db", type=Path, default=DEFAULT_DB_PATH)
    args = parser.parse_args()
    out = run_and_persist_evaluation(bundle_path=args.bundle, data_path=args.data, db_path=args.db)
    summary = out["payload"]["models"]["orbitguard_ai"]
    print(
        f"Persisted evaluation_runs {out['run_id']}: eligible={out['sample_size']} pos={out['positive_count']} "
        f"PR-AUC={summary['pr_auc']:.4f} F2={summary['f2']:.4f} MSE_HR={summary['mse_hr']:.4f} L={summary['kelvins_loss_L']}",
        flush=True,
    )


if __name__ == "__main__":
    main()
