"""Unit tests for ml/workload.py: gain curve, tie handling, identical-score reduction, and seeded bootstrap."""

import numpy as np
import pytest

from ml.workload import bootstrap_workload, gain_curve, k_at_recall, simulate_capacity


def test_gain_curve_starts_at_zero_ends_at_one_and_is_monotonic() -> None:
    scores = [0.9, 0.7, 0.5, 0.4, 0.2, 0.1]
    labels = [1, 0, 1, 0, 0, 0]
    curve = gain_curve(scores, labels)
    assert curve[0]["review_fraction"] == 0.0
    assert curve[0]["recall"] == 0.0
    assert curve[-1]["review_fraction"] == 1.0
    assert curve[-1]["recall"] == 1.0

    recalls = [pt["recall"] for pt in curve]
    assert all(b >= a for a, b in zip(recalls, recalls[1:]))


def test_k_at_recall_with_ties_is_order_invariant() -> None:
    # Two positives and two negatives sharing the exact same middle score 0.5
    scores_a = [0.9, 0.5, 0.5, 0.5, 0.5, 0.1]
    labels_a = [1, 0, 0, 1, 1, 0]
    ids_a = ["e1", "e2", "e3", "e4", "e5", "e6"]

    # Permute order of tied entries
    perm = [0, 3, 4, 1, 2, 5]
    scores_b = [scores_a[i] for i in perm]
    labels_b = [labels_a[i] for i in perm]
    ids_b = [ids_a[i] for i in perm]

    ka = k_at_recall(scores_a, labels_a, 0.90, ids_a)
    kb = k_at_recall(scores_b, labels_b, 0.90, ids_b)
    assert ka == pytest.approx(kb)
    assert ka is not None and 0.0 < ka <= 1.0


def test_identical_scores_give_zero_workload_reduction_and_seeded_bootstrap_is_reproducible() -> None:
    rng = np.random.default_rng(9)
    scores = rng.uniform(0, 1, size=60)
    labels = (scores > 0.75).astype(int)

    res1 = bootstrap_workload(scores, scores, labels, targets=(0.90, 0.95), n_resamples=1000, seed=42)
    res2 = bootstrap_workload(scores, scores, labels, targets=(0.90, 0.95), n_resamples=1000, seed=42)

    assert res1 == res2
    assert res1["low_statistical_power"] is True  # fewer than 30 positives
    for row in res1["targets"]:
        assert row["workload_reduction"]["estimate"] == pytest.approx(0.0)


def test_simulate_capacity_rejects_invalid_fraction_and_hides_hours_without_input() -> None:
    with pytest.raises(ValueError, match="capacity_fraction"):
        simulate_capacity(scores_ours=[0.9, 0.1], scores_baseline=[-4, -8], labels=[1, 0], capacity_fraction=0.0)
    with pytest.raises(ValueError, match="capacity_fraction"):
        simulate_capacity(scores_ours=[0.9, 0.1], scores_baseline=[-4, -8], labels=[1, 0], capacity_fraction=1.2)

    out = simulate_capacity(scores_ours=[0.9, 0.2, 0.1], scores_baseline=[-4, -7, -8], labels=[1, 0, 0], capacity_fraction=0.5)
    assert out["hours_saved"] is None
    assert out["ours_dangerous_missed"] == 0
