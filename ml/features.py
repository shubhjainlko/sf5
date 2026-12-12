"""Leakage-guarded event-level feature engineering from pre-cutoff CDMs."""

from __future__ import annotations

import numpy as np
import pandas as pd

from ml.config import CUTOFF_DAYS

FEATURE_COLUMNS: tuple[str, ...] = (
    "cdm_count",
    "earliest_time_to_tca",
    "latest_time_to_tca",
    "observation_span_days",
    "last_risk",
    "first_risk",
    "max_risk",
    "min_risk",
    "mean_risk",
    "std_risk",
    "risk_delta",
    "risk_slope",
    "last_two_risk_delta",
    "last_miss_distance",
    "min_miss_distance",
    "miss_distance_delta",
    "last_relative_speed",
    "last_mahalanobis_distance",
    "min_mahalanobis_distance",
    "last_c_sigma_r",
    "last_c_sigma_t",
    "last_c_sigma_n",
    "last_t_sigma_r",
    "last_t_sigma_t",
    "last_t_sigma_n",
    "cov_volume_log10",
    "cov_shrinkage_ratio",
    "last_max_risk_estimate",
    "max_max_risk_estimate",
)

OPTIONAL_NUMERIC_DEFAULTS: dict[str, float] = {
    "c_sigma_r": 25.0,
    "c_sigma_t": 300.0,
    "c_sigma_n": 45.0,
    "t_sigma_r": 25.0,
    "t_sigma_t": 300.0,
    "t_sigma_n": 45.0,
    "max_risk_estimate": -12.0,
    "mahalanobis_distance": 5.0,
}
_OPTIONAL_NUMERIC_DEFAULTS = OPTIONAL_NUMERIC_DEFAULTS


def compute_default_max_risk_estimate(risk: float) -> float:
    """Compute fallback max_risk_estimate from log10(risk) matching synthetic CDM bounds."""
    return float(np.clip(float(risk) + 0.6, -30.0, -0.2))


def _safe_series(group: pd.DataFrame, col: str) -> np.ndarray:
    """Return float numpy array for a column, filling missing columns or NaNs safely."""
    if col not in group.columns:
        default = _OPTIONAL_NUMERIC_DEFAULTS.get(col, 0.0)
        return np.full(len(group), default, dtype=float)
    arr = pd.to_numeric(group[col], errors="coerce").to_numpy(dtype=float)
    if np.isnan(arr).all():
        default = _OPTIONAL_NUMERIC_DEFAULTS.get(col, 0.0)
        return np.full(len(group), default, dtype=float)
    if np.isnan(arr).any():
        median_val = float(np.nanmedian(arr))
        arr = np.where(np.isnan(arr), median_val, arr)
    return np.asarray(arr, dtype=np.float64)


def _compute_cov_volume_proxy(
    c_r: float,
    c_t: float,
    c_n: float,
    t_r: float,
    t_t: float,
    t_n: float,
) -> float:
    """Compute log10 proxy of combined 3D uncertainty ellipsoid volume."""
    combined_r = np.hypot(c_r, t_r)
    combined_t = np.hypot(c_t, t_t)
    combined_n = np.hypot(c_n, t_n)
    return float(np.log10(max(combined_r * combined_t * combined_n, 1.0)))


def _compute_risk_slope(tca_desc: np.ndarray, risk_vals: np.ndarray) -> float:
    """Compute linear slope of risk with respect to forward time (-time_to_tca)."""
    if len(tca_desc) < 2:
        return 0.0
    elapsed = tca_desc[0] - tca_desc
    span = float(elapsed[-1] - elapsed[0])
    if span <= 1e-6:
        return 0.0
    slope, _ = np.polyfit(elapsed, risk_vals, deg=1)
    return float(slope)


def build_event_features(
    truncated_df: pd.DataFrame,
    cutoff_days: float = CUTOFF_DAYS,
) -> pd.DataFrame:
    """Aggregate pre-cutoff CDM rows into one feature vector per event_id.

    Raises:
        ValueError: If any row violates the T-cutoff_days temporal boundary.
    """
    if truncated_df.empty:
        return pd.DataFrame(columns=["event_id", *FEATURE_COLUMNS])

    if (truncated_df["time_to_tca"] < cutoff_days).any():
        bad_min = float(truncated_df["time_to_tca"].min())
        raise ValueError(
            f"Temporal leakage detected: CDM time_to_tca={bad_min:.4f} < {cutoff_days:.4f}"
        )

    ordered = truncated_df.sort_values(["event_id", "time_to_tca"], ascending=[True, False])
    rows: list[dict[str, float | str]] = []

    for event_id, grp in ordered.groupby("event_id", sort=False):
        tca = grp["time_to_tca"].to_numpy(dtype=float)
        risk = grp["risk"].to_numpy(dtype=float)
        miss = grp["miss_distance"].to_numpy(dtype=float)
        rel_speed = grp["relative_speed"].to_numpy(dtype=float)

        c_r = _safe_series(grp, "c_sigma_r")
        c_t = _safe_series(grp, "c_sigma_t")
        c_n = _safe_series(grp, "c_sigma_n")
        t_r = _safe_series(grp, "t_sigma_r")
        t_t = _safe_series(grp, "t_sigma_t")
        t_n = _safe_series(grp, "t_sigma_n")
        mahal = _safe_series(grp, "mahalanobis_distance")
        default_max_risk = np.clip(risk + 0.6, -30.0, -0.2)
        if "max_risk_estimate" in grp.columns:
            raw_max_risk = pd.to_numeric(grp["max_risk_estimate"], errors="coerce").to_numpy(
                dtype=float
            )
            max_risk_est = np.where(np.isnan(raw_max_risk), default_max_risk, raw_max_risk)
        else:
            max_risk_est = default_max_risk

        first_cov_vol = _compute_cov_volume_proxy(
            c_r[0], c_t[0], c_n[0], t_r[0], t_t[0], t_n[0]
        )
        last_cov_vol = _compute_cov_volume_proxy(
            c_r[-1], c_t[-1], c_n[-1], t_r[-1], t_t[-1], t_n[-1]
        )

        last_two_delta = float(risk[-1] - risk[-2]) if len(risk) >= 2 else 0.0
        cov_shrinkage = float(10.0 ** np.clip(last_cov_vol - first_cov_vol, -6.0, 6.0))

        rows.append(
            {
                "event_id": str(event_id),
                "cdm_count": float(len(grp)),
                "earliest_time_to_tca": float(tca[0]),
                "latest_time_to_tca": float(tca[-1]),
                "observation_span_days": float(tca[0] - tca[-1]),
                "last_risk": float(risk[-1]),
                "first_risk": float(risk[0]),
                "max_risk": float(np.max(risk)),
                "min_risk": float(np.min(risk)),
                "mean_risk": float(np.mean(risk)),
                "std_risk": float(np.std(risk)) if len(risk) > 1 else 0.0,
                "risk_delta": float(risk[-1] - risk[0]),
                "risk_slope": _compute_risk_slope(tca, risk),
                "last_two_risk_delta": last_two_delta,
                "last_miss_distance": float(miss[-1]),
                "min_miss_distance": float(np.min(miss)),
                "miss_distance_delta": float(miss[-1] - miss[0]),
                "last_relative_speed": float(rel_speed[-1]),
                "last_mahalanobis_distance": float(mahal[-1]),
                "min_mahalanobis_distance": float(np.min(mahal)),
                "last_c_sigma_r": float(c_r[-1]),
                "last_c_sigma_t": float(c_t[-1]),
                "last_c_sigma_n": float(c_n[-1]),
                "last_t_sigma_r": float(t_r[-1]),
                "last_t_sigma_t": float(t_t[-1]),
                "last_t_sigma_n": float(t_n[-1]),
                "cov_volume_log10": last_cov_vol,
                "cov_shrinkage_ratio": cov_shrinkage,
                "last_max_risk_estimate": float(max_risk_est[-1]),
                "max_max_risk_estimate": float(np.max(max_risk_est)),
            }
        )

    result = pd.DataFrame.from_records(rows)
    return result[["event_id", *FEATURE_COLUMNS]]
