"""SQLite persistence for served decisions."""

from contextlib import closing
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3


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

    def record(self, prediction: dict, source: str) -> int:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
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
            return int(cursor.lastrowid)
