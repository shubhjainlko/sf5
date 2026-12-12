"""Leakage-proof CDM data loading, T-48h truncation, target extraction, and event splitting."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedShuffleSplit

from ml.config import (
    CUTOFF_DAYS,
    HIGH_RISK_LOG10_THRESHOLD,
    REAL_TRAIN_CSV,
    REQUIRED_CDM_COLUMNS,
    SYNTHETIC_CSV,
)
from ml.synthetic_data import generate_synthetic_kelvins


@dataclass(frozen=True)
class EventSplits:
    """Disjoint event_id arrays for train, validation, and test evaluation."""

    train_ids: np.ndarray
    val_ids: np.ndarray
    test_ids: np.ndarray


@dataclass(frozen=True)
class EventSplits4Way:
    """Disjoint event_id arrays for train, early-stopping, Platt calibration, and test."""

    train_ids: np.ndarray
    early_stop_ids: np.ndarray
    cal_ids: np.ndarray
    test_ids: np.ndarray


def validate_cdm_schema(df: pd.DataFrame) -> pd.DataFrame:
    """Validate required columns, coerce numeric types, and drop rows with missing core values."""
    missing = [col for col in REQUIRED_CDM_COLUMNS if col not in df.columns]
    if missing:
        raise ValueError(f"Missing required CDM columns: {missing}")

    cleaned = df.copy()
    for col in ("time_to_tca", "risk", "miss_distance", "relative_speed"):
        cleaned[col] = pd.to_numeric(cleaned[col], errors="coerce")

    cleaned = cleaned.dropna(subset=list(REQUIRED_CDM_COLUMNS)).copy()
    cleaned["event_id"] = cleaned["event_id"].astype(str)
    return cleaned


def subset_events_stratified(
    df: pd.DataFrame,
    max_events: int,
    seed: int = 42,
) -> pd.DataFrame:
    """Return all CDM rows for a stratified subset of `max_events` unique event_ids."""
    if max_events < 1:
        raise ValueError("max_events must be >= 1.")

    targets = extract_event_targets(df)
    total_events = len(targets)
    if total_events <= max_events:
        return df.copy()

    event_ids = targets["event_id"].astype(str).to_numpy()
    labels = targets["target_high_risk"].to_numpy()
    unique_labels, counts = np.unique(labels, return_counts=True)

    if len(unique_labels) >= 2 and int(counts.min()) >= 2 and max_events >= len(unique_labels):
        sss = StratifiedShuffleSplit(n_splits=1, train_size=max_events, random_state=seed)
        selected_idx, _ = next(sss.split(event_ids, labels))
        chosen_ids = set(event_ids[selected_idx])
    else:
        rng = np.random.default_rng(seed)
        selected_idx = rng.choice(total_events, size=max_events, replace=False)
        chosen_ids = set(event_ids[selected_idx])

    return df[df["event_id"].astype(str).isin(chosen_ids)].copy()


def compute_file_sha256(file_path: Path) -> str:
    """Compute lowercase hexadecimal SHA-256 digest of a file."""
    digest = hashlib.sha256()
    with file_path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def resolve_dataset_csv_path(csv_path: Path | None = None) -> tuple[Path, str]:
    """Resolve the active CDM dataset CSV path and source label prefix."""
    if csv_path is not None:
        return csv_path, f"custom:{csv_path.name}"
    if REAL_TRAIN_CSV.exists():
        return REAL_TRAIN_CSV, f"esa_kelvins:{REAL_TRAIN_CSV.name}"
    if not SYNTHETIC_CSV.exists():
        generate_synthetic_kelvins(output_path=SYNTHETIC_CSV)
    return SYNTHETIC_CSV, f"synthetic:{SYNTHETIC_CSV.name}"


def load_cdm_dataset_with_provenance(
    csv_path: Path | None = None,
    max_events: int | None = None,
    seed: int = 42,
) -> tuple[pd.DataFrame, str, str]:
    """Load and validate CDM dataset along with source description and CSV SHA-256."""
    resolved_path, source = resolve_dataset_csv_path(csv_path=csv_path)
    dataset_sha256 = compute_file_sha256(resolved_path)
    raw = pd.read_csv(resolved_path)

    cleaned = validate_cdm_schema(raw)
    if max_events is not None:
        cleaned = subset_events_stratified(cleaned, max_events=max_events, seed=seed)
        source = f"{source}:subset_{int(cleaned['event_id'].nunique())}"
    return cleaned, source, dataset_sha256


def load_cdm_dataset(
    csv_path: Path | None = None,
    max_events: int | None = None,
    seed: int = 42,
) -> tuple[pd.DataFrame, str]:
    """Load real ESA Kelvins train_data.csv if available, else generate/load synthetic CSV.

    Returns:
        Tuple of (validated DataFrame, source description string).
    """
    cleaned, source, _ = load_cdm_dataset_with_provenance(
        csv_path=csv_path,
        max_events=max_events,
        seed=seed,
    )
    return cleaned, source


def truncate_at_cutoff(
    df: pd.DataFrame,
    cutoff_days: float = CUTOFF_DAYS,
) -> tuple[pd.DataFrame, int]:
    """Enforce strict T-48h temporal discipline by dropping all CDMs with time_to_tca < cutoff_days.

    Args:
        df: Raw CDM DataFrame.
        cutoff_days: Minimum days before TCA allowed (default 2.0 days = 48h).

    Returns:
        Tuple of (truncated DataFrame, count of dropped post-cutoff rows).
    """
    mask = df["time_to_tca"] >= cutoff_days
    dropped_rows = int((~mask).sum())
    truncated = df.loc[mask].copy()
    return truncated, dropped_rows


def extract_event_targets(
    df: pd.DataFrame,
    high_risk_threshold: float = HIGH_RISK_LOG10_THRESHOLD,
) -> pd.DataFrame:
    """Extract ground-truth outcome from each event's final CDM (minimum time_to_tca).

    Note: Target extraction uses the full event history and must NEVER be passed
    into feature engineering.
    """
    ordered = df.sort_values(["event_id", "time_to_tca"], ascending=[True, True])
    final_rows = ordered.groupby("event_id", as_index=False).first()
    return pd.DataFrame(
        {
            "event_id": final_rows["event_id"].astype(str),
            "final_time_to_tca": final_rows["time_to_tca"].astype(float),
            "final_risk": final_rows["risk"].astype(float),
            "target_high_risk": (final_rows["risk"] >= high_risk_threshold).astype(int),
        }
    )


def split_event_ids(
    targets_df: pd.DataFrame,
    val_fraction: float = 0.15,
    test_fraction: float = 0.15,
    seed: int = 42,
) -> EventSplits:
    """Split unique event_ids into stratified train/val/test sets with zero overlap."""
    if val_fraction + test_fraction >= 1.0:
        raise ValueError("val_fraction + test_fraction must be < 1.0")

    event_ids = targets_df["event_id"].to_numpy()
    labels = targets_df["target_high_risk"].to_numpy()

    # First hold out test set
    sss_test = StratifiedShuffleSplit(n_splits=1, test_size=test_fraction, random_state=seed)
    train_val_idx, test_idx = next(sss_test.split(event_ids, labels))

    train_val_ids = event_ids[train_val_idx]
    train_val_labels = labels[train_val_idx]
    test_ids = event_ids[test_idx]

    relative_val = val_fraction / (1.0 - test_fraction)
    sss_val = StratifiedShuffleSplit(n_splits=1, test_size=relative_val, random_state=seed + 1)
    train_sub_idx, val_sub_idx = next(sss_val.split(train_val_ids, train_val_labels))

    return EventSplits(
        train_ids=train_val_ids[train_sub_idx],
        val_ids=train_val_ids[val_sub_idx],
        test_ids=test_ids,
    )


def split_event_ids_four_way(
    targets_df: pd.DataFrame,
    early_stop_fraction: float = 0.10,
    cal_fraction: float = 0.15,
    test_fraction: float = 0.15,
    seed: int = 42,
) -> EventSplits4Way:
    """Split unique event_ids into 4 disjoint stratified sets: train / early_stop / cal / test."""
    if early_stop_fraction + cal_fraction + test_fraction >= 1.0:
        raise ValueError("Validation + calibration + test fractions must sum to < 1.0")

    event_ids = targets_df["event_id"].to_numpy()
    labels = targets_df["target_high_risk"].to_numpy()

    sss_test = StratifiedShuffleSplit(n_splits=1, test_size=test_fraction, random_state=seed)
    rem_idx, test_idx = next(sss_test.split(event_ids, labels))
    rem_ids, rem_labels = event_ids[rem_idx], labels[rem_idx]
    test_ids = event_ids[test_idx]

    rel_cal = cal_fraction / (1.0 - test_fraction)
    sss_cal = StratifiedShuffleSplit(n_splits=1, test_size=rel_cal, random_state=seed + 1)
    rem2_idx, cal_idx = next(sss_cal.split(rem_ids, rem_labels))
    rem2_ids, rem2_labels = rem_ids[rem2_idx], rem_labels[rem2_idx]
    cal_ids = rem_ids[cal_idx]

    rel_es = early_stop_fraction / (1.0 - test_fraction - cal_fraction)
    sss_es = StratifiedShuffleSplit(n_splits=1, test_size=rel_es, random_state=seed + 2)
    train_idx, es_idx = next(sss_es.split(rem2_ids, rem2_labels))

    return EventSplits4Way(
        train_ids=rem2_ids[train_idx],
        early_stop_ids=rem2_ids[es_idx],
        cal_ids=cal_ids,
        test_ids=test_ids,
    )
