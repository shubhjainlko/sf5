# OrbitGuard AI

OrbitGuard AI forecasts final recorded Conjunction Data Message (CDM) collision risk from ESA Kelvins observation sequences while enforcing a strict T-48h temporal firewall (`time_to_tca >= 2.0` days). It combines calibrated high-risk classification, conformal regression intervals, perturbation stability testing, policy presets, review-workload ranking, selective escalation, and SQLite audit logging. All outputs are advisory decision support and require explicit human sign-off.

## Architecture

- **Cutoff Firewall & Features (`ml/`):** Shared `ml.features.extract_features` boundary drops every CDM below the requested horizon (`>= 48h`) before feature extraction, model scoring, or data hashing. Stacked lead-time sweep (`T-6d..T-2d`), policy classifiers, workload gain curves, and validation-fitted selective escalation reuse identical event-disjoint partitions.
- **API & Persistence (`app/`, `registry/`):** FastAPI service (`app/main.py`) serves validated predictions, TreeSHAP attribution, stability probes, and held-out replay using Pydantic v2 schemas and a WAL SQLite store (`registry/decisions.sqlite`).
- **Operator Console (`frontend/`):** React 18, TypeScript, Tailwind CSS, and Three.js dashboard providing Mission Control triage, Collision Center timeline & SHAP views, Decision Stability Lab, Cost Trade-off simulator, Policy Presets, Workload Reduction, Selective `ESCALATE`, Earliest Trusted Decision Time, Mission Replay, and Audit Log export.

## Quickstart

```powershell
# 1. Create and verify Python virtual environment
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock.txt
.\.venv\Scripts\python.exe -m pip check

# 2. Install frontend dependencies
npm.cmd --prefix frontend ci

# 3. Start the backend and console
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start-orbitguard.ps1
```

Provision the [verified serving release](docs/deployment.md) before starting. The combined launcher waits for backend readiness and prints the log paths. If port 5173 is occupied, add `-FrontendPort 5174` and use the printed IPv4 URL. Run `scripts/start-backend.ps1` and `scripts/start-frontend.ps1` for separate terminals.

Endpoints:
- API docs: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/health`
- Console UI: `http://127.0.0.1:5173/`

## Verification & Offline Training

```powershell
# Run full backend and ML test suite
.\.venv\Scripts\python.exe -m pytest -v

# Run frontend strict typecheck, Vitest suite, and production bundle
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix frontend run test:unit
npm --prefix frontend run build

# Retrain base horizon models offline from data/raw/train_data.zip
.\.venv\Scripts\python.exe -m ml.training --horizons 48
```

## Project Layout

| Path | Role |
| :--- | :--- |
| `app/` | FastAPI HTTP service, schemas, ingest limits, release loader, SQLite audit store |
| `ml/` | Feature extraction firewall (`ml/features.py`), training, calibration, stability, policies, workload, selective, lead-time sweep |
| `frontend/` | React + Vite + TypeScript strict UI (`src/components/`, `src/views/`, `src/pages/`, `src/replay/`, `src/scene/`) |
| `config/` | Editable decision policy thresholds (`config/policies.yaml`) |
| `data/` | Official ESA Kelvins training archive (`data/raw/`) and sample CSV fixture (`sample_cdms.csv`) |
| `registry/` | Local model bundles (`models/`), split manifests (`metrics/`), release configs (`releases/`), SQLite audit DB |
| `docs/` | Engineering docs ([product.md](docs/product.md), [design.md](docs/design.md), [architecture.md](docs/architecture.md), [database.md](docs/database.md), [api.md](docs/api.md), [techstack.md](docs/techstack.md), [deployment.md](docs/deployment.md)), guides, reports, OpenAPI JSON |
| `tests/` | Pytest verification for API endpoints, T-48h leakage invariants, policies, workload, selective escalation, lead-time |
| `scripts/` | Offline evaluation, plotting, benchmarking, and demo warm-up scripts |
| `demo/` | Playwright 1080p conjunction replay recording spec (`record.spec.ts`) |
| `legacy/` | Archived pre-merge v1 prototype reference |
