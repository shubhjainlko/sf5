"""Central configuration, operational thresholds, and dataset schema constants."""

from __future__ import annotations

from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
ARTIFACTS_DIR = ROOT_DIR / "ml" / "artifacts"

REAL_TRAIN_CSV = DATA_DIR / "train_data.csv"
SYNTHETIC_CSV = DATA_DIR / "synthetic_kelvins.csv"

# Operational temporal cutoff: 48 hours = 2.0 days before TCA.
CUTOFF_DAYS: float = 2.0
CUTOFF_HOURS: float = 48.0

# ESA Kelvins high-risk threshold: final log10(risk) >= -6.0 (1 in 1,000,000).
HIGH_RISK_LOG10_THRESHOLD: float = -6.0
ELEVATED_RISK_LOG10_THRESHOLD: float = -8.5

# Mission economics default: missed collision is 50x costlier than an unnecessary burn.
DEFAULT_FN_TO_FP_COST_RATIO: float = 50.0
MODEL_VERSION: str = "orbitguard-xgb-platt-lgbm-v2"

REQUIRED_CDM_COLUMNS: tuple[str, ...] = (
    "event_id",
    "time_to_tca",
    "risk",
    "miss_distance",
    "relative_speed",
)

OPTIONAL_CDM_COLUMNS: tuple[str, ...] = (
    "c_sigma_r",
    "c_sigma_t",
    "c_sigma_n",
    "t_sigma_r",
    "t_sigma_t",
    "t_sigma_n",
    "max_risk_estimate",
    "mahalanobis_distance",
)

ALL_CDM_COLUMNS: tuple[str, ...] = REQUIRED_CDM_COLUMNS + OPTIONAL_CDM_COLUMNS
