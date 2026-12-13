# OrbitGuard AI — Database Schema

## 1. Storage Architecture Decision (Active Merged Repo)

Rather than duplicating all ~162,634 read-only ESA Kelvins CDM rows into SQLite or PostgreSQL at runtime, OrbitGuard AI separates persistence into two layers:

1. **Read-Only Analytical & Model Layer (Filesystem):**
   - Official ESA conjunction archive (`data/raw/train_data.zip`) is kept immutable under `data/raw/`, ingested into memory, and gated through the shared T-48h cutoff boundary (`ml.features.extract_features`).
   - Versioned model bundles and frozen benchmark manifests live under `registry/models/` (`orbitguard.joblib`, `releases/phase4d/`), `registry/metrics/`, and `registry/releases/`.
2. **Operational & Audit Layer (`registry/decisions.sqlite` — SQLite WAL):**
   - Managed by [app/audit.py](file:///c:/Users/shubh/OneDrive/Desktop/starforge%20ps5/app/audit.py) with `PRAGMA journal_mode = WAL;` and `PRAGMA foreign_keys = ON;`.
   - Persists every advisory recommendation, Stability Lab summary, operator approve/override verdict, SHA-256 provenance/feature snapshot, and outcome reveal audit.
   - *(Note: The superseded pre-merge v1 PostgreSQL/SQLAlchemy schema containing `conjunction_events`, `cdm_observations`, `event_predictions`, and `audit_logs` is archived under [legacy/db/](file:///c:/Users/shubh/OneDrive/Desktop/starforge%20ps5/legacy/db/schema.sql) and is inactive at runtime.)*

---

## 2. Active Runtime SQLite Schema (`app/audit.py` → `registry/decisions.sqlite`)

```mermaid
erDiagram
    decision_audit ||--o| stability_audit : "audit_id"
    decision_audit ||--o| operator_decisions : "audit_id"
    decision_audit ||--o| prediction_details : "audit_id"
    decision_audit ||--o| assessment_reveals : "audit_id"

    decision_audit {
        INTEGER id PK
        TEXT event_id
        TEXT model_version
        INTEGER cutoff_hours
        TEXT predicted_at_utc
        REAL predicted_final_risk
        REAL dangerous_event_probability
        REAL recommendation_confidence
        REAL physical_risk_threshold
        REAL decision_threshold
        TEXT recommendation
        TEXT quality_warnings
        INTEGER human_review_required
        TEXT source
        REAL miss_cost
        REAL unnecessary_cost
    }
    stability_audit {
        INTEGER audit_id PK_FK
        TEXT report_summary
    }
    operator_decisions {
        INTEGER audit_id PK_FK
        TEXT action
        TEXT operator_decision
        TEXT reason
        TEXT recorded_at_utc
    }
    prediction_details {
        INTEGER audit_id PK_FK
        TEXT provenance
        TEXT snapshot
    }
    assessment_reveals {
        INTEGER audit_id PK_FK
    }
```

### Exact DDL Implemented in [app/audit.py](file:///c:/Users/shubh/OneDrive/Desktop/starforge%20ps5/app/audit.py)

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS decision_audit (
    id                          INTEGER PRIMARY KEY,
    event_id                    TEXT NOT NULL,
    model_version               TEXT NOT NULL,
    cutoff_hours                INTEGER NOT NULL,
    predicted_at_utc            TEXT NOT NULL,
    predicted_final_risk        REAL NOT NULL,
    dangerous_event_probability REAL NOT NULL,
    recommendation_confidence   REAL,
    physical_risk_threshold     REAL NOT NULL,
    decision_threshold          REAL NOT NULL,
    recommendation              TEXT NOT NULL,
    quality_warnings            TEXT NOT NULL,
    human_review_required       INTEGER NOT NULL,
    source                      TEXT NOT NULL,
    miss_cost                   REAL NOT NULL,
    unnecessary_cost            REAL NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_decision_event
    ON decision_audit(event_id, model_version);

CREATE TABLE IF NOT EXISTS stability_audit (
    audit_id        INTEGER PRIMARY KEY REFERENCES decision_audit(id),
    report_summary  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS operator_decisions (
    audit_id          INTEGER PRIMARY KEY REFERENCES decision_audit(id),
    action            TEXT NOT NULL CHECK(action IN ('approve', 'override')),
    operator_decision TEXT NOT NULL CHECK(operator_decision IN ('MANOEUVRE', 'NO_MANOEUVRE')),
    reason            TEXT,
    recorded_at_utc   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS prediction_details (
    audit_id    INTEGER PRIMARY KEY REFERENCES decision_audit(id),
    provenance  TEXT NOT NULL,
    snapshot    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS assessment_reveals (
    audit_id    INTEGER PRIMARY KEY REFERENCES decision_audit(id)
);
```

---

## 3. Conceptual Design Specification → Active Physical Mapping

To keep the existing `/api/v1/*` contract (`API_CONTRACT.md`), `tests/test_*.py`, and `registry/decisions.sqlite` records backwards-compatible without breaking integer `audit_id` joins, conceptual fields from the Phase 5 design spec map onto the active implementation as follows:

| Spec Concept | Active Implementation (`app/audit.py` + `registry/`) | Notes |
| :--- | :--- | :--- |
| `decision_audit.audit_id` (UUID) | `decision_audit.id` (`INTEGER PRIMARY KEY`) | Referenced as integer `audit_id` across `/api/v1/decisions/{audit_id}/*` |
| `p_high_risk` / `predicted_log_risk` | `decision_audit.dangerous_event_probability` + `snapshot.predicted_final_risk_log10` | Probability stored top-level; log10 point forecast & conformal `[lo, hi]` stored inside `prediction_details.snapshot` |
| `recommended_action` / `review_flag` | `decision_audit.recommendation` / `human_review_required` | Boolean `0`/`1`; explanations & warnings persisted as JSON |
| `prediction_details` (`shap_drivers`, `data_hash`) | `prediction_details.provenance` + `prediction_details.snapshot` | `provenance` records `eligible_observations_sha256` & `feature_pipeline_version` |
| `stability_audit` (scenario rows) | `stability_audit.report_summary` (`JSON`) | Serializes stability score, valid/agreeing scenario counts, and review rules per `audit_id` |
| `operator_decisions` (`APPROVED`/`OVERRIDDEN`) | `operator_decisions` (`action` IN `'approve'|'override'`, `operator_decision`, `reason`) | Enforces one decision per `audit_id` (HTTP `409` on conflicting update) |
| `assessment_reveals` | `assessment_reveals(audit_id)` + `/api/v1/events/{event_id}/outcome` | Gates reveal provenance on `held_out_replay` exports |
| `model_registry` / `evaluation_runs` | Filesystem JSON/Joblib under `registry/models/`, `registry/metrics/`, `registry/releases/` | Loaded read-only at process startup by `app/service.py` & `app/model_release.py` |

## Honest Scope Notice
All stored `final_risk` / outcome values represent **final recorded CDM risk** benchmarks rather than observed physical collisions, and all persisted model recommendations remain strictly **advisory** pending human operator sign-off.
