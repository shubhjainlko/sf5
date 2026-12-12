"""Database engine, ingestion, and query repository for OrbitGuard AI."""

from __future__ import annotations

import hashlib
import json
import math
import os
from datetime import UTC, datetime
from typing import Any

import pandas as pd
from sqlalchemy import Engine, create_engine, delete, event, func, select
from sqlalchemy.orm import Session

from db.models import AuditLogORM, Base, CDMObservationORM, ConjunctionEventORM, EventPredictionORM
from ml.config import ALL_CDM_COLUMNS, CUTOFF_DAYS, DATA_DIR, OPTIONAL_CDM_COLUMNS
from ml.features import OPTIONAL_NUMERIC_DEFAULTS, compute_default_max_risk_estimate

DEFAULT_SQLITE_PATH = DATA_DIR / "orbitguard.db"


def _load_dotenv_safe() -> None:
    """Auto-load .env environment variables safely without failing when absent."""
    try:
        from dotenv import find_dotenv, load_dotenv

        env_path = find_dotenv(usecwd=True)
        if env_path:
            load_dotenv(dotenv_path=env_path)
        else:
            load_dotenv()
    except (ImportError, OSError):
        return


def normalize_database_url(database_url: str) -> str:
    """Normalize legacy postgres:// URLs to SQLAlchemy 2.0 postgresql://."""
    cleaned = database_url.strip()
    if cleaned.startswith("postgres://"):
        return "postgresql://" + cleaned[len("postgres://") :]
    return cleaned


def resolve_database_url(database_url: str | None = None) -> str:
    """Resolve DATABASE_URL from argument/env/.env, defaulting to local SQLite file."""
    _load_dotenv_safe()
    explicit = (database_url or "").strip()
    raw = explicit or os.environ.get("DATABASE_URL", "").strip()
    if raw:
        return normalize_database_url(raw)
    DEFAULT_SQLITE_PATH.parent.mkdir(parents=True, exist_ok=True)
    return f"sqlite:///{DEFAULT_SQLITE_PATH.as_posix()}"


def get_database_backend(engine: Engine) -> str:
    """Return normalized dialect name ('postgresql' or 'sqlite')."""
    name = engine.dialect.name.lower()
    if "postgres" in name:
        return "postgresql"
    return name


def create_db_engine(database_url: str | None = None) -> Engine:
    """Create SQLAlchemy engine with SQLite FK pragma support when applicable."""
    url = resolve_database_url(database_url)
    connect_args: dict[str, Any] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False

    engine = create_engine(url, future=True, connect_args=connect_args)
    if url.startswith("sqlite"):

        @event.listens_for(engine, "connect")
        def _enable_sqlite_fk(dbapi_conn: Any, _record: Any) -> None:
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return engine


def init_db(engine: Engine) -> None:
    """Create all Kepler-adapted conjunction tables if missing."""
    Base.metadata.create_all(engine)


_OPTIONAL_CDM_DEFAULTS: dict[str, float] = dict(OPTIONAL_NUMERIC_DEFAULTS)


def _normalize_cdm_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Normalize all 13 canonical CDM columns with ml.features-aligned optional fallbacks."""
    risk_series = pd.to_numeric(df["risk"], errors="coerce").astype(float)
    norm_df = pd.DataFrame(
        {
            "event_id": df["event_id"].astype(str),
            "time_to_tca": pd.to_numeric(df["time_to_tca"], errors="coerce").astype(float),
            "risk": risk_series,
            "miss_distance": pd.to_numeric(df["miss_distance"], errors="coerce").astype(float),
            "relative_speed": pd.to_numeric(df["relative_speed"], errors="coerce").astype(float),
        },
        index=df.index,
    )
    for col in OPTIONAL_CDM_COLUMNS:
        if col == "max_risk_estimate":
            if col in df.columns:
                parsed = pd.to_numeric(df[col], errors="coerce").astype(float)
                na_mask = parsed.isna()
                if na_mask.any():
                    parsed = parsed.copy()
                    parsed.loc[na_mask] = [
                        compute_default_max_risk_estimate(float(r))
                        for r in risk_series.loc[na_mask]
                    ]
                norm_df[col] = parsed.astype(float)
            else:
                norm_df[col] = pd.Series(
                    [compute_default_max_risk_estimate(float(r)) for r in risk_series],
                    index=df.index,
                    dtype=float,
                )
        else:
            default = float(_OPTIONAL_CDM_DEFAULTS[col])
            if col in df.columns:
                norm_df[col] = (
                    pd.to_numeric(df[col], errors="coerce").fillna(default).astype(float)
                )
            else:
                norm_df[col] = default
    return norm_df


def sync_dataset_to_db(
    engine: Engine,
    raw_df: pd.DataFrame,
    dataset_source: str,
    targets_df: pd.DataFrame | None = None,
    force_refresh: bool = False,
) -> int:
    """Persist conjunction events and CDM rows idempotently, auto-refreshing on dataset changes."""
    init_db(engine)
    expected_events = int(raw_df["event_id"].nunique())
    expected_cdms = int(len(raw_df))

    with Session(engine) as session:
        existing_events = session.scalar(select(func.count()).select_from(ConjunctionEventORM)) or 0
        existing_cdms = session.scalar(select(func.count()).select_from(CDMObservationORM)) or 0
        existing_src = session.scalar(select(ConjunctionEventORM.dataset_source).limit(1))
        up_to_date = (
            existing_events == expected_events
            and existing_cdms == expected_cdms
            and existing_src == dataset_source
        )
        if up_to_date and not force_refresh:
            return int(existing_events)

        if existing_events > 0 or existing_cdms > 0:
            session.execute(delete(EventPredictionORM))
            session.execute(delete(CDMObservationORM))
            session.execute(delete(ConjunctionEventORM))
            session.commit()

        target_lookup: dict[str, tuple[float, int]] = {}
        if targets_df is not None and not targets_df.empty:
            for eid, fr, tc in zip(
                targets_df["event_id"].astype(str),
                targets_df["final_risk"].astype(float),
                targets_df["target_high_risk"].astype(int),
                strict=True,
            ):
                target_lookup[eid] = (fr, tc)

        event_rows: list[dict[str, Any]] = []
        for event_id, grp in raw_df.groupby("event_id", sort=False):
            eid = str(event_id)
            pre_count = int((grp["time_to_tca"] >= CUTOFF_DAYS).sum())
            final_risk, target_cls = target_lookup.get(eid, (None, None))
            event_rows.append(
                {
                    "event_id": eid,
                    "dataset_source": dataset_source,
                    "total_cdms": int(len(grp)),
                    "pre_cutoff_cdms": pre_count,
                    "final_risk": final_risk,
                    "target_high_risk": target_cls,
                }
            )

        session.bulk_insert_mappings(ConjunctionEventORM, event_rows)

        norm_df = _normalize_cdm_columns(raw_df)

        cdm_records = norm_df.to_dict(orient="records")
        chunk_size = 10000
        for start in range(0, len(cdm_records), chunk_size):
            session.bulk_insert_mappings(CDMObservationORM, cdm_records[start : start + chunk_size])

        session.commit()
        return len(event_rows)


def upsert_event_predictions(
    engine: Engine,
    prediction_rows: list[dict[str, Any]],
) -> None:
    """Replace persisted T-48h predictions with the latest model outputs."""
    if not prediction_rows:
        return
    with Session(engine) as session:
        session.execute(delete(EventPredictionORM))
        session.bulk_insert_mappings(EventPredictionORM, prediction_rows)
        session.commit()


def load_cdms_from_db(engine: Engine, event_id: str | None = None) -> pd.DataFrame:
    """Load CDM observations from database into a Kelvins-schema DataFrame."""
    stmt = select(
        CDMObservationORM.event_id,
        CDMObservationORM.time_to_tca,
        CDMObservationORM.risk,
        CDMObservationORM.miss_distance,
        CDMObservationORM.relative_speed,
        CDMObservationORM.c_sigma_r,
        CDMObservationORM.c_sigma_t,
        CDMObservationORM.c_sigma_n,
        CDMObservationORM.t_sigma_r,
        CDMObservationORM.t_sigma_t,
        CDMObservationORM.t_sigma_n,
        CDMObservationORM.max_risk_estimate,
        CDMObservationORM.mahalanobis_distance,
    )
    if event_id is not None:
        stmt = stmt.where(CDMObservationORM.event_id == event_id)
    stmt = stmt.order_by(CDMObservationORM.event_id, CDMObservationORM.time_to_tca.desc())

    with Session(engine) as session:
        rows = session.execute(stmt).mappings().all()
    if not rows:
        return pd.DataFrame()
    df = pd.DataFrame.from_records([dict(r) for r in rows])
    return _normalize_cdm_columns(df)


def get_dataset_source_from_db(engine: Engine) -> str:
    """Return stored dataset_source label from conjunction_events."""
    with Session(engine) as session:
        src = session.scalar(select(ConjunctionEventORM.dataset_source).limit(1))
    return str(src) if src else "unknown"


def _canonical_round(val: float) -> float:
    num = float(val)
    if not math.isfinite(num):
        return 0.0
    rounded = round(num, 6)
    return 0.0 if rounded == 0.0 else rounded


def compute_pre_cutoff_data_hash(pre_cutoff_df: pd.DataFrame) -> str:
    """Compute deterministic SHA-256 hash over all 13 canonical pre-48h CDM columns."""
    if pre_cutoff_df.empty:
        return hashlib.sha256(b"[]").hexdigest()
    normalized = _normalize_cdm_columns(pre_cutoff_df)
    ordered = normalized.sort_values(
        ["event_id", "time_to_tca"], ascending=[True, False], kind="mergesort"
    )
    numeric_cols = ALL_CDM_COLUMNS[1:]
    payload = [
        {
            "event_id": str(row["event_id"]),
            **{col: _canonical_round(float(row[col])) for col in numeric_cols},
        }
        for _, row in ordered.iterrows()
    ]
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def create_audit_log(
    engine: Engine,
    *,
    event_id: str,
    action: str,
    recommended_decision: str,
    final_decision: str,
    manoeuvre_probability: float,
    predicted_final_log10_risk: float,
    decision_threshold: float,
    cost_ratio: float,
    model_version: str,
    data_hash: str,
    operator_note: str = "",
) -> dict[str, Any]:
    """Persist an operator Approve or Override action in audit_logs."""
    init_db(engine)
    entry = AuditLogORM(
        event_id=event_id,
        action=action,
        recommended_decision=recommended_decision,
        final_decision=final_decision,
        manoeuvre_probability=float(manoeuvre_probability),
        predicted_final_log10_risk=float(predicted_final_log10_risk),
        decision_threshold=float(decision_threshold),
        cost_ratio=float(cost_ratio),
        model_version=model_version,
        data_hash=data_hash,
        operator_note=operator_note[:500],
        created_at=datetime.now(UTC),
    )
    with Session(engine) as session:
        session.add(entry)
        session.commit()
        session.refresh(entry)
        return {
            "id": int(entry.id),
            "event_id": entry.event_id,
            "action": entry.action,
            "recommended_decision": entry.recommended_decision,
            "final_decision": entry.final_decision,
            "manoeuvre_probability": float(entry.manoeuvre_probability),
            "predicted_final_log10_risk": float(entry.predicted_final_log10_risk),
            "decision_threshold": float(entry.decision_threshold),
            "cost_ratio": float(entry.cost_ratio),
            "model_version": entry.model_version,
            "data_hash": entry.data_hash,
            "operator_note": entry.operator_note,
            "created_at": entry.created_at.isoformat(),
        }


def list_audit_logs(engine: Engine, limit: int = 100) -> list[dict[str, Any]]:
    """Return newest-first persisted operator decision audit logs."""
    init_db(engine)
    stmt = select(AuditLogORM).order_by(AuditLogORM.id.desc()).limit(limit)
    with Session(engine) as session:
        rows = session.scalars(stmt).all()
        return [
            {
                "id": int(r.id),
                "event_id": r.event_id,
                "action": r.action,
                "recommended_decision": r.recommended_decision,
                "final_decision": r.final_decision,
                "manoeuvre_probability": float(r.manoeuvre_probability),
                "predicted_final_log10_risk": float(r.predicted_final_log10_risk),
                "decision_threshold": float(r.decision_threshold),
                "cost_ratio": float(r.cost_ratio),
                "model_version": r.model_version,
                "data_hash": r.data_hash,
                "operator_note": r.operator_note,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ]
