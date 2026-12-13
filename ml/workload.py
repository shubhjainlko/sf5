"""Review-queue efficiency, gain curves, k-at-recall, and seeded event bootstrap CIs."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import numpy as np
import pandas as pd

from ml.evaluation import DEFAULT_BOOTSTRAP_RESAMPLES, DEFAULT_BOOTSTRAP_SEED, LOW_POSITIVES_THRESHOLD
from ml.features import DEFAULT_RISK_THRESHOLD, extract_features
from ml.policies import _score_classifier_or_residual

DEFAULT_TARGETS = (0.90, 0.95, 0.99)


def _ordered_tie_averaged(
    scores: np.ndarray,
    labels: np.ndarray,
    event_ids: Sequence[str] | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """Sort by (-score, event_id) and average label mass within exact score ties."""
    scores_arr = np.asarray(scores, dtype=float)
    labels_arr = np.asarray(labels, dtype=float)
    n = len(scores_arr)
    if n == 0:
        return np.array([], dtype=float), np.array([], dtype=float)
    if len(labels_arr) != n:
        raise ValueError("scores and labels must have equal length")

    ids = [str(i) for i in range(n)] if event_ids is None else [str(eid) for eid in event_ids]
    order = sorted(range(n), key=lambda idx: (-scores_arr[idx], ids[idx]))
    sorted_scores = scores_arr[order]
    sorted_labels = labels_arr[order]

    averaged = np.empty(n, dtype=float)
    start = 0
    while start < n:
        end = start + 1
        while end < n and sorted_scores[end] == sorted_scores[start]:
            end += 1
        averaged[start:end] = float(np.mean(sorted_labels[start:end]))
        start = end
    return sorted_scores, averaged


def gain_curve(
    scores: Sequence[float] | np.ndarray,
    labels: Sequence[bool | int] | np.ndarray,
    event_ids: Sequence[str] | None = None,
) -> list[dict[str, float]]:
    """Compute cumulative recall gain curve starting at (0,0) and ending at (1,1)."""
    scores_arr = np.asarray(scores, dtype=float)
    labels_arr = np.asarray(labels, dtype=bool)
    n = len(scores_arr)
    total_pos = int(labels_arr.sum())
    if n == 0 or total_pos == 0:
        return []

    _, avg_pos = _ordered_tie_averaged(scores_arr, labels_arr.astype(float), event_ids)
    cum_pos = np.cumsum(avg_pos)

    points: list[dict[str, float]] = [
        {"review_fraction": 0.0, "recall": 0.0, "random_recall": 0.0, "events_reviewed": 0}
    ]
    # Sample ~100 evenly spaced steps plus exact final point for compact UI rendering
    step = max(1, n // 100)
    indices = list(range(step, n, step))
    if not indices or indices[-1] != n:
        indices.append(n)
    for k in indices:
        frac = float(k / n)
        rec = float(min(1.0, cum_pos[k - 1] / total_pos))
        points.append(
            {
                "review_fraction": frac,
                "recall": rec,
                "random_recall": frac,
                "events_reviewed": int(k),
            }
        )
    return points


def _at_recall_stats(
    scores: np.ndarray,
    labels: np.ndarray,
    target: float,
    event_ids: Sequence[str] | None = None,
) -> tuple[float | None, int | None]:
    if not (0.0 < target <= 1.0):
        raise ValueError("target recall must lie in (0, 1]")
    n = len(scores)
    total_pos = int(labels.sum())
    if n == 0 or total_pos == 0:
        return None, None

    _, avg_pos = _ordered_tie_averaged(scores, labels.astype(float), event_ids)
    cum_pos = np.cumsum(avg_pos)
    recalls = cum_pos / total_pos
    hits = np.flatnonzero(recalls >= target - 1e-12)
    if len(hits) == 0:
        k_idx = n
    else:
        k_idx = int(hits[0]) + 1
    expected_fp = float(k_idx - cum_pos[k_idx - 1])
    return float(k_idx / n), int(round(expected_fp))


def k_at_recall(
    scores: Sequence[float] | np.ndarray,
    labels: Sequence[bool | int] | np.ndarray,
    target: float,
    event_ids: Sequence[str] | None = None,
) -> float | None:
    """Smallest fraction k of reviewed events achieving target recall."""
    k_val, _ = _at_recall_stats(np.asarray(scores, dtype=float), np.asarray(labels, dtype=bool), target, event_ids)
    return k_val


def _ci_summary(values: np.ndarray, point: float | None, n_events: int, pos: int, n_resamples: int, seed: int) -> dict[str, Any]:
    base = {
        "sample_size": n_events,
        "positive_count": pos,
        "low_positives_warning": pos < LOW_POSITIVES_THRESHOLD,
        "bootstrap_resamples": n_resamples,
        "bootstrap_seed": seed,
    }
    if n_events == 0 or pos == 0 or point is None or not np.isfinite(point):
        return {**base, "status": "not_enough_data", "message": "Not enough data", "estimate": None, "ci_95": None}
    finite = values[np.isfinite(values)]
    if len(finite) == 0:
        return {**base, "status": "not_enough_data", "message": "Not enough data", "estimate": None, "ci_95": None}
    lo, hi = np.quantile(finite, [0.025, 0.975])
    return {**base, "status": "ok", "message": None, "estimate": float(point), "ci_95": [float(lo), float(hi)]}


def bootstrap_workload(
    scores_ours: Sequence[float] | np.ndarray,
    scores_baseline: Sequence[float] | np.ndarray,
    labels: Sequence[bool | int] | np.ndarray,
    targets: Sequence[float] = DEFAULT_TARGETS,
    *,
    n_resamples: int = DEFAULT_BOOTSTRAP_RESAMPLES,
    seed: int = DEFAULT_BOOTSTRAP_SEED,
    event_ids: Sequence[str] | None = None,
) -> dict[str, Any]:
    """Compute k_at_recall, workload reduction, and alert reduction with seeded event bootstrap CIs."""
    if n_resamples < DEFAULT_BOOTSTRAP_RESAMPLES:
        raise ValueError(f"At least {DEFAULT_BOOTSTRAP_RESAMPLES} bootstrap resamples are required.")

    ours = np.asarray(scores_ours, dtype=float)
    base = np.asarray(scores_baseline, dtype=float)
    y = np.asarray(labels, dtype=bool)
    n = len(y)
    if len(ours) != n or len(base) != n:
        raise ValueError("scores_ours, scores_baseline, and labels must have equal length")

    pos = int(y.sum())
    low_power = pos < LOW_POSITIVES_THRESHOLD
    target_list = [float(t) for t in targets]

    if n == 0 or pos == 0:
        empty_metric = _ci_summary(np.array([]), None, n, pos, n_resamples, seed)
        return {
            "n_events": n,
            "n_positive": pos,
            "low_statistical_power": low_power,
            "status": "insufficient_positives",
            "targets": [
                {
                    "target_recall": t,
                    "k_ours": empty_metric,
                    "k_baseline": empty_metric,
                    "workload_reduction": empty_metric,
                    "alert_reduction": empty_metric,
                    "ours_false_alerts": 0,
                    "baseline_false_alerts": 0,
                }
                for t in target_list
            ],
        }

    rng = np.random.default_rng(seed)
    boot_indices = [rng.integers(0, n, size=n) for _ in range(n_resamples)]

    target_rows: list[dict[str, Any]] = []
    for target in target_list:
        k_o, fp_o = _at_recall_stats(ours, y, target, event_ids)
        k_b, fp_b = _at_recall_stats(base, y, target, event_ids)
        red = (1.0 - (k_o / k_b)) if (k_o is not None and k_b is not None and k_b > 0) else 0.0
        alert_red = float(fp_b - fp_o) if (fp_b is not None and fp_o is not None) else None

        ko_samples = np.full(n_resamples, np.nan, dtype=float)
        kb_samples = np.full(n_resamples, np.nan, dtype=float)
        red_samples = np.full(n_resamples, np.nan, dtype=float)
        alert_samples = np.full(n_resamples, np.nan, dtype=float)

        for b_idx, idx in enumerate(boot_indices):
            yb = y[idx]
            if not yb.any():
                continue
            b_ids = [f"{event_ids[i] if event_ids else i}_{pos_i}" for pos_i, i in enumerate(idx)]
            ko_i, fpo_i = _at_recall_stats(ours[idx], yb, target, b_ids)
            kb_i, fpb_i = _at_recall_stats(base[idx], yb, target, b_ids)
            if ko_i is not None and kb_i is not None:
                ko_samples[b_idx] = ko_i
                kb_samples[b_idx] = kb_i
                red_samples[b_idx] = (1.0 - (ko_i / kb_i)) if kb_i > 0 else 0.0
            if fpo_i is not None and fpb_i is not None:
                alert_samples[b_idx] = float(fpb_i - fpo_i)

        target_rows.append(
            {
                "target_recall": target,
                "k_ours": _ci_summary(ko_samples, k_o, n, pos, n_resamples, seed),
                "k_baseline": _ci_summary(kb_samples, k_b, n, pos, n_resamples, seed),
                "workload_reduction": _ci_summary(red_samples, red, n, pos, n_resamples, seed),
                "alert_reduction": _ci_summary(alert_samples, alert_red, n, pos, n_resamples, seed),
                "ours_false_alerts": fp_o if fp_o is not None else 0,
                "baseline_false_alerts": fp_b if fp_b is not None else 0,
            }
        )

    return {
        "n_events": n,
        "n_positive": pos,
        "low_statistical_power": low_power,
        "status": "ok",
        "targets": target_rows,
    }


def simulate_capacity(
    *,
    scores_ours: Sequence[float] | np.ndarray,
    scores_baseline: Sequence[float] | np.ndarray,
    labels: Sequence[bool | int] | np.ndarray,
    capacity_fraction: float,
    minutes_per_event: float | None = None,
    event_ids: Sequence[str] | None = None,
) -> dict[str, Any]:
    """Simulate analyst review capacity fraction in (0, 1] and compute missed dangerous events."""
    if not (0.0 < capacity_fraction <= 1.0) or not np.isfinite(capacity_fraction):
        raise ValueError("capacity_fraction must lie in (0, 1]")

    ours = np.asarray(scores_ours, dtype=float)
    base = np.asarray(scores_baseline, dtype=float)
    y = np.asarray(labels, dtype=bool)
    n = len(y)
    total_pos = int(y.sum())
    reviewed = max(1, min(n, int(round(capacity_fraction * n)))) if n > 0 else 0

    if n == 0 or total_pos == 0:
        return {
            "capacity_fraction": float(capacity_fraction),
            "events_reviewed": reviewed,
            "n_events": n,
            "n_positive": total_pos,
            "status": "insufficient_positives",
            "ours_recall_achieved": None,
            "baseline_recall_achieved": None,
            "ours_dangerous_missed": 0,
            "baseline_dangerous_missed": 0,
            "hours_saved": None,
        }

    _, avg_ours = _ordered_tie_averaged(ours, y.astype(float), event_ids)
    _, avg_base = _ordered_tie_averaged(base, y.astype(float), event_ids)

    ours_caught = float(np.sum(avg_ours[:reviewed]))
    base_caught = float(np.sum(avg_base[:reviewed]))
    ours_missed = int(round(max(0.0, total_pos - ours_caught)))
    base_missed = int(round(max(0.0, total_pos - base_caught)))

    # Optional hours saved ONLY when operator explicitly passes minutes_per_event:
    # computed as time saved by avoiding false alerts at matched recall on 90% target
    hours_saved: float | None = None
    if minutes_per_event is not None:
        ko = k_at_recall(ours, y, 0.90, event_ids)
        kb = k_at_recall(base, y, 0.90, event_ids)
        if ko is not None and kb is not None:
            events_saved = max(0.0, (kb - ko) * n)
            hours_saved = float((events_saved * minutes_per_event) / 60.0)

    return {
        "capacity_fraction": float(capacity_fraction),
        "events_reviewed": reviewed,
        "n_events": n,
        "n_positive": total_pos,
        "status": "ok",
        "ours_recall_achieved": float(min(1.0, ours_caught / total_pos)),
        "baseline_recall_achieved": float(min(1.0, base_caught / total_pos)),
        "ours_dangerous_missed": ours_missed,
        "baseline_dangerous_missed": base_missed,
        "hours_saved": hours_saved,
    }


def extract_test_scores_for_policy(
    *,
    bundle: dict[str, Any],
    policy: dict[str, Any],
    policy_artifact: dict[str, Any] | None,
) -> tuple[list[str], np.ndarray, np.ndarray, np.ndarray]:
    """Compute held-out test event_ids, calibrated model scores, baseline scores, and binary labels."""
    base_48 = bundle["models"][48]
    catalog = bundle["catalog"]
    outcomes = bundle["outcomes"]
    event_ids = sorted(catalog.keys())

    rows_list: list[dict[str, float]] = []
    y_final: list[float] = []
    for eid in event_ids:
        extracted = extract_features(catalog[eid], 48, DEFAULT_RISK_THRESHOLD)
        rows_list.append(extracted.values)
        y_final.append(float(outcomes[eid]["final_risk_log10"]))

    frame = pd.DataFrame(rows_list, columns=base_48["features"], dtype=float)
    y_true = np.asarray(y_final, dtype=float) >= policy["red_log10"]
    residual_bins = (policy_artifact or {}).get("residual_bins") or {"global": np.array([-0.5, 0.0, 0.5])}
    scores_ours, _ = _score_classifier_or_residual(
        policy_artifact if not policy["allow_custom_threshold"] else None,
        base_48,
        frame,
        policy["red_log10"],
        residual_bins,
    )
    scores_baseline = frame["risk_latest"].to_numpy(dtype=float)
    return event_ids, scores_ours, scores_baseline, y_true
