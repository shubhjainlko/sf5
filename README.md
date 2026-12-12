<<<<<<< HEAD
# OrbitGuard AI — T-48h Orbital Collision Decision Console

End-to-end human-in-the-loop orbital conjunction triage platform enforcing a strict **T-48h (`time_to_tca >= 2.0` days) temporal firewall** across offline training, batch queue scoring, FastAPI inference, and a 6-screen React mission control console.

Documentation references:
- [docs/techstack.md](docs/techstack.md) — Verified `.venv` & frontend stack, dataset provenance (Zenodo 4463683 drop-in + synthetic benchmark + `data/sample_cdms.csv`), and standalone architectural scope.
- [docs/architecture.md](docs/architecture.md) — Data-flow diagrams, full-precision calibration/parity pipeline, 5-scenario Stability Lab, 13-col audit-hash/DDL schema, and API contracts (including compatibility aliases).

## System Modules

- **`ml/`**:
  - `ml/synthetic_data.py` & `ml/data_loader.py` — Loads real ESA Kelvins CSV (`data/train_data.csv`) or generates the 13,154-event synthetic benchmark (`data/synthetic_kelvins.csv`), drops NaNs across all required columns (incl. `relative_speed`), enforces `truncate_at_cutoff(time_to_tca >= 2.0)`, records `dataset_sha256`, and ships the deterministic `data/sample_cdms.csv` fixture (442 rows / 42 events).
  - `ml/features.py` — 29 leakage-free per-event features with shared `compute_default_max_risk_estimate(risk)` helper.
  - `ml/baselines.py` & `ml/evaluate.py` — Extracted baselines (`PersistenceBaseline`, Logistic Regression, Random Forest), ECE reliability bins, ESA Kelvins score, 1,000x paired bootstrap 95% CIs, Pareto tradeoff sweep, empirical Stability Lab validation, and `python -m ml.evaluate` CLI.
  - `ml/train.py` & `ml/calibration.py` — Disjoint 4-way split (`60/10/15/15`), Platt sigmoid calibration (`XGBLogitAdapter` + `CalibratedClassifierCV`), deterministic `LGBMRegressor`, and 1D boundary calibration heads.
  - `ml/predict.py` & `ml/stability.py` — Full-precision Bayes decision threshold $P \ge 1/(1+R)$ (`resolve_threshold`, `decide_action`, `classify_risk_tier`), signed TreeSHAP attributions, pure-NumPy LightGBM tree evaluation, and batched + single-event 5-scenario Stability Lab perturbations.
- **`db/`**: SQLAlchemy 2.1 ORM (`db/models.py`, `db/repository.py`) and PostgreSQL schema (`db/schema.sql`) with `.env` auto-loading, `postgres://` URL normalization, synchronized descending indexes (`ix_cdm_event_tca`, `ix_audit_created_at`), and 13-column SHA-256 tamper-evident `audit_logs`.
- **`backend/`**: FastAPI + Pydantic v2 API serving `/api/health`, `/api/events`, `/api/events/{event_id}`, `/api/events/{event_id}/replay`, `/api/evaluation`, `/api/audit`, `/api/predict`, `/api/stability`, plus compatibility aliases `POST /api/decision`, `GET /api/evaluate`, `GET /api/replay`, and `GET /api/replay/{event_id}`.
- **`frontend/`**: Vite 6 + React 18 + TypeScript 5.9 + Tailwind CSS console with **Custom Inline React SVG** charts (no `recharts`), 5 views in `frontend/src/views/`, 5 shared widgets in `frontend/src/components/`, global Cost-Ratio Slider (`10:1`–`100:1`), 3 Curated Demo Presets, Dark/Light themes, and Honest-Scope footer.
- **Packaging & Containers**: Isolated Python `3.12` `.venv/`, `pyproject.toml`, `requirements.txt`, `requirements-dev.txt`, `requirements.lock.txt`, `Makefile`, `.env.example`, `.gitignore`, multi-stage `Dockerfile`, and `docker-compose.yml` (`api`, `ui`, optional `postgres` profile).

## Quick Start

```powershell
# 1. Create isolated .venv and install dev dependencies + frontend deps
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
npm --prefix frontend ci

# 2. Train models & verify held-out evaluation report
.venv\Scripts\python.exe -m ml.train
.venv\Scripts\python.exe -m ml.evaluate

# 3. Run full quality checks (pytest isolates DATABASE_URL via tmp_path_factory)
.venv\Scripts\python.exe -m ruff check .
.venv\Scripts\python.exe -m mypy ml db backend
.venv\Scripts\python.exe -m pytest -v --tb=short

# 4. Start FastAPI backend & React console
.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5173
```

Equivalent `Makefile` targets: `setup`, `train`, `evaluate`, `test`, `lint`, `typecheck`, `run-api`, `run-ui`, `build-ui`.

Docker Compose (`docker-compose` v5.5.1+):

```powershell
# SQLite default mode (API :8000, UI :5173)
docker compose up --build

# Optional PostgreSQL profile (configure DATABASE_URL in .env)
docker compose --profile postgres up --build
```
=======
# OrbitGuard AI

Predict Early. Decide Wisely. Protect Space.

OrbitGuard forecasts the final recorded conjunction risk from early ESA CDMs. It reports a separate dangerous-event probability, an advisory manoeuvre recommendation, a calibrated confidence value where supported, and a prediction interval. The backend serves held-out event replay, risk history, explanations, decision simulation and measured benchmarks.

## Start the local backend

Run these commands from the repository root in PowerShell. The checked-in lock records the environment used to produce the model artifacts, on Windows x64 and Python 3.14.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

The existing workspace virtual environment can be used directly with the last command. If the Windows Store alias intercepts `python`, invoke the installed Python executable when creating the virtual environment. On the development laptop that executable is `$env:LOCALAPPDATA\Python\pythoncore-3.14-64\python.exe`. Open [Swagger](http://127.0.0.1:8000/docs) or [health](http://127.0.0.1:8000/health).

## Train from ESA data

The trainer detects the official archive at `data/raw/train_data.zip`. It can acquire the archive with `--download`. An existing copy can be supplied with `--data PATH`. [ESA data](https://kelvins.esa.int/collision-avoidance-challenge/data/) · [Archive catalog and attribution](https://doi.org/10.5281/zenodo.4463683)

```powershell
.\.venv\Scripts\python.exe -m ml.training --download
.\.venv\Scripts\python.exe -m pytest -q
```

Training runs offline when the archive is already on disk. Use `--horizons 48` for the primary model only. The default trains 48, 72, 96 and 120-hour models. `--risk-threshold-log10` changes the research label threshold at training time. The default is `-6`, which corresponds to the ESA benchmark of one in a million. [ESA scoring](https://live.kelvins.esa.int/collision-avoidance-challenge/scoring/)

## Handoff

- [API contract](API_CONTRACT.md), [OpenAPI](docs/openapi.json) and [captured responses](docs/api_examples.json) for frontend integration.
- [Data audit](DATASET_AUDIT.md) and [architecture](ARCHITECTURE.md) for evaluation assumptions and the cutoff policy.
- [Verification results](TEST_RESULTS.md), [benchmark](artifacts/metrics/benchmark.json), [stress tests](artifacts/metrics/reliability.json) and [split manifest](artifacts/metrics/split_manifest.json).
- Local binary model, replay data and preprocessing bundles in `artifacts/models/orbitguard.joblib`. Rebuild this file after a fresh clone.
- SQLite audit database in `artifacts/decisions.sqlite`. Set `ORBITGUARD_AUDIT_DB` to choose another file.

The evaluation target is the risk recorded by the last CDM. The release lacks absolute event chronology, so the benchmark uses seeded event-disjoint partitions. Read the data audit before interpreting retrospective scores or recommendations.

## Neural Knights · StarForge Phase 2

The Decision Stability Lab is available from event detail and the dedicated stability routes. [Phase 2 report](PHASE2_REPORT.md) covers the 48-hour research candidates, their held-out confirmation and the audit of Lab review flags.

Reproduce the research results separately from the Phase 1 artifacts with `python -m ml.phase2`. Generate the validation plots with `python -m scripts.plot_phase2` in an environment with Matplotlib installed. The API uses the original inference dependencies.
>>>>>>> origin/sanjay-backend
