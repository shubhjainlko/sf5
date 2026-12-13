# OrbitGuard AI HTTP API

The FastAPI service exposes all conjunction endpoints under `/api/v1` (with compatibility aliases under `/api`) and service readiness at `/health`.

- **Authoritative HTTP Contract:** [API Contract](../API_CONTRACT.md)
- **Generated OpenAPI 3.1 Specification:** [openapi.json](openapi.json)
- **Example Payloads:** [api_examples.json](api_examples.json)

## Core Endpoint Groups

- **Service & Catalog:** `GET /health`, `GET /api/v1/dashboard`, `GET /api/v1/models`, `GET /api/v1/events`, `GET /api/v1/events/{event_id}`, `GET /api/v1/events/{event_id}/outcome`
- **Inference & Explanations:** `POST /api/v1/predict`, `POST /api/v1/forecast`, `POST /api/v1/forecast/csv`, `POST /api/v1/ingest/preview`
- **Decision Intelligence:** `POST /api/v1/policies/evaluate`, `GET /api/v1/events/{event_id}/decision`, `GET /api/v1/workload/summary`, `GET /api/v1/workload/gain-curve`, `POST /api/v1/workload/simulate`, `GET /api/v1/selective/curve`, `POST /api/v1/selective/operating-point`, `POST /api/v1/leadtime/run`, `GET /api/v1/leadtime/summary`, `GET /api/v1/events/{event_id}/leadtime`
- **Stability & Governance:** `POST /api/v1/stability`, `POST /api/v1/simulate`, `POST /api/v1/decisions/{audit_id}`, `GET /api/v1/audit`, `GET /api/v1/decisions/{audit_id}/assessment`

All recommendations are advisory; operator approvals and overrides persist to SQLite (`registry/decisions.sqlite`).
