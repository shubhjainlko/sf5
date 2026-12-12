"""Versioned identity of the observations available to a forecast."""

from hashlib import sha256
import json
from pathlib import Path

import pandas as pd

from ml import features
from ml.features import OBJECT_TYPE, OBSERVATION_COLUMNS, eligible_rows

NORMALIZATION_VERSION = "orbitguard-cdm-v1"
FEATURE_PIPELINE_VERSION = f"sha256:{sha256(Path(features.__file__).read_bytes()).hexdigest()}"


def observation_provenance(rows: pd.DataFrame, horizon: int, raw_file_sha256: str | None = None) -> dict:
    eligible = eligible_rows(rows, horizon)
    normalized = []
    for row in eligible.itertuples(index=False, name=None):
        normalized.append([
            None if pd.isna(value) else str(value) if column == OBJECT_TYPE else float(value or 0.0)
            for column, value in zip(OBSERVATION_COLUMNS, row)
        ])
    wire = json.dumps([NORMALIZATION_VERSION, OBSERVATION_COLUMNS, normalized],
                      ensure_ascii=True, allow_nan=False, separators=(",", ":"))
    return {"raw_file_sha256": raw_file_sha256, "eligible_observations_sha256": sha256(wire.encode("ascii")).hexdigest(),
            "normalization_version": NORMALIZATION_VERSION, "feature_pipeline_version": FEATURE_PIPELINE_VERSION}
