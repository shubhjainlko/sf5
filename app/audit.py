"""SQLite persistence for served decisions."""

from contextlib import closing
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3


class AuditDecisionConflict(ValueError):
    """The persisted operator decision differs from the current request."""


class DecisionAudit:
    def __init__(self, database: Path):
        self.path = database
        database.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(database, timeout=5)) as conn, conn:
            conn.execute("PRAGMA journal_mode = WAL")
            conn.execute("""
                CREATE TABLE IF NOT EXISTS decision_audit (
                    id INTEGER PRIMARY KEY,
                    event_id TEXT NOT NULL,
                    model_version TEXT NOT NULL,
                    cutoff_hours INTEGER NOT NULL,
                    predicted_at_utc TEXT NOT NULL,
                    predicted_final_risk REAL NOT NULL,
                    dangerous_event_probability REAL NOT NULL,
                    recommendation_confidence REAL,
                    physical_risk_threshold REAL NOT NULL,
                    decision_threshold REAL NOT NULL,
                    recommendation TEXT NOT NULL,
                    quality_warnings TEXT NOT NULL,
                    human_review_required INTEGER NOT NULL,
                    source TEXT NOT NULL,
                    miss_cost REAL NOT NULL,
                    unnecessary_cost REAL NOT NULL
                )
            """)
            conn.execute("CREATE INDEX IF NOT EXISTS idx_decision_event ON decision_audit(event_id, model_version)")
            conn.execute("""
                CREATE TABLE IF NOT EXISTS stability_audit (
                    audit_id INTEGER PRIMARY KEY REFERENCES decision_audit(id),
                    report_summary TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS operator_decisions (
                    audit_id INTEGER PRIMARY KEY REFERENCES decision_audit(id),
                    action TEXT NOT NULL CHECK(action IN ('approve', 'override')),
                    operator_decision TEXT NOT NULL CHECK(operator_decision IN ('MANOEUVRE', 'NO_MANOEUVRE')),
                    reason TEXT,
                    recorded_at_utc TEXT NOT NULL
                )
            """)

    def record(self, prediction: dict, source: str) -> int:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute("PRAGMA foreign_keys = ON")
            cursor = conn.execute("""
                INSERT INTO decision_audit (
                    event_id, model_version, cutoff_hours, predicted_at_utc,
                    predicted_final_risk, dangerous_event_probability, recommendation_confidence,
                    physical_risk_threshold, decision_threshold, recommendation,
                    quality_warnings, human_review_required, source, miss_cost, unnecessary_cost
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                prediction["event_id"], prediction["model_version"], prediction["cutoff_time_to_tca_hours"],
                datetime.now(timezone.utc).isoformat(), prediction["predicted_final_risk_probability"],
                prediction["dangerous_event_probability"], prediction["recommendation_confidence"],
                prediction["physical_risk_threshold_probability"], prediction["decision_threshold"],
                prediction["recommendation"], json.dumps(prediction["data_quality_warnings"]),
                int(prediction["human_review_required"]), source, prediction["miss_cost"], prediction["unnecessary_cost"],
            ))
            audit_id = int(cursor.lastrowid)
            if prediction.get("stability") is not None:
                conn.execute("INSERT INTO stability_audit (audit_id, report_summary) VALUES (?, ?)",
                             (audit_id, json.dumps(prediction["stability"], allow_nan=False)))
            return audit_id

    @staticmethod
    def _operator_record(conn: sqlite3.Connection, audit_id: int) -> dict | None:
        row = conn.execute("""
            SELECT a.id AS audit_id, a.event_id, a.model_version, a.cutoff_hours AS horizon_hours,
                   a.recommendation AS original_recommendation, a.decision_threshold,
                   a.physical_risk_threshold AS physical_risk_threshold_probability,
                   a.miss_cost, a.unnecessary_cost, s.report_summary,
                   o.action, o.operator_decision, o.reason, o.recorded_at_utc
            FROM decision_audit AS a
            JOIN operator_decisions AS o ON a.id = o.audit_id
            LEFT JOIN stability_audit AS s ON a.id = s.audit_id
            WHERE a.id = ?
        """, (audit_id,)).fetchone()
        if row is None:
            return None
        result = dict(row)
        snapshot = result.pop("report_summary")
        return {**result, "stability": json.loads(snapshot) if snapshot is not None else None, "advisory": True}

    def operator_record(self, audit_id: int) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            return self._operator_record(conn, audit_id)

    def adjudicate(self, audit_id: int, action: str, decision: str | None,
                   reason: str | None) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute("SELECT recommendation FROM decision_audit WHERE id = ?", (audit_id,)).fetchone()
            if row is None:
                return None
            original = row["recommendation"]
            if action == "approve":
                if decision is not None and decision != original:
                    raise ValueError("Approval must accept the original model recommendation.")
                decision = original
            elif not reason or decision is None or decision == original:
                raise ValueError("Overrides require a different recommendation and a reason.")
            existing = self._operator_record(conn, audit_id)
            if existing is not None:
                if (existing["action"], existing["operator_decision"], existing["reason"]) != (action, decision, reason):
                    raise AuditDecisionConflict("This advisory already has a recorded operator decision.")
                return existing
            conn.execute("""
                INSERT INTO operator_decisions (audit_id, action, operator_decision, reason, recorded_at_utc)
                VALUES (?, ?, ?, ?, ?)
            """, (audit_id, action, decision, reason, datetime.now(timezone.utc).isoformat()))
            return self._operator_record(conn, audit_id)
