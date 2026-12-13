"""ESA Kelvins ingestion, auditable event labels and event-disjoint splits."""

from __future__ import annotations

from hashlib import file_digest, sha256
from pathlib import Path
from urllib.request import Request, urlopen
from zipfile import BadZipFile, ZipFile
import os
import tempfile
import time

import joblib
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split

from ml import features
from ml.features import HORIZONS, OBSERVATION_COLUMNS, RISK, TIME, InsufficientHistory

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
PROCESSED = ROOT / "data" / "processed"
SEED = 42
ESA_DATA = "https://kelvins.esa.int/collision-avoidance-challenge/data/"
ZENODO = "https://doi.org/10.5281/zenodo.4463683"
ZENODO_MD5 = "d19dc8875229f2f6893253c38adddc87"
TRAIN_PATH = "/media/public/competitions/collision-avoidance-challenge/train_data.zip"
EXPECTED_SHAPE = (162634, 103)
EXPECTED_EVENTS = 13154


def digest(path: Path, algorithm: str = "sha256") -> str:
    with path.open("rb") as source:
        return file_digest(source, algorithm).hexdigest()


def download_train() -> Path:
    RAW.mkdir(parents=True, exist_ok=True)
    output = RAW / "train_data.zip"
    if output.exists():
        return output
    errors = []
    for host in ("https://kelvins.esa.int", "https://live.kelvins.esa.int"):
        temporary = output.with_suffix(".part")
        try:
            request = Request(host + TRAIN_PATH, headers={"User-Agent": "OrbitGuard research downloader/1"})
            with urlopen(request, timeout=90) as response, temporary.open("wb") as target:
                for chunk in iter(lambda: response.read(1024 * 1024), b""):
                    target.write(chunk)
            with ZipFile(temporary) as archive:
                corrupt = archive.testzip()
                if corrupt or len(archive.namelist()) == 0:
                    raise ValueError(f"Corrupt ESA ZIP member: {corrupt}")
            temporary.replace(output)
            return output
        except (OSError, ValueError, BadZipFile) as error:
            errors.append(f"{host}: {error}")
        finally:
            temporary.unlink(missing_ok=True)
    raise RuntimeError("Official Kelvins download failed. " + " | ".join(errors))


def load_training(path: Path) -> pd.DataFrame:
    if path.suffix.lower() == ".csv":
        cdm = pd.read_csv(path)
    else:
        with ZipFile(path) as archive:
            if path.name == "esa_4463683.zip" and digest(path, "md5") != ZENODO_MD5:
                raise ValueError("Zenodo archive differs from the published MD5")
            direct = [name for name in archive.namelist() if name.split("/")[-1] == "train_data.csv"]
            nested = [name for name in archive.namelist() if name.split("/")[-1] == "train_data.zip"]
            if len(direct) == 1:
                with archive.open(direct[0]) as source:
                    cdm = pd.read_csv(source)
            elif len(nested) == 1:
                with archive.open(nested[0]) as source, ZipFile(source) as train_zip:
                    with train_zip.open("train_data.csv") as csv:
                        cdm = pd.read_csv(csv)
            else:
                raise ValueError("Expected one train_data.csv or train_data.zip in the archive")

    required = {"event_id", TIME, RISK}
    if not required.issubset(cdm.columns):
        raise ValueError(f"Missing required ESA columns: {sorted(required - set(cdm.columns))}")
    if cdm.shape != EXPECTED_SHAPE or cdm.event_id.nunique() != EXPECTED_EVENTS:
        raise ValueError(f"Unexpected ESA training dimensions: {cdm.shape}; {cdm.event_id.nunique()} events")
    if not pd.api.types.is_integer_dtype(cdm.event_id) or cdm.event_id.isna().any():
        raise ValueError("ESA event_id must be a non-null integer")
    for name in (TIME, RISK):
        if not pd.api.types.is_numeric_dtype(cdm[name]):
            raise ValueError(f"ESA {name} must be numeric")
    return cdm


def make_labels(cdm: pd.DataFrame, risk_threshold: float) -> pd.DataFrame:
    # The last CDM in an exact time tie is the last row in the source file.
    final = (cdm.loc[np.isfinite(cdm[TIME]), ["event_id", TIME, RISK]]
             .sort_values(TIME, kind="stable", ascending=False)
             .drop_duplicates("event_id", keep="last")
             .set_index("event_id")
             .rename(columns={TIME: "final_time_to_tca_days", RISK: "final_risk_log10"}))
    final = final.loc[np.isfinite(final.final_risk_log10) & final.final_risk_log10.le(0)].copy()
    final["dangerous"] = final.final_risk_log10.ge(risk_threshold)
    return final.sort_index()


def quantiles(values: pd.Series) -> dict[str, float]:
    return {str(key): float(value) for key, value in values.quantile([0, .25, .5, .75, 1]).items()
            if np.isfinite(value)}


def audit_dataset(cdm: pd.DataFrame, labels: pd.DataFrame, path: Path, checksum: str,
                  risk_threshold: float) -> dict:
    history_sizes = cdm.groupby("event_id").size()
    valid_input = np.isfinite(cdm[RISK]) & cdm[RISK].le(0)
    ordered = cdm.sort_values(["event_id", TIME], ascending=[True, False])
    gap_hours = ordered.groupby("event_id")[TIME].diff().dropna().mul(-24)
    coverage = {}
    for horizon in HORIZONS:
        eligible_ids = pd.Index(cdm.loc[valid_input & cdm[TIME].ge(horizon / 24), "event_id"].unique())
        eligible_labels = labels.loc[labels.index.intersection(eligible_ids)]
        high = int(eligible_labels.dangerous.sum())
        coverage[str(horizon)] = {
            "events_with_eligible_risk": len(eligible_ids),
            "events_with_final_target": len(eligible_labels),
            "high_risk": high,
            "low_risk": len(eligible_labels) - high,
            "low_to_high_ratio": (len(eligible_labels) - high) / high if high else None,
            "final_message_after_cutoff": int(eligible_labels.final_time_to_tca_days.lt(horizon / 24).sum()),
        }
    esa_eligible = 0
    if not cdm.empty and TIME in cdm.columns:
        t_bounds = cdm.groupby("event_id")[TIME].agg(["min", "max"])
        esa_eligible = int(((t_bounds["max"] >= 2.0) & (t_bounds["min"] < 1.0)).sum())
    is_authentic_esa = (len(cdm), len(history_sizes), len(cdm.columns)) == (162634, 13154, 103)
    dataset_label = "ESA Kelvins Zenodo 4463683" if is_authentic_esa else "Synthetic Kelvins Fixture"
    return {
        "dataset_label": dataset_label,
        "is_synthetic": not is_authentic_esa,
        "events_total": len(history_sizes),
        "eligible_events_total": esa_eligible,
        "source": ESA_DATA,
        "archive_catalog": ZENODO,
        "license": "CC BY 4.0",
        "archive_name": path.name,
        "archive_size_bytes": path.stat().st_size,
        "sha256": checksum,
        "records": len(cdm),
        "events": len(history_sizes),
        "column_count": len(cdm.columns),
        "columns": {name: {"dtype": str(cdm[name].dtype), "missing": int(cdm[name].isna().sum())}
                    for name in cdm.columns},
        "exact_duplicate_records": int(cdm.duplicated().sum()),
        "extra_rows_sharing_event_and_tca": int(cdm.duplicated(["event_id", TIME]).sum()),
        "messages_per_event": quantiles(history_sizes),
        "mean_messages_per_event": float(history_sizes.mean()),
        "consecutive_message_gap_hours": quantiles(gap_hours),
        "time_to_tca_days": quantiles(cdm[TIME]),
        "recorded_risk_log10": quantiles(cdm[RISK]),
        "final_targets": len(labels),
        "final_high_risk": int(labels.dangerous.sum()),
        "final_low_risk": int((~labels.dangerous).sum()),
        "risk_threshold_log10": risk_threshold,
        "eligibility": coverage,
        "absolute_timestamp_available": False,
        "event_id": "Anonymized event key, excluded from training and temporal ordering",
        "time_unit": "Days from CDM creation to TCA; actual receipt timestamps are unavailable",
        "risk_unit": "Base-10 log of recorded probability",
        "official_split": "Hand-selected and enriched for danger; official test inputs are cutoff-censored",
        "leakage_controls": "Explicit observed-field allowlist; event_id, mission_id and final fields excluded",
        "orbital_state": "RTN relative components and covariance descriptors; no absolute object ephemeris",
        "used_cdm_columns": [name for name in OBSERVATION_COLUMNS if name in cdm.columns],
        "missing_optional_cdm_columns": [name for name in features.MEASUREMENTS if name not in cdm.columns],
    }


def split_events(labels: pd.DataFrame) -> dict[str, np.ndarray]:
    """Freeze a common split across horizons, based on the 48-hour eligible population."""
    event_ids = labels.index.to_numpy()
    train_ids, remaining = train_test_split(event_ids, train_size=.55, random_state=SEED,
                                            stratify=labels.dangerous)
    if len(remaining) < 6:
        raise ValueError("Insufficient labeled events for validation, calibration and test")
    validation, remaining = train_test_split(
        remaining, train_size=1 / 3, random_state=SEED + 1,
        stratify=labels.loc[remaining, "dangerous"])
    calibration, test = train_test_split(
        remaining, test_size=.5, random_state=SEED + 2,
        stratify=labels.loc[remaining, "dangerous"])
    return {"train": np.sort(train_ids), "validation": np.sort(validation),
            "calibration": np.sort(calibration), "test": np.sort(test)}


def save_joblib(value: object, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as temporary:
        path = Path(temporary.name)
    try:
        joblib.dump(value, path, compress=3)
        for attempt in range(8):
            try:
                os.replace(path, destination)
                break
            except PermissionError:
                if attempt == 7:
                    raise
                time.sleep(0.25 * (attempt + 1))
    finally:
        path.unlink(missing_ok=True)


def prepare_features(cdm: pd.DataFrame, labels: pd.DataFrame, horizon: int,
                     risk_threshold: float, source_checksum: str) -> pd.DataFrame:
    signature = sha256(Path(features.__file__).read_bytes()).hexdigest()[:12]
    cache = PROCESSED / f"features_{source_checksum[:12]}_{signature}_{horizon}h_{risk_threshold:g}.joblib"
    if cache.exists():
        return joblib.load(cache)
    allowed = [name for name in OBSERVATION_COLUMNS if name in cdm.columns]
    seen = cdm.loc[cdm.event_id.isin(labels.index) & cdm[TIME].ge(horizon / 24),
                   ["event_id", *allowed]]
    result = {}
    for event, rows in seen.groupby("event_id", sort=True):
        try:
            result[event] = features.extract_features(rows, horizon, risk_threshold).values
        except InsufficientHistory:
            continue
    frame = pd.DataFrame.from_dict(result, orient="index", dtype=float)
    frame.index.name = "event_id"
    save_joblib(frame, cache)
    return frame
