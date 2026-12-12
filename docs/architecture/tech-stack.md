# OrbitGuard AI — Technology Stack (`techstack.md`)

**Status:** Frozen Standalone Reference (`db/` + `ml/` + `backend/` + `frontend/`)  
**Model Version:** `orbitguard-xgb-platt-lgbm-v2`  
**3D Globe Decision:** **Dropped 7-Blocks/Kepler CesiumJS 3D fork** in favor of this self-contained standalone stack with zero external CDN runtime dependencies. *(A 3D orbital intersection viewer remains an optional post-MVP extension if Keplerian ephemeris fields are introduced.)*

---

## 1. Environment, Packaging & Runtime (`pyproject.toml`, `.venv/`)

- **Isolated Virtual Environment (`.venv/`)**: Python `3.12.10` (`>=3.11` in `pyproject.toml`) created without `--system-site-packages` (50 installed packages, zero global `torch`/`langsmith` leakage).
- **Dependency Manifests**:
  - `requirements.txt` — 13 runtime ranges (`scikit-learn>=1.6.0,<2.0.0` required for `sklearn.frozen.FrozenEstimator`).
  - `requirements-dev.txt` — `-r requirements.txt` plus `pytest>=8.3.0`, `httpx>=0.27.0`, `ruff>=0.8.0`, `mypy>=1.11.0`.
  - `requirements.lock.txt` — UTF-8 exact freeze of the clean `.venv/` (51 lines).
  - `pyproject.toml` — PEP 621 `dependencies` + `[project.optional-dependencies]` `dev`, plus `[tool.pytest.ini_options]`, `[tool.ruff]` (`line-length = 100`, `extend-exclude`), and `[tool.mypy]` (`strict = true`).
- **Dev & Container Tooling**: `Makefile` (`setup`, `train`, `evaluate`, `test`, `lint`, `typecheck`, `run-api`, `run-ui`, `build-ui`), `.env.example`, `.gitignore`, multi-stage `Dockerfile` (`frontend-builder`, `ui`, `api`), and `docker-compose.yml` (`api`, `ui`, optional `postgres` profile with `pg_isready` healthcheck, Compose v5.5.1 compatible).

---

## 2. ML Layer (`ml/`)

| Component | Locked Version / Library | Role & Justification |
| :--- | :--- | :--- |
| Language Runtime | Python `3.12.10` (`>=3.11`) | Fast scientific stack with strict type annotations (`from __future__ import annotations`). |
| Tabular Data & Array Core | `pandas 3.1.2`, `numpy 2.5.5` | Vectorized T-48h cutoff filtering, NaN validation across all 5 `REQUIRED_CDM_COLUMNS` (incl. `relative_speed`), covariance volume kinematics, and 29 engineered features (`FEATURE_COLUMNS`). |
| Primary Risk Classifier | `xgboost 3.4.1` (`XGBClassifier`) + `scikit-learn 1.10.0` (`CalibratedClassifierCV` + `FrozenEstimator`) | `scale_pos_weight = 54.14` balanced classifier wrapped in `XGBLogitAdapter` for disjoint `cal_df` Platt sigmoid calibration (test Brier `0.0762 -> 0.0163`, `ECE = 0.0052`, `ROC-AUC = 0.9262`). |
| Continuous Risk Forecaster | `lightgbm 4.7.0` (`LGBMRegressor`) + Pure-NumPy `_LightGBMTreeEvaluator` | Deterministic training (`deterministic=True`, `force_row_wise=True`, `n_jobs=1`) predicting final `log10(risk)` with `±90% CI` bounds (`1.645 * residual_std`). Inference evaluates exported trees (`booster.dump_model()`) in pure NumPy (`max_abs_diff = 0.0` vs `lgb.Booster(..., num_threads=1)`). |
| Explainability & Stability Calibration | XGBoost TreeSHAP (`pred_contribs=True`) + 1D Platt Heads (`fit_platt_1d` / `eval_platt_1d`) | Exact margin-additive log-odds feature attributions (`iteration_range=(0, best_iteration + 1)`) plus `cal_df`-calibrated stability boundary heads (`threshold_minus_55`, `threshold_minus_65`, `lgbm_risk_to_prob`). |
| Modular Baselines & Evaluation | `ml/baselines.py`, `ml/evaluate.py`, `joblib 1.6.0` | Extracted `PersistenceBaseline`, `LogisticRegression`, `RandomForestClassifier`, `bayes_cost_threshold`, 1,000x paired bootstrap 95% CIs, ESA Kelvins scoring ($\text{MSE}_{\text{high}} / F_2^2$), Pareto tradeoff sweep, and `python -m ml.evaluate` CLI (`--artifacts-dir`, `--recompute`). |
| Parity Helpers | `ml/features.py`, `ml/predict.py`, `ml/stability.py` | Shared `compute_default_max_risk_estimate(risk)` (`clip(risk + 0.6, -30.0, -0.2)`), `resolve_threshold()`, `decide_action()`, and `classify_risk_tier()` operating on full-precision `manoeuvre_probability` across queue, detail, and Stability Lab. |

---

## 3. Dataset Configuration & Provenance (`data/`)

- **Primary Drop-In Archive (`data/train_data.csv`)**: Supports the full **ESA Kelvins Collision Avoidance Challenge** dataset (Zenodo record `4463683`) automatically when `data/train_data.csv` is placed in `data/`.
- **Verified Benchmark Generator (`data/synthetic_kelvins.csv`)**: When `data/train_data.csv` is absent, `ml/synthetic_data.py` generates a `13,154`-event, `131,990`-CDM benchmark (`12,868` events predictable at `>= 2.0` days, `286` late-discovery events excluded, `42,255` post-48h CDM rows stripped).
- **CI/Test Fixture (`data/sample_cdms.csv` + `data/.gitkeep`)**: Deterministic `442`-row, `42`-event fixture (kept tracked in `.gitignore` via `!data/sample_cdms.csv` and `!data/.gitkeep`) covering low-risk FIRM, rising/high-risk, borderline/fragile (incl. `EVT-02217`, `EVT-08517`), and late-only `< 2.0d` events.
- **Provenance & Fast Subset**: `ml/artifacts/model_metadata.json` records `dataset_sha256` (`f3b40f4adb398ddd92fbc8eaa6c778d8063247d2944fcb5b9a3ee4ea8bc09660`). `load_cdm_dataset(max_events=...)` and `python -m ml.train --max-events 2449` provide stratified subsampling via `subset_events_stratified()`.

---

## 4. Persistence Layer (`db/`)

| Component | Technology | Role & Justification |
| :--- | :--- | :--- |
| ORM & Database Engine | `SQLAlchemy 2.1.10`, `psycopg2-binary 2.9.13`, `python-dotenv 1.2.4` | Auto-loads `.env` safely (`_load_dotenv_safe()`), normalizes legacy `postgres://` URLs to `postgresql://`, and supports local SQLite (`data/orbitguard.db`) or PostgreSQL via `DATABASE_URL`. |
| Schema Synchronization | `db/schema.sql`, `db/models.py` | 4 relational tables (`conjunction_events`, `cdm_observations`, `event_predictions`, `audit_logs`) with aligned `ix_cdm_event_tca (event_id, time_to_tca DESC)`, `ix_audit_created_at (created_at DESC)`, `operator_note VARCHAR(512)` / `String(512)`, and matching SQLite/PostgreSQL `server_default`s. |
| Audit Integrity | Python `hashlib.sha256` (`compute_pre_cutoff_data_hash`) | Deterministic SHA-256 fingerprint over **all 13 canonical `ALL_CDM_COLUMNS`** on sorted pre-48h CDM rows, sharing `compute_default_max_risk_estimate(risk)` and `OPTIONAL_NUMERIC_DEFAULTS` with `ml/features.py`. |

---

## 5. Backend API Layer (`backend/`)

| Component | Locked Version / Library | Role & Justification |
| :--- | :--- | :--- |
| Web Framework & ASGI Server | `fastapi 0.168.0`, `uvicorn 0.56.0` | Single startup lifespan loads artifacts, syncs DB, caches `12,868` predictions and vectorized drop-1/drop-2 stability sweeps (`precompute_drop_probabilities`). Supports `CORS_ORIGINS` env var plus `localhost:5173`, `127.0.0.1:5173`, `localhost:4173`, and `127.0.0.1:4173`. |
| Schema Validation | `pydantic 2.14.4` (`backend/schemas.py`) | Strict runtime JSON contract (`time_to_tca >= 0`, `-35 <= risk <= 0`, cost ratio `1..500`); `CDMRecord` delegates missing/null `max_risk_estimate` and optional covariance defaults directly to `ml.features`. |
| Decision Parity & Route Aliases | `backend/router.py` | Evaluates decisions via `ml.predict.decide_action` / `classify_risk_tier` on full-precision probabilities and exact threshold. Preserves all canonical `/api/*` routes plus compatibility aliases `POST /api/decision`, `GET /api/evaluate`, `GET /api/replay` (`?event_id=`), and `GET /api/replay/{event_id}`. |

---

## 6. Frontend Layer (`frontend/`)

| Component | Version / Library | Role & Justification |
| :--- | :--- | :--- |
| Runtime & Build Toolchain | Node `v24.19.0`, npm `12.2.3`, `react ^18.3.1`, `vite 6.4.6` (`^6.0.3`), `typescript 5.9.3` (`^5.7.2`) | Single-page 6-tab operator shell compiled under strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`). |
| Directory Structure | `frontend/src/views/` + `frontend/src/components/` | 5 page views in `src/views/` (`MissionControlView`, `MissionReplayView`, `StabilityLabView`, `EvaluationView`, `AuditLogView`) and 5 reusable widgets in `src/components/` (`ThemeToggle`, `EconomicsPanel`, `EventList`, `EventDetail`, `RiskTimelineChart`). |
| Styling, Theme & Icons | `tailwindcss ^3.4.17` (`darkMode: "class"`), `lucide-react ^0.468.0` | Class-based **Dark Mode (Default)** and **Light Mode** backed by `:root`/`.dark` CSS custom properties, `orbitguard-theme` `localStorage` persistence, `44×44px` `ThemeToggle`, `tabular-nums`, and WCAG AA contrast tokens. |
| Visualizations (Custom Inline SVG) | **Custom Inline React SVG** (`RiskTimelineChart.tsx`, `EvaluationView.tsx`) — *intentionally replaces `recharts`* | **Do NOT install `recharts` or conflicting charting packages.** Zero-dependency theme-reactive SVGs with `rgba(...)` T-48h `< 2.0d` post-cutoff shading, `◆ ±90% CI` markers, CSS-masked Mission Replay animations, and Pareto crosshairs. |

---

## 7. Testing & Verification Tooling

| Check | Tool (Locked Version) | Command |
| :--- | :--- | :--- |
| Backend & ML Suite | `pytest 9.2.0`, `httpx 0.29.0` | `.venv\Scripts\python.exe -m pytest -v --tb=short` (`tests/test_api.py` isolates `DATABASE_URL` in `tmp_path_factory`) |
| Python Lint | `ruff 0.17.7` | `.venv\Scripts\python.exe -m ruff check .` |
| Python Strict Typecheck | `mypy 2.4.1` | `.venv\Scripts\python.exe -m mypy ml db backend` |
| TypeScript Verification | `tsc --noEmit` (`5.9.3`) | `npm --prefix frontend run typecheck` |
| Production Frontend Bundle | `vite build` (`6.4.6`) | `npm --prefix frontend run build` |
| Browser Visual Verification | Chrome DevTools (`1366×768` & `1920×1080`) | Live inspection across all 6 screens against `uvicorn` (`:8000`) and `vite` (`:5173`). |
