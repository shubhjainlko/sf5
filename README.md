# OrbitGuard AI — T-48h Orbital Conjunction Decision Intelligence

OrbitGuard AI forecasts **final recorded CDM risk** from early ESA Conjunction Data Messages (CDMs) while enforcing a strict **T-48h temporal firewall** (`time_to_tca >= 48h`). All model recommendations (`MANOEUVRE` / `NO_MANOEUVRE`) are strictly **advisory** and require human operator sign-off recorded in an immutable SQLite audit log.

## Repository Layout

| Directory | Purpose |
| :--- | :--- |
| `app/` | FastAPI HTTP service (`app.main:app`), Pydantic v2 schemas, request guards, SQLite audit provenance, and `/api/v1/*` endpoints |
| `ml/` | Shared `ml.features.extract_features` boundary, offline training (`ml.training`), calibrated XGBoost/residual-risk inference, and stability lab evaluation |
| `registry/` | Local model bundles (`models/`), benchmark outputs (`metrics/`), release manifests (`releases/`), and runtime audit store (`decisions.sqlite`) |
| `frontend/` | React 18 + Vite + TypeScript strict UI with Three.js 3D orbital views, T-48h Risk Timeline, TreeSHAP explanations, Stability Lab, Evaluation, and Audit Log |
| `data/` | Official ESA Kelvins archive (`data/raw/`) and deterministic sample fixtures (`sample_cdms.csv`) |
| `scripts/` | Offline evaluation, plotting, and API capture scripts |
| `tests/` | FastAPI endpoint, T-48h leakage firewall, calibration/stability, and release compatibility tests |
| `docs/` | OpenAPI spec (`openapi.json`), system architecture specs, usage guides, and validation reports |
| `demo/` | Automated Playwright 1080p demo recording spec (`record.spec.ts`) |
| `legacy/` | Archived pre-merge v1 prototype backend, SQLAlchemy schema, and superseded scripts/tests |

## Quick Start

```powershell
# 1. Install / verify Python dependencies (Windows .venv)
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock.txt
.\.venv\Scripts\python.exe -m pip check

# 2. Start FastAPI backend (port 8000)
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 3. Start React Mission Control console (port 5173)
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173
```

Open Swagger API docs at `http://127.0.0.1:8000/docs`, health check at `http://127.0.0.1:8000/health` (horizons `[48, 72, 96, 120]`), model status at `http://127.0.0.1:8000/api/v1/models` (`classifier_release_status: active`, 48h version `og-phase4c-6bcce1e51daf-48h`), and Mission Control UI at `http://127.0.0.1:5173/`.

The frontend defaults to `VITE_API_BASE_URL=http://127.0.0.1:8000`. Allowed CORS origins default to `http://localhost:5173` and `http://127.0.0.1:5173` (override via `ORBITGUARD_CORS_ORIGINS`). Audit records persist to `registry/decisions.sqlite` (override via `ORBITGUARD_AUDIT_DB`). Operator approvals and overrides are simulated advisory audit actions.

## Verification & Training

```powershell
# Run active backend & ML firewall test suite
.\.venv\Scripts\python.exe -m pytest -v

# Run frontend strict typecheck, unit tests, and production build
npm --prefix frontend run typecheck
npm --prefix frontend run test:unit
npm --prefix frontend run build

# Retrain models offline from data/raw/train_data.zip
.\.venv\Scripts\python.exe -m ml.training --horizons 48
```

## Documentation Index

- [API Contract](API_CONTRACT.md) · [OpenAPI Schema](docs/openapi.json) · [API Examples](docs/api_examples.json)
- [System Architecture](docs/architecture/system-architecture.md) · [Database Schema](docs/architecture/database-schema.md) · [Tech Stack](docs/architecture/tech-stack.md) · [Project Spec](docs/architecture/project-spec.md) · [Release & Rollback](docs/architecture/release-deployment.md)
- [Validation Benchmarks](docs/reports/benchmarks.md) · [Dataset Audit](docs/reports/dataset-audit.md) · [Demo Events](docs/reports/demo-events.md) · [Phase 4F Stability](PHASE4F_REPORT.md) · [Final Backend Handover](FINAL_BACKEND_REPORT.md) · [Final Test Results](FINAL_TEST_RESULTS.md)

The evaluation target is **final recorded CDM risk**. Because absolute event chronology is absent in the ESA Kelvins archive, evaluation uses seeded event-disjoint partitions under a strict `time_to_tca >= 2.0` days (T-48h) firewall enforced by `ml.features.extract_features`.
