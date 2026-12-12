"""Tests for signed TreeSHAP drivers and Decision Stability Lab stress tests."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import xgboost as xgb

from ml.config import ARTIFACTS_DIR
from ml.data_loader import truncate_at_cutoff
from ml.features import build_event_features
from ml.predict import ConjunctionPredictor
from ml.stability import (
    evaluate_cached_stability,
    evaluate_event_stability,
    precompute_drop_probabilities,
)


def _make_borderline_and_firm_events() -> tuple[pd.DataFrame, pd.DataFrame]:
    firm_safe = pd.DataFrame(
        [
            {
                "event_id": "EVT-FIRM-SAFE",
                "time_to_tca": 6.0,
                "risk": -22.0,
                "miss_distance": 6200.0,
                "relative_speed": 9000.0,
                "c_sigma_r": 45.0,
                "c_sigma_t": 550.0,
                "c_sigma_n": 75.0,
                "t_sigma_r": 35.0,
                "t_sigma_t": 420.0,
                "t_sigma_n": 60.0,
                "max_risk_estimate": -21.2,
                "mahalanobis_distance": 12.0,
            },
            {
                "event_id": "EVT-FIRM-SAFE",
                "time_to_tca": 2.3,
                "risk": -26.0,
                "miss_distance": 6800.0,
                "relative_speed": 9005.0,
                "c_sigma_r": 22.0,
                "c_sigma_t": 260.0,
                "c_sigma_n": 38.0,
                "t_sigma_r": 18.0,
                "t_sigma_t": 205.0,
                "t_sigma_n": 30.0,
                "max_risk_estimate": -25.1,
                "mahalanobis_distance": 14.0,
            },
        ]
    )
    firm_threat = pd.DataFrame(
        [
            {
                "event_id": "EVT-THREAT",
                "time_to_tca": 5.8,
                "risk": -7.2,
                "miss_distance": 410.0,
                "relative_speed": 11200.0,
                "mahalanobis_distance": 1.8,
            },
            {
                "event_id": "EVT-THREAT",
                "time_to_tca": 2.2,
                "risk": -5.1,
                "miss_distance": 140.0,
                "relative_speed": 11205.0,
                "mahalanobis_distance": 0.9,
            },
        ]
    )
    return firm_safe, firm_threat


def test_treeshap_drivers_satisfy_exact_margin_additivity() -> None:
    predictor = ConjunctionPredictor.from_artifacts()
    _, firm_threat = _make_borderline_and_firm_events()
    pred = predictor.predict_events(firm_threat)[0]

    assert len(pred.key_drivers) == 5
    assert all(isinstance(d.shap_value, float) and d.narrative for d in pred.key_drivers)

    # Verify exact TreeSHAP additivity: sum(contribs + bias) == margin -> sigmoid == prob
    truncated, _ = truncate_at_cutoff(firm_threat)
    feats = build_event_features(truncated)
    x_mat = np.ascontiguousarray(feats[predictor.feature_columns].to_numpy(dtype=np.float64))
    dmat = xgb.DMatrix(x_mat, feature_names=predictor.feature_columns)
    best_iter = getattr(predictor._classifier, "best_iteration", None)
    iter_range = (0, int(best_iter) + 1) if best_iter is not None else (0, 0)
    contribs = predictor._classifier.get_booster().predict(
        dmat, pred_contribs=True, iteration_range=iter_range
    )[0]
    margin = float(
        predictor._classifier.get_booster().predict(
            dmat, output_margin=True, iteration_range=iter_range
        )[0]
    )

    assert np.isclose(float(contribs.sum()), margin, atol=1e-4)
    base_prob_from_shap = float(1.0 / (1.0 + np.exp(-float(contribs.sum()))))
    base_xgb_prob = float(predictor._classifier.predict_proba(x_mat)[0, 1])
    assert np.isclose(base_prob_from_shap, base_xgb_prob, atol=1e-3)

    top_driver = pred.key_drivers[0]
    feat_idx = predictor.feature_columns.index(top_driver.feature)
    assert np.isclose(top_driver.shap_value, float(contribs[feat_idx]), atol=1e-4)


def test_calibration_improves_brier_and_bayes_thresholds() -> None:
    meta = json.loads((ARTIFACTS_DIR / "model_metadata.json").read_text(encoding="utf-8"))
    metrics = meta["metrics"]

    assert metrics["total_events"] == 13154
    assert metrics["roc_auc"] < 0.98
    assert metrics["brier_score"] < metrics["uncalibrated_brier_score"]
    assert abs(metrics["mean_predicted_prob"] - metrics["test_positive_rate"]) < 0.01
    assert metrics["tuned_threshold"] == round(1.0 / (1.0 + metrics["fn_to_fp_cost_ratio"]), 4)

    predictor = ConjunctionPredictor.from_artifacts()
    assert predictor.resolve_threshold(cost_ratio=10.0) == 0.0909
    assert predictor.resolve_threshold(cost_ratio=50.0) == 0.0196
    assert predictor.resolve_threshold(cost_ratio=100.0) == 0.0099


def test_stability_lab_detects_firm_and_fragile_thresholds() -> None:
    predictor = ConjunctionPredictor.from_artifacts()
    firm_safe, firm_threat = _make_borderline_and_firm_events()

    safe_report = evaluate_event_stability(predictor, firm_safe)
    assert safe_report.status == "FIRM"
    assert safe_report.score >= 0.85
    assert len(safe_report.checks) == 5
    check_names = [c.name for c in safe_report.checks]
    assert "1. Drop Latest Pre-48h CDM" in check_names
    assert "2. Drop Latest Two CDMs (Stale)" in check_names
    assert "3. High-Risk Threshold -5.5" in check_names
    assert "4. High-Risk Threshold -6.5" in check_names
    assert "5. LightGBM Regressor Alone" in check_names

    # Force threshold right onto the event's predicted probability to verify disagreement/fragility
    base_pred = predictor.predict_events(firm_threat)[0]
    fragile_report = evaluate_event_stability(
        predictor, firm_threat, threshold_override=base_pred.manoeuvre_probability
    )
    assert len(fragile_report.checks) == 5
    assert fragile_report.status in {"FRAGILE", "BORDERLINE"}
    assert fragile_report.score < 1.0
    by_name = {c.name: c for c in fragile_report.checks}
    assert by_name["3. High-Risk Threshold -5.5"].delta_probability <= 0.0
    assert by_name["4. High-Risk Threshold -6.5"].delta_probability >= 0.0
    assert isinstance(by_name["5. LightGBM Regressor Alone"].delta_probability, float)

    meta = json.loads((ARTIFACTS_DIR / "model_metadata.json").read_text(encoding="utf-8"))
    emp = meta["evaluation_report"]["empirical_stability"]
    assert emp["flagged_error_rate"] > emp["firm_error_rate"]


def test_batch_drop_stability_matches_single_event_stability() -> None:
    predictor = ConjunctionPredictor.from_artifacts()
    firm_safe, firm_threat = _make_borderline_and_firm_events()
    three_cdm = pd.DataFrame(
        [
            {
                "event_id": "EVT-THREE",
                "time_to_tca": 6.0,
                "risk": -8.2,
                "miss_distance": 510.0,
                "relative_speed": 10200.0,
            },
            {
                "event_id": "EVT-THREE",
                "time_to_tca": 4.1,
                "risk": -6.8,
                "miss_distance": 310.0,
                "relative_speed": 10205.0,
            },
            {
                "event_id": "EVT-THREE",
                "time_to_tca": 2.1,
                "risk": -5.9,
                "miss_distance": 180.0,
                "relative_speed": 10210.0,
            },
        ]
    )
    combined = pd.concat([firm_safe, firm_threat, three_cdm], ignore_index=True)
    drop_cache = precompute_drop_probabilities(predictor, combined)
    preds = predictor.predict_events(combined, compute_drivers=False)

    for pred in preds:
        ev_df = combined[combined["event_id"] == pred.event_id]
        single = evaluate_event_stability(predictor, ev_df)
        cached_status, cached_score, cached_passed = evaluate_cached_stability(
            pred, drop_cache, predictor.default_threshold
        )
        assert cached_status == single.status
        assert cached_score == single.score
        assert cached_passed == sum(1 for c in single.checks if not c.flipped)
