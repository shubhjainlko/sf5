"""Tests proving strict T-48h temporal discipline and zero post-cutoff data leakage."""

from __future__ import annotations

import pandas as pd
import pytest

from ml.config import CUTOFF_DAYS
from ml.data_loader import (
    extract_event_targets,
    load_cdm_dataset,
    split_event_ids_four_way,
    truncate_at_cutoff,
)
from ml.features import FEATURE_COLUMNS, build_event_features
from ml.predict import ConjunctionPredictor


def _sample_event_df() -> pd.DataFrame:
    return pd.DataFrame(
        [
            {
                "event_id": "EVT-LEAK-1",
                "time_to_tca": 5.5,
                "risk": -8.2,
                "miss_distance": 620.0,
                "relative_speed": 10200.0,
                "c_sigma_r": 30.0,
                "c_sigma_t": 400.0,
                "c_sigma_n": 50.0,
                "t_sigma_r": 25.0,
                "t_sigma_t": 310.0,
                "t_sigma_n": 40.0,
                "max_risk_estimate": -7.5,
                "mahalanobis_distance": 2.4,
            },
            {
                "event_id": "EVT-LEAK-1",
                "time_to_tca": 2.0,
                "risk": -6.1,
                "miss_distance": 240.0,
                "relative_speed": 10210.0,
                "c_sigma_r": 16.0,
                "c_sigma_t": 210.0,
                "c_sigma_n": 29.0,
                "t_sigma_r": 14.0,
                "t_sigma_t": 170.0,
                "t_sigma_n": 24.0,
                "max_risk_estimate": -5.6,
                "mahalanobis_distance": 1.3,
            },
        ]
    )


def test_truncate_at_cutoff_keeps_boundary_and_drops_post_48h() -> None:
    df = _sample_event_df()
    post_row = df.iloc[1].copy()
    post_row["time_to_tca"] = 1.999
    combined = pd.concat([df, pd.DataFrame([post_row])], ignore_index=True)

    truncated, dropped = truncate_at_cutoff(combined, cutoff_days=CUTOFF_DAYS)

    assert dropped == 1
    assert len(truncated) == 2
    assert (truncated["time_to_tca"] >= CUTOFF_DAYS).all()


def test_build_event_features_rejects_post_cutoff_rows() -> None:
    df = _sample_event_df()
    df.loc[1, "time_to_tca"] = 1.5

    with pytest.raises(ValueError, match="Temporal leakage detected"):
        build_event_features(df, cutoff_days=CUTOFF_DAYS)


def test_post_cutoff_mutations_produce_identical_features_and_predictions() -> None:
    base_df = _sample_event_df()
    predictor = ConjunctionPredictor.from_artifacts()

    base_truncated, _ = truncate_at_cutoff(base_df)
    base_features = build_event_features(base_truncated)
    base_pred = predictor.predict_events(base_df)[0]

    # Inject extreme contradictory post-48h CDMs (< 2.0 days)
    contaminated = pd.concat(
        [
            base_df,
            pd.DataFrame(
                [
                    {
                        "event_id": "EVT-LEAK-1",
                        "time_to_tca": 1.95,
                        "risk": -0.5,
                        "miss_distance": 5.0,
                        "relative_speed": 10215.0,
                        "c_sigma_r": 2.0,
                        "c_sigma_t": 10.0,
                        "c_sigma_n": 3.0,
                        "t_sigma_r": 2.0,
                        "t_sigma_t": 10.0,
                        "t_sigma_n": 3.0,
                        "max_risk_estimate": -0.2,
                        "mahalanobis_distance": 0.1,
                    },
                    {
                        "event_id": "EVT-LEAK-1",
                        "time_to_tca": 0.25,
                        "risk": -29.5,
                        "miss_distance": 15000.0,
                        "relative_speed": 10215.0,
                        "c_sigma_r": 2.0,
                        "c_sigma_t": 10.0,
                        "c_sigma_n": 3.0,
                        "t_sigma_r": 2.0,
                        "t_sigma_t": 10.0,
                        "t_sigma_n": 3.0,
                        "max_risk_estimate": -28.0,
                        "mahalanobis_distance": 15.0,
                    },
                ]
            ),
        ],
        ignore_index=True,
    )

    cont_truncated, dropped = truncate_at_cutoff(contaminated)
    cont_features = build_event_features(cont_truncated)
    cont_pred = predictor.predict_events(contaminated)[0]

    assert dropped == 2
    pd.testing.assert_frame_equal(base_features, cont_features)
    assert cont_pred.dropped_post_cutoff_rows == 2
    assert cont_pred.manoeuvre_probability == base_pred.manoeuvre_probability
    assert cont_pred.predicted_final_log10_risk == base_pred.predicted_final_log10_risk
    assert cont_pred.decision == base_pred.decision


def test_feature_columns_exclude_target_and_post_cutoff_identifiers() -> None:
    forbidden = {"final_risk", "final_time_to_tca", "target_high_risk", "actual_final_risk"}
    assert set(FEATURE_COLUMNS).isdisjoint(forbidden)
    assert all("final" not in col and "target" not in col for col in FEATURE_COLUMNS)


def test_four_way_event_split_is_strictly_disjoint() -> None:
    raw_df, _ = load_cdm_dataset()
    targets_df = extract_event_targets(raw_df)
    splits = split_event_ids_four_way(targets_df, seed=42)

    sets = [
        set(splits.train_ids),
        set(splits.early_stop_ids),
        set(splits.cal_ids),
        set(splits.test_ids),
    ]
    for i in range(len(sets)):
        for j in range(i + 1, len(sets)):
            assert sets[i].isdisjoint(sets[j])
    assert sum(len(s) for s in sets) == len(targets_df)


def test_subset_events_stratified_preserves_complete_events_and_balance() -> None:
    full_df, _ = load_cdm_dataset()
    subset_df, subset_src = load_cdm_dataset(max_events=2449, seed=42)

    assert subset_src.endswith(":subset_2449")
    assert subset_df["event_id"].nunique() == 2449

    # Ensure no partial CDM truncation inside any sampled event_id
    sampled_ids = set(subset_df["event_id"].astype(str).unique())
    expected_rows = int(full_df["event_id"].astype(str).isin(sampled_ids).sum())
    assert len(subset_df) == expected_rows

    targets = extract_event_targets(subset_df)
    assert targets["target_high_risk"].nunique() == 2
