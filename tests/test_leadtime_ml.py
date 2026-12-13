"""Unit and property tests for ml/leadtime.py."""

import numpy as np
import pandas as pd
import pytest

from ml.leadtime import (
    compute_earliest_correct,
    compute_earliest_stable,
    compute_flip_count,
    extract_features_at_cutoff,
    match_fpr_threshold,
)


def test_extract_features_at_cutoff_ignores_cdms_below_cutoff_property() -> None:
    rng = np.random.default_rng(42)
    for trial in range(10):
        base_rows = pd.DataFrame(
            {
                "time_to_tca": [6.5, 5.2, 4.1, 3.0, 2.5],
                "risk": rng.uniform(-12.0, -4.0, size=5),
                "miss_distance": rng.uniform(50.0, 5000.0, size=5),
                "relative_speed": rng.uniform(1000.0, 15000.0, size=5),
                "c_object_type": ["DEBRIS"] * 5,
            }
        )
        # Mutate CDMs strictly below cutoff=4.0
        mutated = base_rows.copy()
        mutated.loc[mutated["time_to_tca"] < 4.0, "risk"] = -0.01
        mutated.loc[mutated["time_to_tca"] < 4.0, "miss_distance"] = 1.0

        f1, _ = extract_features_at_cutoff(base_rows, cutoff_days=4.0)
        f2, _ = extract_features_at_cutoff(mutated, cutoff_days=4.0)
        assert f1 == f2


def test_earliest_stable_correct_and_flip_count_sequences() -> None:
    # All same -> earliest stable is 6, 0 flips
    seq_same = [(6, "MANOEUVRE", True), (5, "MANOEUVRE", True), (4, "MANOEUVRE", True), (3, "MANOEUVRE", True), (2, "MANOEUVRE", True)]
    assert compute_earliest_stable(seq_same) == 6
    assert compute_earliest_correct(seq_same, "MANOEUVRE") == 6
    assert compute_flip_count(seq_same) == 0

    # One flip at T-4 -> earliest stable is 4, 1 flip
    seq_one_flip = [(6, "NO_MANOEUVRE", True), (5, "NO_MANOEUVRE", True), (4, "MANOEUVRE", True), (3, "MANOEUVRE", True), (2, "MANOEUVRE", True)]
    assert compute_earliest_stable(seq_one_flip) == 4
    assert compute_earliest_correct(seq_one_flip, "MANOEUVRE") == 4
    assert compute_flip_count(seq_one_flip) == 1

    # Flip-flop -> earliest stable is 2, 2 flips
    seq_flip_flop = [(6, "MANOEUVRE", True), (5, "NO_MANOEUVRE", True), (4, "NO_MANOEUVRE", True), (3, "MANOEUVRE", True), (2, "MANOEUVRE", True)]
    assert compute_earliest_stable(seq_flip_flop) == 3
    assert compute_flip_count(seq_flip_flop) == 2

    # Missing cutoffs at T-6, T-5
    seq_missing = [(6, "NO_MANOEUVRE", False), (5, "NO_MANOEUVRE", False), (4, "MANOEUVRE", True), (3, "MANOEUVRE", True), (2, "MANOEUVRE", True)]
    assert compute_earliest_stable(seq_missing) == 4
    assert compute_earliest_correct(seq_missing, "NO_MANOEUVRE") is None


def test_matched_fpr_threshold_matches_baseline_fpr_within_tolerance() -> None:
    rng = np.random.default_rng(11)
    y = np.array([1] * 20 + [0] * 180, dtype=bool)
    scores = rng.uniform(0.0, 1.0, size=200)
    base_sel = np.array([1] * 15 + [0] * 5 + [1] * 18 + [0] * 162, dtype=bool)  # FPR = 18/180 = 0.10

    thr = match_fpr_threshold(scores, y, base_sel)
    model_fpr = float((scores[~y] >= thr).mean())
    base_fpr = float(base_sel[~y].mean())
    assert abs(model_fpr - base_fpr) <= 0.02
