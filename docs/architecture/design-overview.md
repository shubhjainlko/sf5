# OrbitGuard AI — System Architecture (`architecture.md`)

OrbitGuard AI is an end-to-end orbital collision decision-support platform built around a **strict T-48h temporal firewall** (`time_to_tca >= 2.0` days). Every component—offline training, online API inference, Stability Lab perturbations, database persistence, and the 6-screen operator console—enforces the same pre-cutoff boundary.

---

## 1. End-to-End Architecture Diagram

```mermaid
flowchart LR
    subgraph Data["Data & Temporal Firewall"]
        CSV["data/train_data.csv (Zenodo), synthetic_kelvins.csv, or sample_cdms.csv"] --> Loader["ml/data_loader.py (validate + SHA-256)"]
        Loader --> Cutoff["truncate_at_cutoff (time_to_tca >= 2.0d)"]
        Loader --> Targets["extract_event_targets (final TCA risk >= -6.0)"]
    end

    subgraph ML["Training, Evaluation & Inference (ml/)"]
        Cutoff --> Feats["ml/features.py (29 pre-48h features)"]
        Feats --> Split["4-Way Event Split (60% train / 10% es / 15% cal / 15% test)"]
        Split --> XGB["XGBoost Classifier + Platt Sigmoid"]
        Split --> LGBM["LightGBM Regressor (deterministic, Pure-NumPy Eval)"]
        Split --> Base["ml/baselines.py (Persistence, LogReg, RF)"]
        Split --> StabCal["Calibrated Stability Heads (-5.5 / -6.5 / LGBM)"]
        XGB --> Eval["ml/evaluate.py (CIs, ECE, Kelvins, Pareto)"]
        LGBM --> Eval
        Base --> Eval
        StabCal --> Eval
        Eval --> Artifacts["ml/artifacts/model_metadata.json (dataset_sha256) + models"]
    end

    subgraph Serving["FastAPI + DB Layer (db/, backend/)"]
        Artifacts --> Predictor["ConjunctionPredictor (full-precision Bayes 1/(1+R) + TreeSHAP)"]
        Predictor --> BatchStab["precompute_drop_probabilities (Drop-1 / Drop-2)"]
        CSV --> DB["SQLAlchemy ORM (SQLite default / PostgreSQL schema.sql)"]
        BatchStab --> API["FastAPI Router (/api/* + compat aliases)"]
        DB --> API
    end

    subgraph UI["6-Screen Single-Page Console (frontend/)"]
        API --> Tabs["src/views/* + src/components/* (Custom Inline SVG)"]
    end
```

---

## 2. Temporal Firewall & ML Pipeline (`ml/`)

1. **Zero-Leakage Boundary (`ml/data_loader.py`, `ml/features.py`)**:
   - `validate_cdm_schema()` drops NaN rows across all 5 `REQUIRED_CDM_COLUMNS` (`event_id`, `time_to_tca`, `risk`, `miss_distance`, `relative_speed`).
   - `truncate_at_cutoff()` discards every CDM with `time_to_tca < 2.0` before any feature engineering runs (`42,255` post-48h rows removed on the `13,154`-event benchmark; `286` late-discovery events excluded).
   - `compute_default_max_risk_estimate(risk)` computes `float(np.clip(float(risk) + 0.6, -30.0, -0.2))` identically when `max_risk_estimate` is missing or `NaN` across `ml/features.py`, `db/repository.py`, and `backend/schemas.py`.
   - `build_event_features()` computes 29 temporal, orbital, and covariance-shrinkage features strictly over surviving CDMs.
   - `split_event_ids_four_way()` guarantees disjoint `event_id` assignment across `train` (`60%`), `early_stop` (`10%`), `cal` (`15%`), and `test` (`15%`).

2. **Modular Baselines & Evaluation (`ml/baselines.py`, `ml/evaluate.py`, `ml/train.py`)**:
   - `ml/baselines.py` isolates `PersistenceBaseline`, `LogisticRegression` (Platt), `RandomForestClassifier` (Platt), `bayes_cost_threshold()`, and confusion/F2 helpers.
   - `ml/evaluate.py` computes PR-AUC, ROC-AUC, F2, Brier, ECE quantile reliability bins, official ESA Kelvins score, 1,000x paired bootstrap 95% CIs, Pareto cost-ratio tradeoff sweeps (`5:1–150:1`), and empirical Stability Lab error rates. Exposes `python -m ml.evaluate` (`--artifacts-dir`, `--recompute`).
   - `ml/train.py` orchestrates training with `deterministic=True`, `force_row_wise=True`, `n_jobs=1` on `LGBMRegressor` and persists `dataset_sha256` (`f3b40f4adb398ddd92fbc8eaa6c778d8063247d2944fcb5b9a3ee4ea8bc09660`) in `ml/artifacts/model_metadata.json`.

3. **Full-Precision Calibration & Decision Parity (`ml/calibration.py`, `ml/predict.py`)**:
   - Raw `scale_pos_weight = 54.14` training boosts minor-class recall (`uncalibrated Brier = 0.0762`); wrapping `XGBLogitAdapter` (`iteration_range=(0, best_iteration + 1)`) inside `CalibratedClassifierCV(FrozenEstimator(...), method="sigmoid")` achieves calibrated probabilities (`Brier = 0.0163`, `ECE = 0.0052`, `ROC-AUC = 0.9262`).
   - Shared helpers `resolve_threshold()`, `decide_action(prob, threshold)`, and `classify_risk_tier()` compare **full-precision** float probabilities against the exact resolved threshold (4-decimal Bayes rule $1/(1+R)$ for `cost_ratio`, exact clipped float for `threshold_override`), eliminating rounding flips between queue, detail, and Stability Lab (e.g. `EVT-02217` at `0.01956186` and `EVT-08517` at `0.01958809` both stay consistently `SAFE` at `R=50` threshold `0.0196`).
   - `ConjunctionPredictor` pairs XGBoost calibrated probabilities and signed TreeSHAP drivers with `LightGBM` `log10(risk)` regression and symmetric `90%` residual intervals (`±1.645 * residual_std`), evaluated via `_LightGBMTreeEvaluator` in pure NumPy (`max_abs_diff = 0.0`).

4. **5-Scenario Decision Stability Lab (`ml/stability.py`)**:
   - Evaluates flips relative to `Base` across: (1) Drop Latest Pre-48h CDM, (2) Drop Latest Two CDMs (Stale), (3) High-Risk Threshold `-5.5`, (4) High-Risk Threshold `-6.5`, and (5) LightGBM Regressor Alone.
   - Verdicts: **`FIRM`** (`0` flips), **`BORDERLINE`** (`1` secondary flip), **`FRAGILE`** (`>= 1` CDM-drop flip or `>= 2` total flips).
   - Held-out verification (`n = 1,931`): `FIRM` calls (`n = 1,581`) sustain `3.61%` empirical error vs. `57.71%` on `Flagged` calls (`n = 350`), a **`15.99x`** empirical error multiplier (`stability_score = 0.9363`).
   - Startup executes `precompute_drop_probabilities()` once in 2 batched vectorized sweeps for $O(1)$ per-event re-scoring on live cost-ratio changes.

---

## 3. Relational Persistence & Audit Trail (`db/`)

Configured via `.env` (`_load_dotenv_safe()` using `python-dotenv`) and `DATABASE_URL` (defaulting to local SQLite `data/orbitguard.db`; legacy `postgres://` normalized to `postgresql://`; PostgreSQL DDL in `db/schema.sql`):

- **`conjunction_events`**: Primary key `event_id`, `dataset_source`, `total_cdms`, `pre_cutoff_cdms`, retrospective `final_risk`, and `target_high_risk`.
- **`cdm_observations`**: Full pre- and post-cutoff time-series CDMs with descending index `ix_cdm_event_tca (event_id, time_to_tca DESC)`.
- **`event_predictions`**: Cached T-48h probability, LightGBM forecast, decision, risk tier, `stability_status`, `stability_score`, and `threshold_used`.
- **`audit_logs`**: Append-only sign-off ledger with descending index `ix_audit_created_at (created_at DESC)`, `operator_note VARCHAR(512)` / `String(512)`, `action` (`APPROVE` / `OVERRIDE`), `cost_ratio`, `model_version`, and `data_hash` — a deterministic **SHA-256 over all 13 canonical `ALL_CDM_COLUMNS`** on sorted pre-48h CDM rows.

---

## 4. Backend API Contract (`backend/main.py`, `backend/router.py`, `backend/schemas.py`)

`backend/main.py` enables CORS for `localhost:5173`, `127.0.0.1:5173`, `localhost:4173`, `127.0.0.1:4173`, plus optional comma-separated `CORS_ORIGINS`.

| Method & Route | Purpose |
| :--- | :--- |
| `GET /api/health` | Service status, DB dialect, `cutoff_hours` (`48.0`), default threshold (`0.0196`), and benchmark metrics. |
| `GET /api/events` | Paginated conjunction queue with `filter=all|flagged|manoeuvre|safe`, `search`, live `cost_ratio` re-scoring, `flagged_count`, and `curated_demos`. |
| `GET /api/events/{event_id}` | Pre-48h CDM trajectory (post-48h rows stripped & counted), TreeSHAP drivers, 90% CI, Persistence comparison, 5-check Stability Lab, and 13-col SHA-256 `data_hash`. |
| `GET /api/events/{event_id}/replay` | Post-48h CDM trajectory (`time_to_tca < 2.0`), final TCA risk, and ground-truth outcome label for **Mission Replay**. |
| `GET /api/evaluation` | 5-model benchmark table, 1,000x bootstrap 95% CIs, Pareto tradeoff curve (`5:1–150:1`), reliability bins, and empirical stability rates. |
| `POST /api/audit` / `GET /api/audit` | Persist and retrieve `APPROVE` / `OVERRIDE` sign-offs stamped with server-computed 13-col `data_hash` and `model_version`. |
| `POST /api/predict` | Standalone live inference proving runtime T-48h truncation on arbitrary submitted CDMs. |
| `POST /api/stability` | Live 5-scenario perturbation analysis on any stored event or custom CDM payload. |
| `POST /api/decision` | Compatibility alias delegating to `POST /api/audit`. |
| `GET /api/evaluate` | Compatibility alias delegating to `GET /api/evaluation`. |
| `GET /api/replay` / `GET /api/replay/{event_id}` | Compatibility aliases delegating to `GET /api/events/{event_id}/replay` (`?event_id=...` optional on `/api/replay`). |

---

## 5. Single-Page 6-Screen UI Architecture (`frontend/src/`)

Navigation runs in a unified single-page tab shell (`frontend/src/App.tsx`) defaulting to **Event View** with a globally synchronized **Cost-Ratio Slider (`10:1`–`100:1`)**, **3 Hero Demo Presets**, Dark/Light theme toggle, and a non-dismissible **Honest-Scope Disclosure** footer. All charts use **pure Custom Inline React SVG** (no `recharts`).

- **Reusable Widgets (`frontend/src/components/`)**: `ThemeToggle.tsx`, `EconomicsPanel.tsx`, `EventList.tsx`, `EventDetail.tsx`, `RiskTimelineChart.tsx`.
- **Views (`frontend/src/views/`)**:
  1. **Event View (`EventDetail.tsx` + `EventList.tsx` + `RiskTimelineChart.tsx`)**: Left triage queue; frozen Risk History SVG chart (`Hidden from Model` `< 2.0d` zone, `◆ ±90% CI`), signed TreeSHAP bars, and Decision-First right rail.
  2. **Mission Control (`views/MissionControlView.tsx`)**: Fleet KPIs, 3 Curated Demo Spotlights, searchable Fleet Triage Table, and live `POST /api/predict` T-48h Firewall Probe.
  3. **Mission Replay (`views/MissionReplayView.tsx`)**: 3-step progression (`Frozen at T-48h` → `Model Decision` → `Reveal TCA`) with SVG-masked dashed reveal and `REPLAY SCORECARD`.
  4. **Decision Stability Lab (`views/StabilityLabView.tsx`)**: 4-column telemetry table paired with held-out Empirical Validation bar.
  5. **Evaluation & Trade-off (`views/EvaluationView.tsx`)**: 5-model benchmark table with 95% bootstrap CIs and live Cost-Ratio Pareto SVG curve.
  6. **Audit Log (`views/AuditLogView.tsx`)**: Chronological sign-off ledger with click-to-inspect navigation back to `Event View`.
