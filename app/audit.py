"""SQLite persistence for served decisions."""

from contextlib import closing
from datetime import datetime, timezone
import json
from pathlib import Path
import sqlite3
import uuid

HISTORY_SELECT = """
    SELECT a.id AS audit_id, a.event_id, a.predicted_at_utc, a.recommendation AS model_recommendation,
           a.model_version, a.cutoff_hours AS horizon_hours, a.source, a.quality_warnings,
           a.predicted_final_risk AS predicted_final_risk_probability, a.dangerous_event_probability,
           a.decision_threshold, a.miss_cost, a.unnecessary_cost,
           a.trust, a.outcome, a.reasons_json,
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
            conn.execute("""
                CREATE TABLE IF NOT EXISTS evaluation_runs (
                    run_id TEXT PRIMARY KEY,
                    feature_key TEXT NOT NULL,
                    split_name TEXT NOT NULL,
                    model_version TEXT NOT NULL,
                    dataset_sha256 TEXT NOT NULL,
                    created_at_utc TEXT NOT NULL,
                    sample_size INTEGER NOT NULL,
                    positive_count INTEGER NOT NULL,
                    bootstrap_resamples INTEGER NOT NULL,
                    bootstrap_seed INTEGER NOT NULL,
                    payload TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_eval_runs_feature
                ON evaluation_runs(feature_key, split_name, created_at_utc DESC)
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS policy_evaluations (
                    eval_id TEXT PRIMARY KEY,
                    policy_id TEXT NOT NULL,
                    model_version TEXT NOT NULL,
                    data_hash TEXT NOT NULL,
                    split_name TEXT NOT NULL,
                    cost_ratio REAL NOT NULL,
                    red_log10 REAL NOT NULL,
                    watch_log10 REAL,
                    n_events INTEGER NOT NULL,
                    n_positive INTEGER NOT NULL,
                    metrics_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_policy_eval_lookup
                ON policy_evaluations(policy_id, model_version, data_hash, split_name, cost_ratio, created_at DESC)
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS workload_runs (
                    run_id TEXT PRIMARY KEY,
                    policy_id TEXT NOT NULL,
                    model_version TEXT NOT NULL,
                    data_hash TEXT NOT NULL,
                    targets_key TEXT NOT NULL,
                    n_events INTEGER NOT NULL,
                    n_positive INTEGER NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_workload_runs_lookup
                ON workload_runs(policy_id, model_version, data_hash, targets_key, created_at DESC)
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS selective_runs (
                    run_id TEXT PRIMARY KEY,
                    policy_id TEXT NOT NULL,
                    model_version TEXT NOT NULL,
                    data_hash TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_selective_runs_lookup
                ON selective_runs(policy_id, model_version, data_hash, created_at DESC)
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS leadtime_runs (
                    run_id TEXT PRIMARY KEY,
                    model_version TEXT NOT NULL,
                    data_hash TEXT NOT NULL,
                    payload_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                )
            """)
            conn.execute("""
                CREATE INDEX IF NOT EXISTS idx_leadtime_runs_lookup
                ON leadtime_runs(model_version, data_hash, created_at DESC)
            """)
            existing_cols = {
                row[1] for row in conn.execute("PRAGMA table_info(decision_audit)").fetchall()
            }
            for col_name, col_def in (
                ("trust", "REAL"),
                ("outcome", "TEXT"),
                ("reasons_json", "TEXT"),
            ):
                if col_name not in existing_cols:
                    conn.execute(f"ALTER TABLE decision_audit ADD COLUMN {col_name} {col_def}")

    def record(self, prediction: dict, source: str, provenance: dict | None = None) -> int:
        return self.record_many([(prediction, provenance)], source)[0]

    def record_many(self, predictions: list[tuple[dict, dict | None]], source: str) -> list[int]:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute("PRAGMA foreign_keys = ON")
            return [self._record(conn, prediction, source, provenance) for prediction, provenance in predictions]

    @staticmethod
    def _record(conn: sqlite3.Connection, prediction: dict, source: str, provenance: dict | None) -> int:
        reasons_val = prediction.get("reasons")
        cursor = conn.execute("""
            INSERT INTO decision_audit (
                event_id, model_version, cutoff_hours, predicted_at_utc,
                predicted_final_risk, dangerous_event_probability, recommendation_confidence,
                physical_risk_threshold, decision_threshold, recommendation,
                quality_warnings, human_review_required, source, miss_cost, unnecessary_cost,
                trust, outcome, reasons_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            prediction["event_id"], prediction["model_version"], prediction["cutoff_time_to_tca_hours"],
            datetime.now(timezone.utc).isoformat(), prediction["predicted_final_risk_probability"],
            prediction["dangerous_event_probability"], prediction["recommendation_confidence"],
            prediction["physical_risk_threshold_probability"], prediction["decision_threshold"],
            prediction["recommendation"], json.dumps(prediction["data_quality_warnings"]),
            int(prediction["human_review_required"]), source, prediction["miss_cost"], prediction["unnecessary_cost"],
            prediction.get("trust"), prediction.get("selective_outcome") or prediction.get("outcome"),
            json.dumps(reasons_val) if reasons_val is not None else None,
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
        raw_snapshot = item.pop("snapshot")
        snapshot = json.loads(raw_snapshot) if raw_snapshot else {}
        warnings = json.loads(item.pop("quality_warnings"))
        item.pop("predicted_final_risk_probability")
        reasons_raw = item.pop("reasons_json", None)
        return {**item, "provenance": json.loads(provenance) if provenance else None,
                "stability": json.loads(summary) if summary else None,
                "predicted_final_risk_log10": snapshot.get("predicted_final_risk_log10"),
                "review_reasons": snapshot["review"]["reasons"] if snapshot else warnings,
                "reasons": json.loads(reasons_raw) if reasons_raw else None,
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

    def record_evaluation_run(
        self,
        *,
        feature_key: str,
        split_name: str,
        model_version: str,
        dataset_sha256: str,
        sample_size: int,
        positive_count: int,
        bootstrap_resamples: int,
        bootstrap_seed: int,
        payload: dict,
        run_id: str | None = None,
    ) -> dict:
        if bootstrap_resamples < 1000:
            raise ValueError("bootstrap_resamples must be at least 1000.")
        resolved_run_id = run_id or str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        encoded = json.dumps(payload, allow_nan=False)
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute(
                """
                INSERT INTO evaluation_runs (
                    run_id, feature_key, split_name, model_version, dataset_sha256,
                    created_at_utc, sample_size, positive_count,
                    bootstrap_resamples, bootstrap_seed, payload
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    resolved_run_id,
                    feature_key,
                    split_name,
                    model_version,
                    dataset_sha256,
                    created_at,
                    int(sample_size),
                    int(positive_count),
                    int(bootstrap_resamples),
                    int(bootstrap_seed),
                    encoded,
                ),
            )
        return {
            "run_id": resolved_run_id,
            "feature_key": feature_key,
            "split_name": split_name,
            "model_version": model_version,
            "dataset_sha256": dataset_sha256,
            "created_at_utc": created_at,
            "sample_size": int(sample_size),
            "positive_count": int(positive_count),
            "low_positives_warning": int(positive_count) < 30,
            "bootstrap_resamples": int(bootstrap_resamples),
            "bootstrap_seed": int(bootstrap_seed),
            "payload": payload,
        }

    @staticmethod
    def _evaluation_row(row: sqlite3.Row) -> dict:
        item = dict(row)
        payload = json.loads(item.pop("payload"))
        return {
            **item,
            "low_positives_warning": item["positive_count"] < 30,
            "payload": payload,
        }

    def latest_evaluation_run(self, feature_key: str, split_name: str | None = None) -> dict | None:
        where = "WHERE feature_key = ?" + (" AND split_name = ?" if split_name is not None else "")
        args = (feature_key, split_name) if split_name is not None else (feature_key,)
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                f"SELECT * FROM evaluation_runs {where} ORDER BY created_at_utc DESC, rowid DESC LIMIT 1",
                args,
            ).fetchone()
        return self._evaluation_row(row) if row is not None else None

    def list_evaluation_runs(self, feature_key: str | None = None, limit: int = 20) -> list[dict]:
        where = "WHERE feature_key = ?" if feature_key is not None else ""
        args = (feature_key, limit) if feature_key is not None else (limit,)
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                f"SELECT * FROM evaluation_runs {where} ORDER BY created_at_utc DESC, rowid DESC LIMIT ?",
                args,
            ).fetchall()
        return [self._evaluation_row(row) for row in rows]

    def get_cached_policy_evaluation(
        self,
        *,
        policy_id: str,
        model_version: str,
        data_hash: str,
        split_name: str,
        cost_ratio: float,
        red_log10: float,
        watch_log10: float | None,
    ) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            if watch_log10 is None:
                row = conn.execute(
                    """
                    SELECT * FROM policy_evaluations
                    WHERE policy_id = ? AND model_version = ? AND data_hash = ?
                      AND split_name = ? AND ABS(cost_ratio - ?) < 1e-9
                      AND ABS(red_log10 - ?) < 1e-9 AND watch_log10 IS NULL
                    ORDER BY created_at DESC, rowid DESC LIMIT 1
                    """,
                    (policy_id, model_version, data_hash, split_name, cost_ratio, red_log10),
                ).fetchone()
            else:
                row = conn.execute(
                    """
                    SELECT * FROM policy_evaluations
                    WHERE policy_id = ? AND model_version = ? AND data_hash = ?
                      AND split_name = ? AND ABS(cost_ratio - ?) < 1e-9
                      AND ABS(red_log10 - ?) < 1e-9 AND watch_log10 IS NOT NULL
                      AND ABS(watch_log10 - ?) < 1e-9
                    ORDER BY created_at DESC, rowid DESC LIMIT 1
                    """,
                    (policy_id, model_version, data_hash, split_name, cost_ratio, red_log10, watch_log10),
                ).fetchone()
        if row is None:
            return None
        payload = json.loads(row["metrics_json"])
        payload["cached"] = True
        return payload

    def record_policy_evaluation(
        self,
        *,
        policy_id: str,
        model_version: str,
        data_hash: str,
        split_name: str,
        cost_ratio: float,
        red_log10: float,
        watch_log10: float | None,
        n_events: int,
        n_positive: int,
        metrics: dict,
        eval_id: str | None = None,
    ) -> dict:
        resolved_id = eval_id or str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        stored = {**metrics, "run_id": resolved_id, "created_at": created_at, "cached": False}
        encoded = json.dumps(stored, allow_nan=False)
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute(
                """
                INSERT INTO policy_evaluations (
                    eval_id, policy_id, model_version, data_hash, split_name,
                    cost_ratio, red_log10, watch_log10, n_events, n_positive,
                    metrics_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    resolved_id,
                    policy_id,
                    model_version,
                    data_hash,
                    split_name,
                    float(cost_ratio),
                    float(red_log10),
                    None if watch_log10 is None else float(watch_log10),
                    int(n_events),
                    int(n_positive),
                    encoded,
                    created_at,
                ),
            )
        return stored

    def get_cached_selective_run(self, *, policy_id: str, model_version: str, data_hash: str) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                """
                SELECT * FROM selective_runs
                WHERE policy_id = ? AND model_version = ? AND data_hash = ?
                ORDER BY created_at DESC, rowid DESC LIMIT 1
                """,
                (policy_id, model_version, data_hash),
            ).fetchone()
        if row is None:
            return None
        payload = json.loads(row["payload_json"])
        payload["cached"] = True
        return payload

    def record_selective_run(
        self,
        *,
        policy_id: str,
        model_version: str,
        data_hash: str,
        payload: dict,
        run_id: str | None = None,
    ) -> dict:
        resolved_id = run_id or str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        stored = {**payload, "run_id": resolved_id, "created_at": created_at, "cached": False}
        encoded = json.dumps(stored, allow_nan=False)
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute(
                """
                INSERT INTO selective_runs (run_id, policy_id, model_version, data_hash, payload_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (resolved_id, policy_id, model_version, data_hash, encoded, created_at),
            )
        return stored

    def get_cached_leadtime_run(self, *, model_version: str, data_hash: str) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                """
                SELECT * FROM leadtime_runs
                WHERE model_version = ? AND data_hash = ?
                ORDER BY created_at DESC, rowid DESC LIMIT 1
                """,
                (model_version, data_hash),
            ).fetchone()
        if row is None:
            return None
        payload = json.loads(row["payload_json"])
        payload["cached"] = True
        return payload

    def latest_leadtime_run(self) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                """
                SELECT * FROM leadtime_runs
                ORDER BY created_at DESC, rowid DESC LIMIT 1
                """,
            ).fetchone()
        if row is None:
            return None
        payload = json.loads(row["payload_json"])
        payload["cached"] = True
        return payload

    def record_leadtime_run(
        self,
        *,
        model_version: str,
        data_hash: str,
        payload: dict,
        run_id: str | None = None,
    ) -> dict:
        resolved_id = run_id or str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        stored = {**payload, "run_id": resolved_id, "created_at": created_at, "cached": False}
        encoded = json.dumps(stored, allow_nan=False)
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute(
                """
                INSERT INTO leadtime_runs (run_id, model_version, data_hash, payload_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (resolved_id, model_version, data_hash, encoded, created_at),
            )
        return stored

    def get_cached_workload_run(
        self,
        *,
        policy_id: str,
        model_version: str,
        data_hash: str,
        targets_key: str,
    ) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                """
                SELECT * FROM workload_runs
                WHERE policy_id = ? AND model_version = ? AND data_hash = ? AND targets_key = ?
                ORDER BY created_at DESC, rowid DESC LIMIT 1
                """,
                (policy_id, model_version, data_hash, targets_key),
            ).fetchone()
        if row is None:
            return None
        payload = json.loads(row["payload_json"])
        payload["cached"] = True
        return payload

    def record_workload_run(
        self,
        *,
        policy_id: str,
        model_version: str,
        data_hash: str,
        targets_key: str,
        n_events: int,
        n_positive: int,
        payload: dict,
        run_id: str | None = None,
    ) -> dict:
        resolved_id = run_id or str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        stored = {**payload, "run_id": resolved_id, "created_at": created_at, "cached": False}
        encoded = json.dumps(stored, allow_nan=False)
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute(
                """
                INSERT INTO workload_runs (
                    run_id, policy_id, model_version, data_hash, targets_key,
                    n_events, n_positive, payload_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    resolved_id,
                    policy_id,
                    model_version,
                    data_hash,
                    targets_key,
                    int(n_events),
                    int(n_positive),
                    encoded,
                    created_at,
                ),
            )
        return stored

    def get_cached_selective_run(self, *, policy_id: str, model_version: str, data_hash: str) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                """
                SELECT * FROM selective_runs
                WHERE policy_id = ? AND model_version = ? AND data_hash = ?
                ORDER BY created_at DESC, rowid DESC LIMIT 1
                """,
                (policy_id, model_version, data_hash),
            ).fetchone()
        if row is None:
            return None
        payload = json.loads(row["payload_json"])
        payload["cached"] = True
        return payload

    def record_selective_run(
        self,
        *,
        policy_id: str,
        model_version: str,
        data_hash: str,
        payload: dict,
        run_id: str | None = None,
    ) -> dict:
        resolved_id = run_id or str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        stored = {**payload, "run_id": resolved_id, "created_at": created_at, "cached": False}
        encoded = json.dumps(stored, allow_nan=False)
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute(
                """
                INSERT INTO selective_runs (run_id, policy_id, model_version, data_hash, payload_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (resolved_id, policy_id, model_version, data_hash, encoded, created_at),
            )
        return stored

    def get_cached_leadtime_run(self, *, model_version: str, data_hash: str) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                """
                SELECT * FROM leadtime_runs
                WHERE model_version = ? AND data_hash = ?
                ORDER BY created_at DESC, rowid DESC LIMIT 1
                """,
                (model_version, data_hash),
            ).fetchone()
        if row is None:
            return None
        payload = json.loads(row["payload_json"])
        payload["cached"] = True
        return payload

    def latest_leadtime_run(self) -> dict | None:
        with closing(sqlite3.connect(self.path, timeout=5)) as conn:
            conn.row_factory = sqlite3.Row
            row = conn.execute(
                """
                SELECT * FROM leadtime_runs
                ORDER BY created_at DESC, rowid DESC LIMIT 1
                """,
            ).fetchone()
        if row is None:
            return None
        payload = json.loads(row["payload_json"])
        payload["cached"] = True
        return payload

    def record_leadtime_run(
        self,
        *,
        model_version: str,
        data_hash: str,
        payload: dict,
        run_id: str | None = None,
    ) -> dict:
        resolved_id = run_id or str(uuid.uuid4())
        created_at = datetime.now(timezone.utc).isoformat()
        stored = {**payload, "run_id": resolved_id, "created_at": created_at, "cached": False}
        encoded = json.dumps(stored, allow_nan=False)
        with closing(sqlite3.connect(self.path, timeout=5)) as conn, conn:
            conn.execute(
                """
                INSERT INTO leadtime_runs (run_id, model_version, data_hash, payload_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (resolved_id, model_version, data_hash, encoded, created_at),
            )
        return stored
