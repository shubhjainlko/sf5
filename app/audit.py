"""SQLite persistence for served decisions."""

from contextlib import closing
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3

HISTORY_SELECT = """
    SELECT a.id AS audit_id, a.event_id, a.predicted_at_utc, a.recommendation AS model_recommendation,
           a.model_version, a.cutoff_hours AS horizon_hours, a.source, a.quality_warnings,
           a.predicted_final_risk AS predicted_final_risk_probability, a.dangerous_event_probability,
           o.action AS operator_action, o.operator_decision AS selected_action,
           o.reason AS override_reason, o.recorded_at_utc AS operator_recorded_at_utc,
           s.report_summary, d.provenance, d.snapshot
    FROM decision_audit AS a
    LEFT JOIN operator_decisions AS o ON a.id = o.audit_id
    LEFT JOIN stability_audit AS s ON a.id = s.audit_id
    LEFT JOIN prediction_details AS d ON a.id = d.audit_id
"""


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
            conn.execute("""
                CREATE TABLE IF NOT EXISTS prediction_details (
                    audit_id INTEGER PRIMARY KEY REFERENCES decision_audit(id),
                    provenance TEXT NOT NULL,
                    snapshot TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS assessment_reveals (
                    audit_id INTEGER PRIMARY KEY REFERENCES decision_audit(id)
                )
            """)

    def record(self, prediction: dict, source: str, provenance: dict | None = None) -> int:
        return self.record_many([(prediction, provenance)], source)[0]

    def record_many(self, predictions: list[tuple[dict, dict | None]], source: str) -> list[int]:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute("PRAGMA foreign_keys = ON")
            return [self._record(conn, prediction, source, provenance) for prediction, provenance in predictions]

    @staticmethod
    def _record(conn: sqlite3.Connection, prediction: dict, source: str, provenance: dict | None) -> int:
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
        if provenance is not None:
            snapshot = {key: prediction[key] for key in ("eligible_cdm_count", "latest_observed_risk_log10",
                                                          "predicted_final_risk_log10", "prediction_interval", "review")}
            conn.execute("INSERT INTO prediction_details (audit_id, provenance, snapshot) VALUES (?, ?, ?)",
                         (audit_id, json.dumps(provenance, allow_nan=False), json.dumps(snapshot, allow_nan=False)))
        return audit_id

    @staticmethod
    def _history_item(row: sqlite3.Row) -> dict:
        item = dict(row)
        summary = item.pop("report_summary")
        provenance = item["provenance"]
        snapshot = item.pop("snapshot")
        warnings = json.loads(item.pop("quality_warnings"))
        item.pop("predicted_final_risk_probability")
        item.pop("dangerous_event_probability")
        return {**item, "provenance": json.loads(provenance) if provenance else None,
                "stability": json.loads(summary) if summary else None,
                "review_reasons": json.loads(snapshot)["review"]["reasons"] if snapshot else warnings,
                "advisory": True}

    def history(self, event_id: str | None, offset: int, limit: int) -> dict:
        where = " WHERE a.event_id = ?" if event_id is not None else ""
        args = (event_id,) if event_id is not None else ()
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.row_factory = sqlite3.Row
            conn.execute("BEGIN")
            total = conn.execute("SELECT count(*) FROM decision_audit AS a" + where, args).fetchone()[0]
            rows = conn.execute(HISTORY_SELECT + where + " ORDER BY a.id DESC LIMIT ? OFFSET ?",
                                (*args, limit, offset)).fetchall()
        return {"total": total, "offset": offset, "limit": limit, "items": [self._history_item(row) for row in rows]}

    def assessment(self, audit_id: int) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(HISTORY_SELECT + """
                WHERE a.id = ?
            """, (audit_id,)).fetchone()
            if row is None:
                return None
            revealed = conn.execute("SELECT 1 FROM assessment_reveals WHERE audit_id = ?", (audit_id,)).fetchone()
        return {**self._history_item(row), "outcome_revealed": revealed is not None,
                "predicted_final_risk_probability": row["predicted_final_risk_probability"],
                "dangerous_event_probability": row["dangerous_event_probability"],
                **(json.loads(row["snapshot"]) if row["snapshot"] else {})}

    def reveal_outcome(self, audit_id: int, event_id: str) -> bool:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute("PRAGMA foreign_keys = ON")
            match = conn.execute("SELECT 1 FROM decision_audit WHERE id = ? AND event_id = ? AND source = ?",
                                 (audit_id, event_id, "held_out_replay")).fetchone()
            if match is None:
                return False
            conn.execute("INSERT OR IGNORE INTO assessment_reveals (audit_id) VALUES (?)", (audit_id,))
            return True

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
