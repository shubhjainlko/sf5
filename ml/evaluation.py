"""Frozen benchmark metrics and validation-only decision analysis."""

from collections.abc import Callable
from math import sqrt

import numpy as np
from sklearn.metrics import (
    average_precision_score, brier_score_loss, matthews_corrcoef, roc_auc_score,
)

MISS_COST = 20.0
UNNECESSARY_COST = 1.0
DEFAULT_BOOTSTRAP_RESAMPLES = 1000
DEFAULT_BOOTSTRAP_SEED = 42
LOW_POSITIVES_THRESHOLD = 30


def wilson(successes: int, count: int) -> list[float] | None:
    if not count:
        return None
    rate = successes / count
    z = 1.95996398454
    denominator = 1 + z * z / count
    center = (rate + z * z / (2 * count)) / denominator
    radius = z * sqrt(rate * (1 - rate) / count + z * z / (4 * count * count)) / denominator
    return [max(0.0, center - radius), min(1.0, center + radius)]


def decisions(y: np.ndarray, selected: np.ndarray, miss_cost: float = MISS_COST,
              unnecessary_cost: float = UNNECESSARY_COST) -> dict:
    y = np.asarray(y, dtype=bool)
    selected = np.asarray(selected, dtype=bool)
    tp = int(np.count_nonzero(y & selected))
    tn = int(np.count_nonzero(~y & ~selected))
    fp = int(np.count_nonzero(~y & selected))
    fn = int(np.count_nonzero(y & ~selected))
    recall = tp / (tp + fn) if tp + fn else 0.0
    precision = tp / (tp + fp) if tp + fp else 0.0
    both_classes = bool(tp + fn and tn + fp)
    return {
        "events": len(y), "high_risk_events": tp + fn,
        "true_positives": tp, "true_negatives": tn, "false_positives": fp, "false_negatives": fn,
        "missed_dangerous_events": fn, "unnecessary_manoeuvre_proxy": fp,
        "confusion_matrix": [[tn, fp], [fn, tp]],
        "recall": recall, "precision": precision,
        "recall_95_ci": wilson(tp, tp + fn),
        "precision_95_ci": wilson(tp, tp + fp),
        "f1": 2 * tp / (2 * tp + fn + fp) if tp + fn + fp else 0.0,
        "f2": 5 * tp / (5 * tp + 4 * fn + fp) if tp + fn + fp else 0.0,
        "balanced_accuracy": (recall + tn / (tn + fp)) / 2 if both_classes else None,
        "mcc": float(matthews_corrcoef(y, selected)) if both_classes else None,
        "relative_cost": miss_cost * fn + unnecessary_cost * fp,
    }


def classification(y: np.ndarray, scores: np.ndarray, selected: np.ndarray,
                   probability: np.ndarray | None = None) -> dict:
    result = decisions(y, selected)
    both_classes = len(np.unique(y)) == 2
    result.update(
        pr_auc=float(average_precision_score(y, scores)) if both_classes else None,
        roc_auc=float(roc_auc_score(y, scores)) if both_classes else None,
        brier=float(brier_score_loss(y, probability)) if probability is not None else None,
    )
    return result


def regression(y: np.ndarray, estimate: np.ndarray, threshold: float) -> dict:
    error = np.asarray(estimate) - np.asarray(y)
    tail = error[y >= threshold]
    probability_error = np.power(10., estimate) - np.power(10., y)
    return {
        "events": len(error),
        "mae_log10": float(np.mean(np.abs(error))),
        "rmse_log10": float(np.sqrt(np.mean(error ** 2))),
        "mae_probability": float(np.mean(np.abs(probability_error))),
        "rmse_probability": float(np.sqrt(np.mean(probability_error ** 2))),
        "high_risk_mae_log10": float(np.mean(np.abs(tail))) if len(tail) else None,
        "high_risk_rmse_log10": float(np.sqrt(np.mean(tail ** 2))) if len(tail) else None,
    }


def reliability(y: np.ndarray, scores: np.ndarray) -> dict:
    bins = []
    edges = [0., .01, .025, .05, .1, .2, .4, .6, .8, 1.]
    for low, high in zip(edges[:-1], edges[1:]):
        mask = (scores >= low) & (scores <= high if high == 1 else scores < high)
        if mask.any():
            observed = int(y[mask].sum())
            count = int(mask.sum())
            bins.append({"lower": low, "upper": high, "events": count, "high_risk": observed,
                         "observed_rate": observed / count, "mean_probability": float(scores[mask].mean()),
                         "observed_rate_95_ci": wilson(observed, count)})
    return {
        "brier": float(brier_score_loss(y, scores)),
        "mean_probability": float(scores.mean()),
        "observed_rate": float(y.mean()),
        "expected_calibration_error": sum(
            abs(b["observed_rate"] - b["mean_probability"]) * b["events"] for b in bins) / len(y),
        "bins": bins,
    }


def choose_threshold(scores: np.ndarray, y: np.ndarray, miss_cost: float = MISS_COST,
                     unnecessary_cost: float = UNNECESSARY_COST,
                     minimum_recall: float | None = None) -> float:
    """Sweep all distinct validation decisions, breaking ties toward fewer misses."""
    order = np.argsort(-scores, kind="stable")
    ordered_scores = scores[order]
    ordered_y = np.asarray(y, dtype=bool)[order]
    end = np.flatnonzero(np.r_[ordered_scores[1:] != ordered_scores[:-1], True])
    tp = np.r_[0, np.cumsum(ordered_y)[end]]
    fp = np.r_[0, end + 1] - tp
    fn = tp[-1] - tp
    # Scores generated by the pipeline are strictly inside (0, 1).
    thresholds = np.r_[1.0, ordered_scores[end]]
    if minimum_recall is None:
        cost = miss_cost * fn + unnecessary_cost * fp
        pick = np.lexsort((-thresholds, fn, cost))[0]
    else:
        eligible = np.flatnonzero(tp >= tp[-1] * minimum_recall - 1e-9)
        pick = eligible[np.lexsort((-thresholds[eligible], -tp[eligible], fp[eligible]))[0]]
    return float(thresholds[pick])


def conformal_radius(y: np.ndarray, prediction: np.ndarray, coverage: float) -> float:
    residuals = np.abs(y - prediction)
    rank = int(np.ceil((len(residuals) + 1) * coverage))
    if rank < 1 or rank > len(residuals):
        raise ValueError("Too few independent events for the requested conformal coverage")
    return float(np.partition(residuals, rank - 1)[rank - 1])


def interval_metrics(y: np.ndarray, low: np.ndarray, high: np.ndarray, coverage: float) -> dict:
    count = int(np.count_nonzero((y >= low) & (y <= high)))
    return {"events": len(y), "covered_events": count, "target_coverage": coverage,
            "empirical_coverage": count / len(y), "coverage_95_ci": wilson(count, len(y)),
            "mean_width_log10": float(np.mean(high - low)),
            "median_width_log10": float(np.median(high - low))}


def bootstrap_metric_ci(
    y: np.ndarray,
    metric_fn: Callable[[np.ndarray], float | None],
    *,
    n_resamples: int = DEFAULT_BOOTSTRAP_RESAMPLES,
    seed: int = DEFAULT_BOOTSTRAP_SEED,
    min_events: int = 1,
    min_positives: int = 1,
) -> dict:
    """Compute a seeded non-parametric bootstrap 95% CI over event indices."""
    if n_resamples < DEFAULT_BOOTSTRAP_RESAMPLES:
        raise ValueError(f"At least {DEFAULT_BOOTSTRAP_RESAMPLES} bootstrap resamples are required.")
    y_bool = np.asarray(y, dtype=bool)
    n_events = len(y_bool)
    positive_count = int(np.count_nonzero(y_bool))
    low_positives_warning = positive_count < LOW_POSITIVES_THRESHOLD
    base_result = {
        "sample_size": n_events,
        "positive_count": positive_count,
        "low_positives_warning": low_positives_warning,
        "bootstrap_resamples": n_resamples,
        "bootstrap_seed": seed,
    }
    if n_events < min_events or positive_count < min_positives:
        return {**base_result, "status": "not_enough_data", "message": "Not enough data",
                "estimate": None, "ci_95": None}

    all_indices = np.arange(n_events)
    estimate = metric_fn(all_indices)
    if estimate is None or not np.isfinite(estimate):
        return {**base_result, "status": "not_enough_data", "message": "Not enough data",
                "estimate": None, "ci_95": None}

    rng = np.random.default_rng(seed)
    samples: list[float] = []
    for _ in range(n_resamples):
        drawn = rng.integers(0, n_events, size=n_events)
        value = metric_fn(drawn)
        if value is not None and np.isfinite(value):
            samples.append(float(value))
    if not samples:
        return {**base_result, "status": "not_enough_data", "message": "Not enough data",
                "estimate": None, "ci_95": None}

    lo, hi = np.quantile(samples, [0.025, 0.975])
    return {
        **base_result,
        "status": "ok",
        "message": None,
        "estimate": float(estimate),
        "ci_95": [float(lo), float(hi)],
    }
