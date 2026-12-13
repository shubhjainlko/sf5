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
    "t_span", "c_span", "t_actual_od_span", "c_actual_od_span",
    "t_obs_available", "c_obs_available", "t_obs_used", "c_obs_used",
    "t_rcs_estimate", "c_rcs_estimate", "F10", "AP",
)
COVARIANCE_ANOMALY_LIMITS = {
    "t_sigma_r_latest": 20.0,
    "c_sigma_r_latest": 1000.0,
    "t_sigma_t_latest": 2000.0,
    "c_sigma_t_latest": 100000.0,
    "t_sigma_n_latest": 10.0,
    "c_sigma_n_latest": 450.0,
}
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
        "risk_last2_change": risk[-1] - risk[-2] if len(risk) >= 2 else np.nan,
        "max_single_jump": np.max(np.abs(changes)) if len(changes) else np.nan,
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

    # Cutoff-safe NASA CARA probability dilution & OD quality descriptors
    max_risk_est = features["max_risk_estimate_latest"]
    max_risk_scale = features["max_risk_scaling_latest"]
    features["max_risk_estimate"] = max_risk_est
    features["max_risk_scaling"] = max_risk_scale
    features["dilution_gap"] = (
        max_risk_est - risk[-1] if np.isfinite(max_risk_est) else np.nan
    )
    features["c_rcs_missing"] = float(not np.isfinite(features["c_rcs_estimate_latest"]))
    cov_anomaly = any(
        np.isfinite(features.get(col, np.nan)) and features[col] > limit
        for col, limit in COVARIANCE_ANOMALY_LIMITS.items()
    )
    features["covariance_anomaly_flag"] = float(cov_anomaly)

    return EventFeatures({key: float(value) if np.isfinite(value) else np.nan
                          for key, value in features.items()}, eligible)


def assess_telemetry_quality(event_features: dict[str, float], review_flag: bool = False) -> dict[str, str]:
    """Derive pre-cutoff OD and probability-dilution telemetry status purely from EventFeatures."""
    cdm_count = float(event_features.get("cdm_count", 0.0))
    cov_anomaly = bool(float(event_features.get("covariance_anomaly_flag", 0.0) or 0.0) >= 0.5)
    risk_latest = float(event_features.get("risk_latest", np.nan))
    max_risk_est = float(event_features.get("max_risk_estimate", np.nan))
    max_risk_scale = float(event_features.get("max_risk_scaling", np.nan))
    dilution_gap = float(event_features.get("dilution_gap", np.nan))

    sparse_od = (cdm_count < 3.0) or cov_anomaly
    dilution_watch = (
        np.isfinite(risk_latest)
        and risk_latest < DEFAULT_RISK_THRESHOLD
        and (
            (np.isfinite(max_risk_est) and max_risk_est >= -5.5)
            or (np.isfinite(max_risk_scale) and max_risk_scale >= 50.0 and np.isfinite(dilution_gap) and dilution_gap >= 1.0)
        )
    )

    if sparse_od:
        status = "SPARSE_OD"
        if cdm_count < 3.0 and cov_anomaly:
            note = "Fewer than 3 pre-48h CDMs and covariance uncertainty exceeds operational bounds."
        elif cdm_count < 3.0:
            note = "Fewer than 3 pre-48h CDMs available before T-48h cutoff; orbit determination history is sparse."
        else:
            note = "Latest pre-48h RTN covariance sigma exceeds anomaly threshold; tracking uncertainty may be inflated."
    elif dilution_watch:
        status = "DILUTION_WATCH"
        note = (
            "Latest pre-48h Pc is below -6.0 while PcMax / scaling indicates potential probability dilution."
        )
    else:
        status = "ROBUST"
        note = "Adequate pre-48h CDM cadence with nominal covariance and no probability-dilution divergence."

    evidence_issue = status != "ROBUST"
    if evidence_issue and review_flag:
        deferral_reason = "BOTH"
    elif evidence_issue:
        deferral_reason = "EVIDENCE_INSUFFICIENCY"
    elif review_flag:
        deferral_reason = "DECISION_FRAGILITY"
    else:
        deferral_reason = "NONE"

    return {
        "status": status,
        "deferral_reason": deferral_reason,
        "note": note,
    }


def probability(log10_risk: float) -> float:
    return 10.0 ** min(float(log10_risk), 0.0)
