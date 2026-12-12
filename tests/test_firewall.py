"""Cutoff and evaluation tests. Small in-memory rows are test fixtures only."""

from itertools import combinations

import numpy as np
import pandas as pd
import pytest

from ml.data import make_labels, split_events
from ml.evaluation import choose_threshold, conformal_radius, decisions
from ml.features import HORIZONS, InsufficientHistory, extract_features


@pytest.mark.parametrize("horizon", HORIZONS)
def test_changing_removing_or_inserting_future_messages_cannot_change_features(horizon):
    cutoff = horizon / 24
    eligible = pd.DataFrame({"time_to_tca": [cutoff + 1, cutoff + .2, cutoff], "risk": [-30, -9, -7],
                             "miss_distance": [100., 90., 80.], "c_sigma_r": [5., 4., 3.]})
    after = pd.DataFrame({"time_to_tca": [cutoff - .001, .1], "risk": [-.01, -100],
                          "miss_distance": [1e14, -1e14], "final_risk_log10": [0, 0]})
    original = pd.concat([eligible, after], ignore_index=True)
    changed = original.copy()
    changed.loc[3:, ["risk", "miss_distance"]] = [-3, 100000]
    appended = pd.concat([original, after.iloc[:1].assign(risk=0)], ignore_index=True)
    expected = extract_features(eligible, horizon)
    for candidate in (original, changed, appended):
        computed = extract_features(candidate, horizon)
        pd.testing.assert_series_equal(pd.Series(computed.values), pd.Series(expected.values))
        assert computed.values["risk_latest"] == -7
        assert computed.rows.time_to_tca.min() == cutoff


def test_schema_allowlist_and_label_extraction_are_independent():
    rows = pd.DataFrame({"event_id": [27, 27, 27], "time_to_tca": [.1, 3., 2.],
                         "risk": [-4., -8., -7.], "mission_id": [91, 24, 24]})
    label = make_labels(rows, -6).loc[27]
    assert label.final_risk_log10 == -4
    assert bool(label.dangerous)
    features = extract_features(rows, 48).values
    assert features["risk_latest"] == -7
    assert all("event_id" not in name and "mission_id" not in name and "final" not in name for name in features)


def test_no_usable_risk_at_cutoff_fails():
    rows = pd.DataFrame({"time_to_tca": [3, 2, 1.99], "risk": [np.nan, np.nan, -4]})
    with pytest.raises(InsufficientHistory):
        extract_features(rows, 48)


def test_tied_times_missing_values_and_duplicate_cdm():
    rows = pd.DataFrame({"time_to_tca": [3., 3., 3.], "risk": [-12., -12., -6.]})
    event = extract_features(rows, 48)
    assert len(event.rows) == 2
    assert event.values["risk_latest"] == -6
    assert event.values["risk_missing_fraction"] == 0
    assert np.isnan(event.values["risk_slope_per_day"])
    assert event.values["miss_distance_missing_fraction"] == 1


def test_partition_sets_are_disjoint_and_reproducible():
    labels = pd.DataFrame({"dangerous": [False] * 180 + [True] * 20}, index=np.arange(1, 201))
    partitions = split_events(labels)
    assert set.union(*(set(ids) for ids in partitions.values())) == set(labels.index)
    assert all(not set(left).intersection(right) for left, right in combinations(partitions.values(), 2))
    for name, ids in split_events(labels).items():
        np.testing.assert_array_equal(partitions[name], ids)
        assert labels.loc[ids, "dangerous"].nunique() == 2


def test_threshold_minimizes_cost_and_conformal_uses_finite_sample_rank():
    probabilities = np.array([.9, .8, .4, .4, .3, .1])
    labels = np.array([True, False, False, True, False, False])
    optimum = choose_threshold(probabilities, labels, 10, 1)
    tried = [decisions(labels, probabilities >= threshold, 10, 1)["relative_cost"]
             for threshold in np.r_[1., probabilities]]
    assert decisions(labels, probabilities >= optimum, 10, 1)["relative_cost"] == min(tried)
    assert conformal_radius(np.arange(1, 20), np.zeros(19), .90) == 18
