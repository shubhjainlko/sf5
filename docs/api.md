# OrbitGuard AI HTTP API

The FastAPI service exposes all conjunction endpoints under `/api/v1` (with compatibility aliases under `/api`) and service readiness at `/health`.

- **Authoritative HTTP Contract:** [API Contract](../API_CONTRACT.md)
- **Generated OpenAPI 3.1 Specification:** [openapi.json](openapi.json)
- **Example Payloads:** [api_examples.json](api_examples.json)

## Core Endpoint Groups

- **Service & Catalog:** `GET /health`, `GET /api/health` (dataset provenance + ESA eligibility counts), `GET /api/v1/dashboard`, `GET /api/v1/models`, `GET /api/v1/events`, `GET /api/v1/events/{event_id}`, `GET /api/v1/events/{event_id}/outcome`
- **Benchmark Evaluation & Calibration:** `GET /api/v1/evaluate` (`GET /api/evaluate` alias) serving persisted SQLite `evaluation_runs` rows with OrbitGuard vs. Persistence/LR/RF metrics, Kelvins loss `L = MSE_HR / F2`, Leave-One-Mission-Out (`mission_id`) breakdown, Stability Lab empirical audit, multi-tier operational policies (`-6`, `-5`, `-4`), selective risk-coverage, and analyst workload triage.
- **Inference & Explanations:** `POST /api/v1/predict` (`POST /api/predict` alias), `POST /api/v1/forecast`, `POST /api/v1/forecast/csv`, `POST /api/v1/ingest/preview` — predictions expose canonical `stability_label`, `confidence_band`, `confidence_demoted`, and pre-cutoff `telemetry_quality` (`ROBUST | DILUTION_WATCH | SPARSE_OD`).
- **Decision Intelligence:** `POST /api/v1/policies/evaluate`, `GET /api/v1/events/{event_id}/decision`, `GET /api/v1/workload/summary`, `GET /api/v1/workload/gain-curve`, `POST /api/v1/workload/simulate`, `GET /api/v1/selective/curve`, `POST /api/v1/selective/operating-point`, `POST /api/v1/leadtime/run`, `GET /api/v1/leadtime/summary`, `GET /api/v1/events/{event_id}/leadtime`
- **Stability & Governance:** `POST /api/v1/stability`, `POST /api/v1/simulate`, `POST /api/v1/decisions/{audit_id}`, `GET /api/v1/audit`, `GET /api/v1/decisions/{audit_id}/assessment`

All recommendations are advisory; operator approvals and overrides persist to SQLite (`registry/decisions.sqlite`).
