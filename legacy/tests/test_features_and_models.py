"""Tests for event-level splitting, feature engineering robustness, and dual-model inference."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd

from backend.schemas import CDMRecord
from ml.baselines import PersistenceBaseline, bayes_cost_threshold, train_baseline_models
from ml.config import ARTIFACTS_DIR, DATA_DIR
from ml.data_loader import (
    extract_event_targets,
    load_cdm_dataset,
    split_event_ids,
    truncate_at_cutoff,
    validate_cdm_schema,
)
from ml.evaluate import (
    compute_ece_and_bins,
    compute_kelvins_score,
    evaluate_persisted_artifacts,
)
from ml.features import (
    FEATURE_COLUMNS,
    build_event_features,
    compute_default_max_risk_estimate,
)
from ml.predict import ConjunctionPredictor


def test_event_splits_have_zero_event_overlap() -> None:
    raw_df, _ = load_cdm_dataset()
    targets_df = extract_event_targets(raw_df)
    splits = split_event_ids(targets_df, val_fraction=0.15, test_fraction=0.15, seed=42)

    train_set = set(splits.train_ids)
    val_set = set(splits.val_ids)
    test_set = set(splits.test_ids)

    assert train_set.isdisjoint(val_set)
    assert train_set.isdisjoint(test_set)
    assert val_set.isdisjoint(test_set)
    assert len(train_set) + len(val_set) + len(test_set) == len(targets_df)


def test_build_event_features_handles_single_cdm_and_missing_optional_cols() -> None:
    minimal_df = pd.DataFrame(
        [
            {
                "event_id": "EVT-MIN-1",
                "time_to_tca": 3.25,
                "risk": -7.5,
                "miss_distance": 450.0,
                "relative_speed": 9800.0,
            }
        ]
    )
    truncated, dropped = truncate_at_cutoff(minimal_df)
    assert dropped == 0

    features = build_event_features(truncated)
    assert list(features.columns) == ["event_id", *FEATURE_COLUMNS]
    assert len(features) == 1
    assert not features.isna().any().any()
    assert float(features.loc[0, "cdm_count"]) == 1.0
    assert float(features.loc[0, "risk_slope"]) == 0.0


def test_predictor_outputs_valid_dual_model_predictions() -> None:
    raw_df, _ = load_cdm_dataset()
    sample_ids = raw_df["event_id"].unique()[:20]
    subset = raw_df[raw_df["event_id"].isin(sample_ids)].copy()

    predictor = ConjunctionPredictor.from_artifacts()
    preds = predictor.predict_events(subset)

    assert len(preds) > 0
    for pred in preds:
        assert 0.0 <= pred.manoeuvre_probability <= 1.0
        assert math.isfinite(pred.predicted_final_log10_risk)
        assert -30.0 <= pred.predicted_final_log10_risk <= 0.0
        assert pred.decision in {"MANOEUVRE", "SAFE"}
        assert pred.risk_tier in {"HIGH", "ELEVATED", "NOMINAL"}
        assert len(pred.key_drivers) == 5


def test_max_risk_estimate_parity_and_relative_speed_validation() -> None:
    df_with_bad_speed = pd.DataFrame(
        [
            {
                "event_id": "EVT-VAL-1",
                "time_to_tca": 4.2,
                "risk": -7.5,
                "miss_distance": 420.0,
                "relative_speed": 9800.0,
            },
            {
                "event_id": "EVT-VAL-1",
                "time_to_tca": 3.0,
                "risk": -7.0,
                "miss_distance": 380.0,
                "relative_speed": float("nan"),
            },
            {
                "event_id": "EVT-VAL-1",
                "time_to_tca": 2.5,
                "risk": -6.8,
                "miss_distance": 310.0,
                "relative_speed": "invalid",
            },
        ]
    )
    cleaned = validate_cdm_schema(df_with_bad_speed)
    assert len(cleaned) == 1
    assert float(cleaned.iloc[0]["relative_speed"]) == 9800.0

    missing_mre = cleaned.copy()
    nan_mre = cleaned.copy()
    nan_mre["max_risk_estimate"] = np.nan
    explicit_mre = cleaned.copy()
    explicit_mre["max_risk_estimate"] = compute_default_max_risk_estimate(-7.5)

    feats_missing = build_event_features(missing_mre)
    feats_nan = build_event_features(nan_mre)
    feats_explicit = build_event_features(explicit_mre)

    pd.testing.assert_frame_equal(feats_missing, feats_nan)
    pd.testing.assert_frame_equal(feats_missing, feats_explicit)

    record_omitted = CDMRecord(
        time_to_tca=4.2,
        risk=-7.5,
        miss_distance=420.0,
        relative_speed=9800.0,
    )
    record_none = CDMRecord(
        time_to_tca=4.2,
        risk=-7.5,
        miss_distance=420.0,
        relative_speed=9800.0,
        max_risk_estimate=None,
    )
    expected_mre = compute_default_max_risk_estimate(-7.5)
    assert record_omitted.max_risk_estimate == expected_mre
    assert record_none.max_risk_estimate == expected_mre


def test_baselines_evaluate_metadata_and_sample_fixture() -> None:
    import json

    assert bayes_cost_threshold(50.0) == 0.0196

    pers = PersistenceBaseline()
    pers_df = pd.DataFrame({"last_risk": [-5.2, -8.5]})
    assert pers.predict(pers_df).tolist() == [1, 0]
    assert pers.predict_proba(pers_df).shape == (2, 2)

    rng = np.random.default_rng(7)
    x_tr = rng.normal(size=(40, 4))
    y_tr = (x_tr[:, 0] > 0.0).astype(int)
    x_cal = rng.normal(size=(20, 4))
    y_cal = (x_cal[:, 0] > 0.0).astype(int)
    baselines = train_baseline_models(x_tr, y_tr, x_cal, y_cal, seed=7)
    assert baselines.logistic_regression.predict_proba(x_cal).shape == (20, 2)
    assert baselines.random_forest.predict_proba(x_cal).shape == (20, 2)

    ks = compute_kelvins_score(
        np.array([1, 0, 1]),
        np.array([-5.0, -9.0, -5.5]),
        np.array([-5.2, -8.8, -5.4]),
        0.8,
    )
    ece, bins = compute_ece_and_bins(
        np.array([0, 1, 0, 1, 1, 0, 0, 1]),
        np.linspace(0.1, 0.9, 8),
        n_bins=4,
    )
    assert math.isfinite(ks)
    assert math.isfinite(ece) and len(bins) > 0

    meta = json.loads((ARTIFACTS_DIR / "model_metadata.json").read_text(encoding="utf-8"))
    sha = meta.get("dataset_sha256", "")
    assert isinstance(sha, str) and len(sha) == 64
    assert meta.get("metrics", {}).get("dataset_sha256") == sha

    eval_summary = evaluate_persisted_artifacts(artifacts_dir=ARTIFACTS_DIR, recompute=False)
    assert eval_summary["dataset_sha256"] == sha
    assert len(eval_summary["evaluation_report"]["models"]) == 5

    sample_path = DATA_DIR / "sample_cdms.csv"
    assert sample_path.exists()
    sample_df = validate_cdm_schema(pd.read_csv(sample_path))
    assert 35 <= sample_df["event_id"].nunique() <= 60
    assert (sample_df["time_to_tca"] >= 2.0).any()
    assert (sample_df["time_to_tca"] < 2.0).any()

    predictor = ConjunctionPredictor.from_artifacts()
    sample_preds = predictor.predict_events(sample_df, compute_drivers=False)
    assert len(sample_preds) >= 35
