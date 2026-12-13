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


def expected_calibration_error(y: np.ndarray, scores: np.ndarray, n_bins: int = 10) -> float | None:
    """Weighted absolute difference between observed frequency and mean predicted probability."""
    y_arr = np.asarray(y, dtype=bool)
    p_arr = np.asarray(scores, dtype=float)
    if len(y_arr) == 0:
        return None
    edges = np.linspace(0.0, 1.0, n_bins + 1)
    total = len(y_arr)
    ece = 0.0
    for low, high in zip(edges[:-1], edges[1:]):
        mask = (p_arr >= low) & (p_arr <= high if high == 1.0 else p_arr < high)
        if mask.any():
            ece += abs(float(y_arr[mask].mean()) - float(p_arr[mask].mean())) * (int(mask.sum()) / total)
    return float(ece)


def kelvins_loss(mse_hr: float | None, f2: float | None) -> float | None:
    """Official ESA Kelvins compound loss L = MSE_HR / F2, or None when undefined."""
    if mse_hr is None or f2 is None or not np.isfinite(mse_hr) or not np.isfinite(f2) or f2 <= 0.0:
        return None
    return float(mse_hr / f2)


def vectorized_pr_auc(y_matrix: np.ndarray, score_matrix: np.ndarray) -> np.ndarray:
    """Vectorized step-weighted average precision across bootstrap resamples (shape B x N)."""
    n_resamples, n_events = y_matrix.shape
    out = np.full(n_resamples, np.nan, dtype=float)
    if n_events == 0:
        return out
    order = np.argsort(-score_matrix, axis=1, kind="mergesort")
    sorted_y = np.take_along_axis(y_matrix.astype(bool), order, axis=1)
    tp_cum = np.cumsum(sorted_y, axis=1)
    ranks = np.arange(1, n_events + 1, dtype=float)[None, :]
    pos_counts = sorted_y.sum(axis=1)
    valid = (pos_counts > 0) & (pos_counts < n_events)
    if valid.any():
        prec_sum = np.where(sorted_y[valid], tp_cum[valid] / ranks, 0.0).sum(axis=1)
        out[valid] = prec_sum / pos_counts[valid]
    return out


def vectorized_bootstrap_summary(
    *,
    y_true: np.ndarray,
    scores: np.ndarray | None,
    selected: np.ndarray,
    y_cont: np.ndarray | None = None,
    y_pred_cont: np.ndarray | None = None,
    risk_threshold: float = -6.0,
    n_resamples: int = DEFAULT_BOOTSTRAP_RESAMPLES,
    seed: int = DEFAULT_BOOTSTRAP_SEED,
) -> dict:
    """Vectorized seeded 1,000-resample event bootstrap CIs for classification & regression."""
    if n_resamples < DEFAULT_BOOTSTRAP_RESAMPLES:
        raise ValueError(f"At least {DEFAULT_BOOTSTRAP_RESAMPLES} bootstrap resamples are required.")

    y_b = np.asarray(y_true, dtype=bool)
    sel_b = np.asarray(selected, dtype=bool)
    n_events = len(y_b)
    n_pos = int(y_b.sum())
    low_power = n_pos < LOW_POSITIVES_THRESHOLD
    sc = None if scores is None else np.clip(np.asarray(scores, dtype=float), 0.0, 1.0)
    yc = None if y_cont is None else np.asarray(y_cont, dtype=float)
    yp = None if y_pred_cont is None else np.asarray(y_pred_cont, dtype=float)

    tp = int(np.count_nonzero(y_b & sel_b))
    fn = int(np.count_nonzero(y_b & ~sel_b))
    fp = int(np.count_nonzero(~y_b & sel_b))

    pt_recall = float(tp / n_pos) if n_pos > 0 else None
    pt_precision = float(tp / (tp + fp)) if (tp + fp) > 0 else None
    pt_f2 = float(5 * tp / (5 * tp + 4 * fn + fp)) if (n_pos > 0 and (5 * tp + 4 * fn + fp) > 0) else None
    pt_pr_auc = float(average_precision_score(y_b, sc)) if (sc is not None and len(np.unique(y_b)) == 2) else None
    pt_brier = float(brier_score_loss(y_b, sc)) if (sc is not None and n_events > 0) else None
    pt_ece = expected_calibration_error(y_b, sc) if sc is not None else None

    pt_mse_hr: float | None = None
    pt_rmse: float | None = None
    if yc is not None and yp is not None and n_events > 0:
        err = yp - yc
        pt_rmse = float(np.sqrt(np.mean(err ** 2)))
        hr_mask = yc >= risk_threshold
        if hr_mask.any():
            pt_mse_hr = float(np.mean(err[hr_mask] ** 2))
    pt_kelvins = kelvins_loss(pt_mse_hr, pt_f2)

    if n_events == 0:
        empty_ci = {"estimate": None, "ci_95": None}
        return {
            "n_events": 0, "n_pos": 0, "low_positive_warning": True,
            "missed_threats": 0, "unnecessary_burns": 0,
            "recall": None, "precision": None, "pr_auc": None, "f2": None,
            "brier_score": None, "ece": None, "mse_hr": None, "rmse": None,
            "kelvins_loss_L": None,
            "ci_95": {k: empty_ci for k in ("recall", "precision", "pr_auc", "f2", "brier_score", "missed_threats", "unnecessary_burns", "mse_hr", "rmse", "kelvins_loss_L")},
        }

    rng = np.random.default_rng(seed)
    idx = rng.integers(0, n_events, size=(n_resamples, n_events))
    yi = y_b[idx]
    si = sel_b[idx]

    tp_b = np.count_nonzero(yi & si, axis=1)
    fn_b = np.count_nonzero(yi & ~si, axis=1)
    fp_b = np.count_nonzero(~yi & si, axis=1)
    pos_b = tp_b + fn_b
    pred_pos_b = tp_b + fp_b

    recall_b = np.where(pos_b > 0, tp_b / np.maximum(pos_b, 1), np.nan)
    prec_b = np.where(pred_pos_b > 0, tp_b / np.maximum(pred_pos_b, 1), np.nan)
    f2_denom = 5 * tp_b + 4 * fn_b + fp_b
    f2_b = np.where((pos_b > 0) & (f2_denom > 0), 5 * tp_b / np.maximum(f2_denom, 1), np.nan)

    pr_b = vectorized_pr_auc(yi, sc[idx]) if sc is not None else np.full(n_resamples, np.nan)
    brier_b = np.mean((sc[idx] - yi.astype(float)) ** 2, axis=1) if sc is not None else np.full(n_resamples, np.nan)

    if yc is not None and yp is not None:
        sq_err_b = (yp[idx] - yc[idx]) ** 2
        rmse_b = np.sqrt(np.mean(sq_err_b, axis=1))
        hr_b = yc[idx] >= risk_threshold
        hr_cnt_b = hr_b.sum(axis=1)
        mse_hr_b = np.where(
            hr_cnt_b > 0,
            np.where(hr_b, sq_err_b, 0.0).sum(axis=1) / np.maximum(hr_cnt_b, 1),
            np.nan,
        )
        kelvins_b = np.where((f2_b > 0) & np.isfinite(mse_hr_b), mse_hr_b / np.maximum(f2_b, 1e-12), np.nan)
    else:
        rmse_b = np.full(n_resamples, np.nan)
        mse_hr_b = np.full(n_resamples, np.nan)
        kelvins_b = np.full(n_resamples, np.nan)

    def _pack_ci(arr: np.ndarray, pt: float | None, min_pos: int = 0) -> dict:
        if pt is None or not np.isfinite(pt) or n_pos < min_pos:
            return {"estimate": None, "ci_95": None}
        fin = arr[np.isfinite(arr)]
        if len(fin) == 0:
            return {"estimate": float(pt), "ci_95": None}
        lo, hi = np.quantile(fin, [0.025, 0.975])
        return {"estimate": float(pt), "ci_95": [float(lo), float(hi)]}

    return {
        "n_events": n_events,
        "n_pos": n_pos,
        "low_positive_warning": low_power,
        "missed_threats": fn,
        "unnecessary_burns": fp,
        "recall": pt_recall,
        "precision": pt_precision,
        "pr_auc": pt_pr_auc,
        "f2": pt_f2,
        "brier_score": pt_brier,
        "ece": pt_ece,
        "mse_hr": pt_mse_hr,
        "rmse": pt_rmse,
        "kelvins_loss_L": pt_kelvins,
        "ci_95": {
            "recall": _pack_ci(recall_b, pt_recall, 1),
            "precision": _pack_ci(prec_b, pt_precision, 0),
            "pr_auc": _pack_ci(pr_b, pt_pr_auc, 1),
            "f2": _pack_ci(f2_b, pt_f2, 1),
            "brier_score": _pack_ci(brier_b, pt_brier, 0),
            "missed_threats": _pack_ci(fn_b.astype(float), float(fn), 0),
            "unnecessary_burns": _pack_ci(fp_b.astype(float), float(fp), 0),
            "mse_hr": _pack_ci(mse_hr_b, pt_mse_hr, 1),
            "rmse": _pack_ci(rmse_b, pt_rmse, 0),
            "kelvins_loss_L": _pack_ci(kelvins_b, pt_kelvins, 1),
        },
    }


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
