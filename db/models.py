"""SQLAlchemy 2.0 ORM models compatible with PostgreSQL and SQLite."""

from __future__ import annotations

from datetime import UTC, datetime

from sqlalchemy import DateTime, Float, ForeignKey, Index, Integer, String, desc, func, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    """Declarative base for Kepler-adapted conjunction storage."""


class ConjunctionEventORM(Base):
    """Event-level conjunction metadata and retrospective outcome."""

    __tablename__ = "conjunction_events"

    event_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    dataset_source: Mapped[str] = mapped_column(String(128), nullable=False)
    total_cdms: Mapped[int] = mapped_column(Integer, nullable=False)
    pre_cutoff_cdms: Mapped[int] = mapped_column(Integer, nullable=False)
    final_risk: Mapped[float | None] = mapped_column(Float, nullable=True)
    target_high_risk: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
        nullable=False,
    )


class CDMObservationORM(Base):
    """Individual Conjunction Data Message (CDM) row linked to a conjunction event."""

    __tablename__ = "cdm_observations"
    __table_args__ = (Index("ix_cdm_event_tca", "event_id", desc("time_to_tca")),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("conjunction_events.event_id", ondelete="CASCADE"),
        nullable=False,
    )
    time_to_tca: Mapped[float] = mapped_column(Float, nullable=False)
    risk: Mapped[float] = mapped_column(Float, nullable=False)
    miss_distance: Mapped[float] = mapped_column(Float, nullable=False)
    relative_speed: Mapped[float] = mapped_column(Float, nullable=False)
    c_sigma_r: Mapped[float] = mapped_column(
        Float, default=25.0, server_default=text("25.0"), nullable=False
    )
    c_sigma_t: Mapped[float] = mapped_column(
        Float, default=300.0, server_default=text("300.0"), nullable=False
    )
    c_sigma_n: Mapped[float] = mapped_column(
        Float, default=45.0, server_default=text("45.0"), nullable=False
    )
    t_sigma_r: Mapped[float] = mapped_column(
        Float, default=25.0, server_default=text("25.0"), nullable=False
    )
    t_sigma_t: Mapped[float] = mapped_column(
        Float, default=300.0, server_default=text("300.0"), nullable=False
    )
    t_sigma_n: Mapped[float] = mapped_column(
        Float, default=45.0, server_default=text("45.0"), nullable=False
    )
    max_risk_estimate: Mapped[float] = mapped_column(
        Float, default=-12.0, server_default=text("-12.0"), nullable=False
    )
    mahalanobis_distance: Mapped[float] = mapped_column(
        Float, default=5.0, server_default=text("5.0"), nullable=False
    )


class EventPredictionORM(Base):
    """Persisted T-48h model prediction and stability verdict per event."""

    __tablename__ = "event_predictions"

    event_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("conjunction_events.event_id", ondelete="CASCADE"),
        primary_key=True,
    )
    manoeuvre_probability: Mapped[float] = mapped_column(Float, nullable=False)
    predicted_final_log10_risk: Mapped[float] = mapped_column(Float, nullable=False)
    decision: Mapped[str] = mapped_column(String(16), nullable=False)
    risk_tier: Mapped[str] = mapped_column(String(16), nullable=False)
    stability_status: Mapped[str] = mapped_column(
        String(16), default="FIRM", server_default="FIRM", nullable=False
    )
    stability_score: Mapped[float] = mapped_column(
        Float, default=1.0, server_default=text("1.0"), nullable=False
    )
    threshold_used: Mapped[float] = mapped_column(Float, nullable=False)
    evaluated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
        nullable=False,
    )


class AuditLogORM(Base):
    """Tamper-evident operator Approve/Override decision log with model version and data hash."""

    __tablename__ = "audit_logs"
    __table_args__ = (Index("ix_audit_created_at", desc("created_at")),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("conjunction_events.event_id", ondelete="CASCADE"),
        nullable=False,
    )
    action: Mapped[str] = mapped_column(String(16), nullable=False)
    recommended_decision: Mapped[str] = mapped_column(String(16), nullable=False)
    final_decision: Mapped[str] = mapped_column(String(16), nullable=False)
    manoeuvre_probability: Mapped[float] = mapped_column(Float, nullable=False)
    predicted_final_log10_risk: Mapped[float] = mapped_column(Float, nullable=False)
    decision_threshold: Mapped[float] = mapped_column(Float, nullable=False)
    cost_ratio: Mapped[float] = mapped_column(Float, nullable=False)
    model_version: Mapped[str] = mapped_column(String(64), nullable=False)
    data_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    operator_note: Mapped[str] = mapped_column(
        String(512), default="", server_default="", nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
        nullable=False,
    )
