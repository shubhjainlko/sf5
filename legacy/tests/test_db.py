"""Tests for the Kepler-adapted SQLAlchemy database layer."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import pytest
from sqlalchemy import text as sql_text
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateIndex

from db.models import AuditLogORM, CDMObservationORM
from db.repository import (
    compute_pre_cutoff_data_hash,
    create_audit_log,
    create_db_engine,
    get_database_backend,
    get_dataset_source_from_db,
    init_db,
    list_audit_logs,
    load_cdms_from_db,
    normalize_database_url,
    resolve_database_url,
    sync_dataset_to_db,
    upsert_event_predictions,
)
from ml.config import OPTIONAL_CDM_COLUMNS
from ml.data_loader import extract_event_targets, truncate_at_cutoff
from ml.features import compute_default_max_risk_estimate


def test_db_ingestion_and_query_roundtrip(tmp_path: Path) -> None:
    db_file = tmp_path / "test_orbitguard.db"
    engine = create_db_engine(f"sqlite:///{db_file.as_posix()}")
    assert get_database_backend(engine) == "sqlite"

    raw_df = pd.DataFrame(
        [
            {
                "event_id": "EVT-DB-1",
                "time_to_tca": 5.0,
                "risk": -8.1,
                "miss_distance": 510.0,
                "relative_speed": 10200.0,
            },
            {
                "event_id": "EVT-DB-1",
                "time_to_tca": 2.4,
                "risk": -6.7,
                "miss_distance": 260.0,
                "relative_speed": 10210.0,
            },
            {
                "event_id": "EVT-DB-1",
                "time_to_tca": 0.6,
                "risk": -4.2,
                "miss_distance": 75.0,
                "relative_speed": 10215.0,
            },
        ]
    )
    targets_df = extract_event_targets(raw_df)
    inserted_events = sync_dataset_to_db(engine, raw_df, "test:unit", targets_df=targets_df)

    assert inserted_events == 1
    assert get_dataset_source_from_db(engine) == "test:unit"

    loaded = load_cdms_from_db(engine, event_id="EVT-DB-1")
    assert len(loaded) == 3
    assert loaded["time_to_tca"].tolist() == [5.0, 2.4, 0.6]

    upsert_event_predictions(
        engine,
        [
            {
                "event_id": "EVT-DB-1",
                "manoeuvre_probability": 0.88,
                "predicted_final_log10_risk": -4.6,
                "decision": "MANOEUVRE",
                "risk_tier": "HIGH",
                "stability_status": "FIRM",
                "stability_score": 1.0,
                "threshold_used": 0.44,
            }
        ],
    )

    pre_only, _ = truncate_at_cutoff(raw_df)
    hash_from_raw = compute_pre_cutoff_data_hash(pre_only)
    hash_from_loaded, _ = truncate_at_cutoff(loaded)
    assert hash_from_raw == compute_pre_cutoff_data_hash(hash_from_loaded)
    assert len(hash_from_raw) == 64

    created = create_audit_log(
        engine,
        event_id="EVT-DB-1",
        action="OVERRIDE",
        recommended_decision="SAFE",
        final_decision="MANOEUVRE",
        manoeuvre_probability=0.015,
        predicted_final_log10_risk=-5.8,
        decision_threshold=0.0196,
        cost_ratio=50.0,
        model_version="orbitguard-xgb-platt-lgbm-v2",
        data_hash=hash_from_raw,
        operator_note="Manual delta-V precautionary burn",
    )
    assert created["action"] == "OVERRIDE"
    assert created["final_decision"] == "MANOEUVRE"

    logs = list_audit_logs(engine)
    assert len(logs) == 1
    assert logs[0]["data_hash"] == hash_from_raw


def test_database_url_normalization_and_dotenv_autoload(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert (
        normalize_database_url("postgres://user:pw@localhost:5432/orbitguard")
        == "postgresql://user:pw@localhost:5432/orbitguard"
    )
    assert (
        resolve_database_url("postgres://user:pw@localhost:5432/orbitguard")
        == "postgresql://user:pw@localhost:5432/orbitguard"
    )

    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    resolved_default = resolve_database_url()
    assert resolved_default.startswith("sqlite:///")

    (tmp_path / ".env").write_text(
        "DATABASE_URL=postgres://dotenv_user:pw@db.example:5432/orbitguard\n",
        encoding="utf-8",
    )
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert (
        resolve_database_url() == "postgresql://dotenv_user:pw@db.example:5432/orbitguard"
    )


def test_ddl_indexes_and_operator_note_aligned(tmp_path: Path) -> None:
    db_file = tmp_path / "ddl_check.db"
    engine = create_db_engine(f"sqlite:///{db_file.as_posix()}")
    init_db(engine)

    with engine.connect() as conn:
        rows = conn.execute(
            sql_text(
                "SELECT name, sql FROM sqlite_master "
                "WHERE type = 'index' AND sql IS NOT NULL"
            )
        ).fetchall()
    index_sql = {str(name): str(ddl) for name, ddl in rows}
    assert "ix_cdm_event_tca" in index_sql
    assert "time_to_tca DESC" in index_sql["ix_cdm_event_tca"]
    assert "ix_audit_created_at" in index_sql
    assert "created_at DESC" in index_sql["ix_audit_created_at"]

    pg_cdm_idx = str(
        CreateIndex(next(iter(CDMObservationORM.__table__.indexes))).compile(
            dialect=postgresql.dialect()
        )
    )
    pg_audit_idx = str(
        CreateIndex(next(iter(AuditLogORM.__table__.indexes))).compile(
            dialect=postgresql.dialect()
        )
    )
    assert "time_to_tca DESC" in pg_cdm_idx
    assert "created_at DESC" in pg_audit_idx

    schema_sql = Path("db/schema.sql").read_text(encoding="utf-8")
    assert "ix_cdm_event_tca" in schema_sql
    assert "ix_audit_created_at" in schema_sql
    assert "operator_note VARCHAR(512)" in schema_sql


def test_13_column_audit_hash_and_max_risk_default_parity(tmp_path: Path) -> None:
    db_file = tmp_path / "hash_parity.db"
    engine = create_db_engine(f"sqlite:///{db_file.as_posix()}")

    base_df = pd.DataFrame(
        [
            {
                "event_id": "EVT-HASH-1",
                "time_to_tca": 5.0,
                "risk": -8.1,
                "miss_distance": 510.0,
                "relative_speed": 10200.0,
                "c_sigma_r": 20.0,
                "c_sigma_t": 250.0,
                "c_sigma_n": 40.0,
                "t_sigma_r": 18.0,
                "t_sigma_t": 210.0,
                "t_sigma_n": 35.0,
                "max_risk_estimate": np.nan,
                "mahalanobis_distance": 4.2,
            },
            {
                "event_id": "EVT-HASH-1",
                "time_to_tca": 2.4,
                "risk": -6.7,
                "miss_distance": 260.0,
                "relative_speed": 10210.0,
                "c_sigma_r": 15.0,
                "c_sigma_t": 190.0,
                "c_sigma_n": 30.0,
                "t_sigma_r": 14.0,
                "t_sigma_t": 165.0,
                "t_sigma_n": 25.0,
                "max_risk_estimate": -6.1,
                "mahalanobis_distance": 2.9,
            },
            {
                "event_id": "EVT-HASH-1",
                "time_to_tca": 0.5,
                "risk": -4.0,
                "miss_distance": 70.0,
                "relative_speed": 10215.0,
                "c_sigma_r": 10.0,
                "c_sigma_t": 120.0,
                "c_sigma_n": 18.0,
                "t_sigma_r": 9.0,
                "t_sigma_t": 110.0,
                "t_sigma_n": 16.0,
                "max_risk_estimate": -3.4,
                "mahalanobis_distance": 1.1,
            },
        ]
    )
    targets_df = extract_event_targets(base_df)
    sync_dataset_to_db(engine, base_df, "test:hash13", targets_df=targets_df)

    loaded = load_cdms_from_db(engine, event_id="EVT-HASH-1")
    assert loaded.loc[0, "max_risk_estimate"] == compute_default_max_risk_estimate(-8.1)

    pre_raw, _ = truncate_at_cutoff(base_df)
    pre_loaded, _ = truncate_at_cutoff(loaded)
    base_hash = compute_pre_cutoff_data_hash(pre_raw)
    assert base_hash == compute_pre_cutoff_data_hash(pre_loaded)

    for col in OPTIONAL_CDM_COLUMNS:
        mutated = pre_raw.copy()
        current_val = float(mutated.loc[0, col]) if pd.notna(mutated.loc[0, col]) else -7.5
        mutated.loc[0, col] = current_val + 0.5
        mutated_hash = compute_pre_cutoff_data_hash(mutated)
        assert mutated_hash != base_hash, f"Hash did not change when mutating {col}"

        audit = create_audit_log(
            engine,
            event_id="EVT-HASH-1",
            action="APPROVE",
            recommended_decision="MANOEUVRE",
            final_decision="MANOEUVRE",
            manoeuvre_probability=0.5,
            predicted_final_log10_risk=-5.5,
            decision_threshold=0.0196,
            cost_ratio=50.0,
            model_version="orbitguard-xgb-platt-lgbm-v2",
            data_hash=mutated_hash,
            operator_note=f"Mutated {col}",
        )
        assert audit["data_hash"] == mutated_hash
        assert audit["data_hash"] != base_hash
