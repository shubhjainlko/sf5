"""One cutoff and feature implementation for training, replay and inference."""

from dataclasses import dataclass

import numpy as np
import pandas as pd

HORIZONS = (48, 72, 96, 120)
DEFAULT_RISK_THRESHOLD = -6.0
TIME = "time_to_tca"
RISK = "risk"
MEASUREMENTS = (
    "miss_distance", "relative_speed", "max_risk_estimate", "max_risk_scaling",
    "t_sigma_r", "t_sigma_t", "t_sigma_n", "c_sigma_r", "c_sigma_t", "c_sigma_n",
    "t_ct_r", "t_cn_r", "c_ct_r", "c_cn_r",
    "t_span", "c_span", "t_obs_used", "c_obs_used",
    "t_rcs_estimate", "c_rcs_estimate",
)
OBJECT_TYPE = "c_object_type"
OBSERVATION_COLUMNS = (TIME, RISK, *MEASUREMENTS, OBJECT_TYPE)
CRITICAL = ("miss_distance", "relative_speed", "t_sigma_r", "c_sigma_r")


class InsufficientHistory(ValueError):
    """The history has no usable risk sample at the requested cutoff."""


@dataclass(frozen=True)
class EventFeatures:
    values: dict[str, float]
    rows: pd.DataFrame


def eligible_rows(rows: pd.DataFrame, horizon_hours: int) -> pd.DataFrame:
    if horizon_hours not in HORIZONS:
        raise ValueError("Unsupported prediction horizon")
    if TIME not in rows:
        raise InsufficientHistory("time_to_tca is required")
    days = pd.to_numeric(rows[TIME], errors="coerce")
    mask = np.isfinite(days) & days.ge(horizon_hours / 24)
    selected = rows.loc[mask].reindex(columns=OBSERVATION_COLUMNS).copy()
    selected[TIME] = days.loc[mask]
    numeric_columns = [RISK, *MEASUREMENTS]
    for column in numeric_columns:
        if not pd.api.types.is_numeric_dtype(selected[column]):
            selected[column] = pd.to_numeric(selected[column], errors="coerce")
    selected[numeric_columns] = selected[numeric_columns].replace([np.inf, -np.inf], np.nan)
    # Preserve the source's message ordering for exact timestamp ties.
    return selected.drop_duplicates().sort_values(TIME, ascending=False, kind="stable")


def slope(elapsed_days: np.ndarray, readings: np.ndarray, weights: np.ndarray | None = None) -> float:
    if len(elapsed_days) < 2:
        return np.nan
    centered = elapsed_days - np.average(elapsed_days, weights=weights)
    weighted_centered = centered if weights is None else weights * centered
    denominator = np.dot(centered, weighted_centered)
    if denominator <= 1e-12:
        return np.nan
    return float(np.dot(weighted_centered, readings - np.average(readings, weights=weights)) / denominator)


def extract_features(
    rows: pd.DataFrame,
    horizon_hours: int,
    risk_threshold: float = DEFAULT_RISK_THRESHOLD,
) -> EventFeatures:
    eligible = eligible_rows(rows, horizon_hours)
    matrix = eligible[[RISK, *MEASUREMENTS]].to_numpy(dtype=float)
    days = eligible[TIME].to_numpy(dtype=float)
    valid_risk = np.isfinite(matrix[:, 0]) & (matrix[:, 0] <= 0)
    risk = matrix[valid_risk, 0]
    if len(risk) == 0:
        raise InsufficientHistory("No valid risk observation at or before the cutoff")
    risk_days = days[valid_risk]
    risk_elapsed = risk_days[0] - risk_days
    gaps = -np.diff(days) * 24
    changes = np.diff(risk)
    risk_gaps = np.diff(risk_elapsed)
    rates = np.divide(changes, risk_gaps, out=np.full_like(changes, np.nan), where=risk_gaps > 1e-6)
    time_weights = (np.r_[0., risk_gaps] + np.r_[risk_gaps, 0.]) / 2
    valid_rates = np.isfinite(rates)
    weights = np.exp2(risk_days[-1] - risk_days)
    recent = risk_days <= risk_days[-1] + 1.0
    covered_hours = (days[0] - days[-1]) * 24
    features = {
        "risk_latest": risk[-1],
        "risk_earliest": risk[0],
        "risk_min": risk.min(),
        "risk_max": risk.max(),
        "risk_mean": risk.mean(),
        "risk_median": np.median(risk),
        "risk_std": risk.std(),
        "risk_total_change": risk[-1] - risk[0],
        "risk_last_change": changes[-1] if len(changes) else np.nan,
        "risk_abs_change_mean": np.abs(changes).mean() if len(changes) else np.nan,
        "risk_slope_per_day": slope(risk_elapsed, risk),
        "risk_time_weighted_slope_per_day": (
            slope(risk_elapsed, risk, time_weights) if time_weights.sum() > 0 else np.nan
        ),
        "risk_recent_slope_per_day": slope(risk_elapsed[recent], risk[recent]),
        "risk_acceleration_per_day2": (
            slope((risk_elapsed[1:] + risk_elapsed[:-1])[valid_rates] / 2, rates[valid_rates])
            if valid_rates.any() else np.nan
        ),
        "risk_ew_mean": np.average(risk, weights=weights),
        "risk_recent_minus_history": (
            risk[recent].mean() - risk[~recent].mean() if (~recent).any() else np.nan
        ),
        "risk_threshold_crossings": np.count_nonzero(np.diff(risk >= risk_threshold)),
        "risk_fraction_above_threshold": np.mean(risk >= risk_threshold),
        "cdm_count": len(days),
        "cdm_span_hours": covered_hours,
        "cdm_observations_per_day": (len(days) - 1) * 24 / covered_hours if covered_hours else np.nan,
        "cdm_mean_gap_hours": gaps.mean() if len(gaps) else np.nan,
        "cdm_std_gap_hours": gaps.std() if len(gaps) else np.nan,
        "cdm_max_gap_hours": gaps.max() if len(gaps) else np.nan,
        "cdm_latest_gap_hours": gaps[-1] if len(gaps) else np.nan,
        "cdm_risk_freshness_hours": max(0.0, risk_days[-1] * 24 - horizon_hours),
        "cdm_latest_freshness_hours": max(0.0, days[-1] * 24 - horizon_hours),
        "risk_missing_fraction": 1 - valid_risk.mean(),
        "measurement_missing_fraction": 1 - np.isfinite(matrix[:, 1:]).mean(),
    }
    physical_series = {"miss_distance", "t_sigma_r", "c_sigma_r", "t_sigma_t", "c_sigma_t"}
    for index, column in enumerate(MEASUREMENTS, 1):
        series = matrix[:, index]
        valid = np.isfinite(series)
        clean = series[valid]
        features[f"{column}_latest"] = series[-1]
        features[f"{column}_missing_fraction"] = 1 - valid.mean()
        if column in physical_series:
            features[f"{column}_mean"] = clean.mean() if len(clean) else np.nan
            features[f"{column}_std"] = clean.std() if len(clean) else np.nan
            features[f"{column}_min"] = clean.min() if len(clean) else np.nan
            features[f"{column}_slope_per_day"] = slope(-days[valid], clean) if len(clean) else np.nan
    object_type = str(eligible[OBJECT_TYPE].iloc[-1]).upper()
    for name in ("DEBRIS", "PAYLOAD", "ROCKET BODY"):
        features[f"object_type_{name.lower().replace(' ', '_')}"] = float(object_type == name)
    features["object_type_other_or_missing"] = float(object_type not in ("DEBRIS", "PAYLOAD", "ROCKET BODY"))
    return EventFeatures({key: float(value) if np.isfinite(value) else np.nan
                          for key, value in features.items()}, eligible)


def probability(log10_risk: float) -> float:
    return 10.0 ** min(float(log10_risk), 0.0)
