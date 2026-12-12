from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pytest

from ml.evaluation import decisions
from ml.phase2 import candidate_estimate, interval_bounds, partitions_v2, policy_curve


def test_phase2_never_uses_the_frozen_test_partition():
    labels = pd.DataFrame({"dangerous": np.arange(800) % 8 == 0}, index=np.arange(800))
    original = {"train": list(range(400)), "validation": list(range(400, 520)),
                "calibration": list(range(520, 660)), "test": list(range(660, 800))}
    split = partitions_v2(labels, original)
    items = np.concatenate(list(split.values()))
    assert len(items) == len(np.unique(items))
    assert set(items) == set(range(660))
    assert np.array_equal(split["calibration"], original["calibration"])
    assert all(np.array_equal(ids, partitions_v2(labels, original)[name]) for name, ids in split.items())


def test_curve_points_match_rescued_threshold_decisions_at_ties():
    scores = np.array([.1, .25, .25, .8, .9])
    rescued = np.array([True, False, False, False, False])
    outcomes = np.array([True, True, False, False, True])
    curve = policy_curve(scores, rescued, outcomes)
    assert len(curve) == 4
    for point in curve:
        actual = decisions(outcomes, (scores >= point["threshold"]) | rescued)
        for key in ("false_positives", "false_negatives", "relative_cost"):
            assert point[key] == actual[key]
    assert len(policy_curve(scores, ~np.zeros(5, dtype=bool), outcomes)) == 1


def test_risk_gate_preserves_persistence_near_the_threshold_and_intervals_use_observed_groups():
    estimates = {"latest_cdm": np.array([-6., -9., -30.]), "residual": np.array([-9., -25., -12.])}
    recipe = {"expert": "residual", "gate": -8., "blend": .5}
    estimate = candidate_estimate(estimates, recipe)
    np.testing.assert_array_equal(estimate, [-6., -13., -21.])
    inputs = {"estimate": estimate, "groups": np.array([2, 1, 0]), "scale": np.ones(3)}
    low, high = interval_bounds("observed_risk_stratified", [10., 5., 2.], inputs)
    np.testing.assert_array_equal(low, [-8., -18., -31.])
    np.testing.assert_array_equal(high, [-4., -8., -11.])


def test_saved_research_artifact_loads():
    artifact = Path(__file__).resolve().parents[1] / "artifacts" / "models" / "phase2_candidate.joblib"
    if not artifact.exists():
        pytest.skip("Generate the Phase 2 candidate with python -m ml.phase2")
    saved = joblib.load(artifact)
    assert saved["version"].startswith("og-phase2-")
    assert saved["model"]["horizon_hours"] == 48
    assert saved["model"]["calibrator"] is not None
    assert saved["interval_method"] in {"global", "observed_risk_stratified", "locally_scaled",
                                       "conformalized_quantile_regression"}
