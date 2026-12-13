"""Deterministic demo preset selection and schema-valid fallback catalog."""

from __future__ import annotations

import logging
from functools import lru_cache
from pathlib import Path
from typing import TYPE_CHECKING, Any

import numpy as np
import pandas as pd

from ml.features import OBSERVATION_COLUMNS, RISK, TIME, extract_features, probability
from ml.inference import forecast_frame
from ml.stability import assess

if TYPE_CHECKING:
    from app.service import OrbitGuard

LOGGER = logging.getLogger(__name__)
ROOT = Path(__file__).resolve().parents[1]
RAW_ARCHIVE = ROOT / "data" / "raw" / "train_data.zip"

DEMO_SAFE_ID = "EVT-DEMO-SAFE"
DEMO_THREAT_ID = "EVT-DEMO-THREAT"
DEMO_FRAGILE_ID = "EVT-DEMO-FRAGILE"

SOURCE_HELD_OUT = "esa_kelvins_held_out"
SOURCE_DEMO_CATALOG = "synthetic_demo_catalog"

# Realistic schema-valid ESA-scale CDM sequences used only if the loaded bundle
# lacks a held-out match for one of the three demo profiles.
_SAFE_PRE_CDMS: list[dict[str, float | str]] = [
    {"time_to_tca": 6.45, "risk": -14.20, "miss_distance": 9800.0, "relative_speed": 11840.0, "max_risk_estimate": -13.10, "max_risk_scaling": 1.4, "t_sigma_r": 12.5, "t_sigma_t": 210.0, "t_sigma_n": 18.0, "c_sigma_r": 95.0, "c_sigma_t": 1450.0, "c_sigma_n": 115.0, "t_span": 2.4, "c_span": 2.4, "t_obs_used": 42.0, "c_obs_used": 28.0, "t_rcs_estimate": 1.8, "c_rcs_estimate": 0.4, "c_object_type": "DEBRIS"},
    {"time_to_tca": 5.30, "risk": -14.90, "miss_distance": 10200.0, "relative_speed": 11842.0, "max_risk_estimate": -13.80, "max_risk_scaling": 1.35, "t_sigma_r": 11.0, "t_sigma_t": 185.0, "t_sigma_n": 16.0, "c_sigma_r": 88.0, "c_sigma_t": 1320.0, "c_sigma_n": 108.0, "t_span": 2.5, "c_span": 2.5, "t_obs_used": 45.0, "c_obs_used": 31.0, "t_rcs_estimate": 1.8, "c_rcs_estimate": 0.4, "c_object_type": "DEBRIS"},
    {"time_to_tca": 4.25, "risk": -15.60, "miss_distance": 10750.0, "relative_speed": 11841.0, "max_risk_estimate": -14.40, "max_risk_scaling": 1.3, "t_sigma_r": 9.8, "t_sigma_t": 160.0, "t_sigma_n": 14.5, "c_sigma_r": 81.0, "c_sigma_t": 1180.0, "c_sigma_n": 99.0, "t_span": 2.6, "c_span": 2.6, "t_obs_used": 48.0, "c_obs_used": 34.0, "t_rcs_estimate": 1.8, "c_rcs_estimate": 0.4, "c_object_type": "DEBRIS"},
    {"time_to_tca": 3.35, "risk": -16.80, "miss_distance": 11240.0, "relative_speed": 11843.0, "max_risk_estimate": -15.40, "max_risk_scaling": 1.25, "t_sigma_r": 8.6, "t_sigma_t": 138.0, "t_sigma_n": 13.0, "c_sigma_r": 74.0, "c_sigma_t": 1050.0, "c_sigma_n": 92.0, "t_span": 2.7, "c_span": 2.7, "t_obs_used": 51.0, "c_obs_used": 37.0, "t_rcs_estimate": 1.8, "c_rcs_estimate": 0.4, "c_object_type": "DEBRIS"},
    {"time_to_tca": 2.65, "risk": -17.90, "miss_distance": 11680.0, "relative_speed": 11842.0, "max_risk_estimate": -16.50, "max_risk_scaling": 1.2, "t_sigma_r": 7.9, "t_sigma_t": 118.0, "t_sigma_n": 11.8, "c_sigma_r": 69.0, "c_sigma_t": 940.0, "c_sigma_n": 85.0, "t_span": 2.8, "c_span": 2.8, "t_obs_used": 54.0, "c_obs_used": 40.0, "t_rcs_estimate": 1.8, "c_rcs_estimate": 0.4, "c_object_type": "DEBRIS"},
    {"time_to_tca": 2.08, "risk": -18.85, "miss_distance": 12150.0, "relative_speed": 11844.0, "max_risk_estimate": -17.20, "max_risk_scaling": 1.15, "t_sigma_r": 7.2, "t_sigma_t": 102.0, "t_sigma_n": 10.5, "c_sigma_r": 63.0, "c_sigma_t": 840.0, "c_sigma_n": 79.0, "t_span": 2.9, "c_span": 2.9, "t_obs_used": 58.0, "c_obs_used": 44.0, "t_rcs_estimate": 1.8, "c_rcs_estimate": 0.4, "c_object_type": "DEBRIS"},
]
_SAFE_POST_CDMS: list[dict[str, float]] = [
    {"time_to_tca": 1.22, "risk": -19.40, "miss_distance": 12480.0, "relative_speed": 11844.0},
    {"time_to_tca": 0.34, "risk": -19.95, "miss_distance": 12720.0, "relative_speed": 11844.0},
]

# Calibrated rising trajectory derived from ESA conjunction geometry (latest < -6.0,
# strong pre-48h escalation, 6/6 FIRM stability, escalating past -6.0 after T-48h).
_THREAT_COMMON: dict[str, float | str] = {
    "relative_speed": 14942.0,
    "max_risk_scaling": 0.0187979006675688,
    "t_sigma_r": 3.2941599839716345,
    "t_sigma_t": 133.85981473168115,
    "t_sigma_n": 3.808212178962721,
    "c_sigma_r": 460.68210297340624,
    "c_sigma_t": 67220.13835153867,
    "c_sigma_n": 189.2153799245717,
    "t_ct_r": -0.114421304171595,
    "t_cn_r": -0.1009336878051764,
    "c_ct_r": 0.1301862326962886,
    "c_cn_r": -0.9289715347861018,
    "t_span": 5.1,
    "c_span": 2.0,
    "t_obs_used": 3134.0,
    "c_obs_used": 18.0,
    "t_rcs_estimate": 2.8169,
    "c_rcs_estimate": 0.0132,
    "c_object_type": "DEBRIS",
}
_THREAT_PRE_CDMS: list[dict[str, float | str]] = [
    {**_THREAT_COMMON, "time_to_tca": 6.10, "risk": -7.60, "miss_distance": 520.0, "max_risk_estimate": -6.70},
    {**_THREAT_COMMON, "time_to_tca": 5.10, "risk": -7.00, "miss_distance": 410.0, "max_risk_estimate": -6.10},
    {**_THREAT_COMMON, "time_to_tca": 4.20, "risk": -6.50, "miss_distance": 310.0, "max_risk_estimate": -5.60},
    {**_THREAT_COMMON, "time_to_tca": 3.25, "risk": -6.12, "miss_distance": 210.0, "max_risk_estimate": -5.22},
    {**_THREAT_COMMON, "time_to_tca": 2.75, "risk": -6.08, "miss_distance": 165.0, "max_risk_estimate": -5.18},
    {**_THREAT_COMMON, "time_to_tca": 2.32, "risk": -6.04, "miss_distance": 125.0, "max_risk_estimate": -5.14},
    {**_THREAT_COMMON, "time_to_tca": 2.03, "risk": -6.02, "miss_distance": 95.0, "max_risk_estimate": -5.12},
]
_THREAT_POST_CDMS: list[dict[str, float]] = [
    {"time_to_tca": 1.38, "risk": -5.24, "miss_distance": 62.0, "relative_speed": 14122.0},
    {"time_to_tca": 0.72, "risk": -4.65, "miss_distance": 41.0, "relative_speed": 14123.0},
    {"time_to_tca": 0.24, "risk": -4.12, "miss_distance": 26.0, "relative_speed": 14124.0},
]

_FRAGILE_COMMON: dict[str, float | str] = {
    "relative_speed": 13450.0,
    "max_risk_scaling": 2.2,
    "t_sigma_r": 9.5,
    "t_sigma_t": 115.0,
    "t_sigma_n": 14.0,
    "c_sigma_r": 88.0,
    "c_sigma_t": 1250.0,
    "c_sigma_n": 94.0,
    "t_ct_r": -0.22,
    "t_cn_r": 0.08,
    "c_ct_r": -0.31,
    "c_cn_r": 0.14,
    "t_span": 2.1,
    "c_span": 1.9,
    "t_obs_used": 34.0,
    "c_obs_used": 21.0,
    "t_rcs_estimate": 1.4,
    "c_rcs_estimate": 0.19,
    "c_object_type": "DEBRIS",
}
_FRAGILE_PRE_CDMS: list[dict[str, float | str]] = [
    {**_FRAGILE_COMMON, "time_to_tca": 5.80, "risk": -7.45, "miss_distance": 910.0, "max_risk_estimate": -6.40},
    {**_FRAGILE_COMMON, "time_to_tca": 4.95, "risk": -7.10, "miss_distance": 760.0, "max_risk_estimate": -6.05},
    {**_FRAGILE_COMMON, "time_to_tca": 4.10, "risk": -6.82, "miss_distance": 620.0, "max_risk_estimate": -5.85},
    {**_FRAGILE_COMMON, "time_to_tca": 3.20, "risk": -6.58, "miss_distance": 510.0, "max_risk_estimate": -5.60},
    {**_FRAGILE_COMMON, "time_to_tca": 2.68, "risk": -6.34, "miss_distance": 420.0, "max_risk_estimate": -5.42},
    {**_FRAGILE_COMMON, "time_to_tca": 2.12, "risk": -6.20, "miss_distance": 360.0, "max_risk_estimate": -5.28},
]
_FRAGILE_POST_CDMS: list[dict[str, float]] = [
    {"time_to_tca": 1.15, "risk": -7.40, "miss_distance": 590.0, "relative_speed": 13451.0},
    {"time_to_tca": 0.31, "risk": -11.48, "miss_distance": 980.0, "relative_speed": 13452.0},
]


def _frame_from_cdms(rows: list[dict[str, float | str]]) -> pd.DataFrame:
    df = pd.DataFrame(rows)
    for col in OBSERVATION_COLUMNS:
        if col not in df.columns:
            df[col] = np.nan
    return df.reindex(columns=OBSERVATION_COLUMNS)


def _format_post_rows(df: pd.DataFrame) -> list[dict[str, float | None]]:
    ordered = df.loc[df[TIME].lt(2.0)].sort_values(TIME, ascending=False, kind="stable")
    items: list[dict[str, float | None]] = []
    for row in ordered.itertuples(index=False):
        risk_val = float(row.risk) if pd.notna(row.risk) and np.isfinite(row.risk) and row.risk <= 0 else None
        miss_val = float(row.miss_distance) if pd.notna(row.miss_distance) and np.isfinite(row.miss_distance) else None
        speed_val = float(row.relative_speed) if pd.notna(row.relative_speed) and np.isfinite(row.relative_speed) else None
        items.append({
            "time_to_tca_hours": float(row.time_to_tca * 24.0),
            "risk_log10": risk_val,
            "risk_probability": probability(risk_val) if risk_val is not None else None,
            "miss_distance_m": miss_val,
            "relative_speed_mps": speed_val,
        })
    return items


@lru_cache(maxsize=1)
def _raw_post_cutoff_counts() -> dict[str, int]:
    if not RAW_ARCHIVE.is_file():
        return {}
    try:
        df = pd.read_csv(RAW_ARCHIVE, usecols=["event_id", TIME])
    except Exception:
        LOGGER.warning("Could not read post-cutoff counts from %s", RAW_ARCHIVE)
        return {}
    post = df.loc[pd.to_numeric(df[TIME], errors="coerce").lt(2.0)]
    counts = post.groupby(post["event_id"].astype(str)).size()
    return {str(k): int(v) for k, v in counts.items()}


@lru_cache(maxsize=1)
def _raw_post_cutoff_table() -> pd.DataFrame | None:
    if not RAW_ARCHIVE.is_file():
        return None
    try:
        df = pd.read_csv(
            RAW_ARCHIVE,
            usecols=["event_id", TIME, RISK, "miss_distance", "relative_speed"],
        )
    except Exception:
        LOGGER.warning("Could not read post-cutoff trajectories from %s", RAW_ARCHIVE)
        return None
    df = df.loc[pd.to_numeric(df[TIME], errors="coerce").lt(2.0)].copy()
    df["event_id"] = df["event_id"].astype(str)
    return df


def post_cutoff_cdms_for_event(
    event_id: str,
    demo_post_cutoff: dict[str, list[dict[str, float | None]]],
) -> list[dict[str, float | None]]:
    if event_id in demo_post_cutoff:
        return demo_post_cutoff[event_id]
    table = _raw_post_cutoff_table()
    if table is None:
        return []
    subset = table.loc[table["event_id"].eq(event_id)]
    if subset.empty:
        return []
    return _format_post_rows(subset)


def _stability_rules(service: OrbitGuard) -> dict[str, Any]:
    model = service.model(48)
    metrics = service.stability_metrics or {}
    replay = metrics.get("frozen_v1_replay", {}).get("48", {})
    rules = metrics.get("review_rules", {}).get("48") if replay.get("model_version") == model["version"] else None
    if rules is None and replay.get("model_version") == model.get("regression_model_version"):
        rules = metrics.get("review_rules", {}).get("48")
    if rules is None:
        rules = {
            "agreement_threshold": 0.80,
            "width_threshold_log10": 4.0,
            "source": "Canonical Phase 1 stability rules",
        }
    return rules


def _post_count_for(event_id: str, outcome: dict[str, Any], raw_counts: dict[str, int]) -> int:
    if event_id in raw_counts:
        return raw_counts[event_id]
    # When raw ESA ZIP is absent (unit test fixtures), a final CDM < 48h proves post-cutoff history.
    return 2 if float(outcome.get("final_time_to_tca_hours", 48.0)) < 48.0 else 0


def _index_entry_for_demo(service: OrbitGuard, event_id: str, rows: pd.DataFrame) -> dict[str, Any]:
    model = service.model(48)
    threshold = model["risk_threshold"]
    days = rows[TIME].to_numpy(dtype=float)
    risks = rows[RISK].to_numpy(dtype=float)
    eligible = days >= 2.0
    valid = np.flatnonzero(eligible & np.isfinite(risks) & (risks <= 0))
    latest = valid[-1]
    feats = extract_features(rows, 48, threshold).values
    frame = pd.DataFrame([feats], columns=model["features"], dtype=float)
    score = float(forecast_frame(model, frame).score[0])
    return {
        "event_id": event_id,
        "eligible_cdm_count": int(eligible.sum()),
        "latest_observed_risk_log10": float(risks[latest]),
        "latest_observed_risk_probability": probability(float(risks[latest])),
        "latest_observation_time_to_tca_hours": float(days[latest] * 24.0),
        "latest_risk_elevated": bool(risks[latest] >= threshold),
        "priority_rank": None,
        "priority_score": score,
    }


def resolve_demo_presets(service: OrbitGuard) -> dict[str, Any]:
    """Select 3 deterministic demo events or inject clean fallback fixtures."""
    bundle = service.ready()
    catalog: dict[str, pd.DataFrame] = bundle["catalog"]
    outcomes: dict[str, dict[str, Any]] = bundle["outcomes"]
    index48: dict[str, dict[str, Any]] = service.index.get(48, {})
    model = service.model(48)
    rules = _stability_rules(service)
    raw_counts = _raw_post_cutoff_counts()

    low_cands: list[tuple[tuple[Any, ...], str]] = []
    rising_cands: list[tuple[tuple[Any, ...], str]] = []
    fragile_cands: list[tuple[tuple[Any, ...], str]] = []

    for eid, item in index48.items():
        if eid not in outcomes or eid not in catalog:
            continue
        pre_count = int(item["eligible_cdm_count"])
        post_count = _post_count_for(eid, outcomes[eid], raw_counts)
        if post_count < 2:
            continue
        p = item.get("priority_score")
        if p is None or not np.isfinite(p):
            continue
        p_val = float(p)
        latest = float(item["latest_observed_risk_log10"])
        final_r = float(outcomes[eid]["final_risk_log10"])

        if pre_count >= 5 and p_val < 0.005 and latest < -6.0 and final_r < -6.0:
            # Prefer non-floor risks with rich pre-48h history, then deterministic ID sort
            low_cands.append(((-(1 if latest >= -20.0 else 0), -pre_count, p_val, eid), eid))
        if pre_count >= 4 and latest < -6.0 and p_val >= 0.15 and final_r >= -6.0:
            rising_cands.append(((-p_val, -pre_count, eid), eid))
        if pre_count >= 4 and 0.018 <= p_val <= 0.075:
            fragile_cands.append(((-pre_count, abs(p_val - 0.0476), eid), eid))

    low_cands.sort(key=lambda x: x[0])
    rising_cands.sort(key=lambda x: x[0])
    fragile_cands.sort(key=lambda x: x[0])

    selected: dict[str, str | None] = {"low_risk": None, "rising_risk": None, "fragile": None}
    sources: dict[str, str] = {}

    for _, eid in low_cands[:25]:
        stab = assess(model, eid, catalog[eid], rules)
        if stab.get("stability_label") == "FIRM" and not stab.get("review_flag", stab["human_review_required"]):
            selected["low_risk"] = eid
            sources["low_risk"] = SOURCE_HELD_OUT
            break

    for _, eid in rising_cands[:25]:
        stab = assess(model, eid, catalog[eid], rules)
        if stab.get("stability_label") == "FIRM" and not stab.get("review_flag", stab["human_review_required"]):
            selected["rising_risk"] = eid
            sources["rising_risk"] = SOURCE_HELD_OUT
            break

    # Prefer lowest stability agreement (FRAGILE/BORDERLINE) with mid-range flip probability and demoted confidence
    fragile_matches: list[tuple[tuple[int, float, float, int, str], str]] = []
    for _, eid in fragile_cands[:60]:
        stab = assess(model, eid, catalog[eid], rules)
        if stab.get("review_flag", stab["human_review_required"]) and stab["observation_stability"] is not None:
            p_val = float(index48[eid]["priority_score"])
            pre_count = int(index48[eid]["eligible_cdm_count"])
            demoted_rank = 0 if stab.get("confidence_demoted") else 1
            fragile_matches.append((
                (demoted_rank, float(stab["observation_stability"]), abs(p_val - 0.0476), -pre_count, eid),
                eid,
            ))
    if fragile_matches:
        fragile_matches.sort(key=lambda x: x[0])
        selected["fragile"] = fragile_matches[0][1]
        sources["fragile"] = SOURCE_HELD_OUT

    demo_catalog: dict[str, pd.DataFrame] = {}
    demo_outcomes: dict[str, dict[str, Any]] = {}
    demo_post_cutoff: dict[str, list[dict[str, float | None]]] = {}
    demo_index: dict[str, dict[str, Any]] = {}

    fallbacks = [
        (
            "low_risk",
            DEMO_SAFE_ID,
            _SAFE_PRE_CDMS,
            _SAFE_POST_CDMS,
            {"final_risk_log10": -19.95, "final_time_to_tca_hours": 0.34 * 24.0, "dangerous": False},
        ),
        (
            "rising_risk",
            DEMO_THREAT_ID,
            _THREAT_PRE_CDMS,
            _THREAT_POST_CDMS,
            {"final_risk_log10": -4.12, "final_time_to_tca_hours": 0.24 * 24.0, "dangerous": True},
        ),
        (
            "fragile",
            DEMO_FRAGILE_ID,
            _FRAGILE_PRE_CDMS,
            _FRAGILE_POST_CDMS,
            {"final_risk_log10": -11.48, "final_time_to_tca_hours": 0.31 * 24.0, "dangerous": False},
        ),
    ]

    for key, demo_id, pre_rows, post_rows, out_meta in fallbacks:
        if selected[key] is None:
            pre_df = _frame_from_cdms(pre_rows)
            post_df = pd.DataFrame(post_rows)
            demo_catalog[demo_id] = pre_df
            demo_outcomes[demo_id] = {"event_id": demo_id, **out_meta}
            demo_post_cutoff[demo_id] = _format_post_rows(post_df)
            demo_index[demo_id] = _index_entry_for_demo(service, demo_id, pre_df)
            selected[key] = demo_id
            sources[key] = SOURCE_DEMO_CATALOG

    return {
        "presets": {
            "low_risk": str(selected["low_risk"]),
            "rising_risk": str(selected["rising_risk"]),
            "fragile": str(selected["fragile"]),
        },
        "sources": sources,
        "demo_catalog": demo_catalog,
        "demo_outcomes": demo_outcomes,
        "demo_post_cutoff": demo_post_cutoff,
        "demo_index": demo_index,
    }
