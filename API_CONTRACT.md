# OrbitGuard AI API contract

The local base URL is `http://127.0.0.1:8000`. Interactive schemas are at `/docs` and the machine-readable contract is at `/openapi.json`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health`, `/api/health` | Service readiness, dataset provenance, and ESA eligibility counts |
| GET | `/api/v1/evaluate`, `/api/evaluate` | Persisted SQLite `evaluation_runs` benchmark, LOMO, Stability Lab, multi-tier policy & workload triage |
| GET | `/api/v1/dashboard` | Available horizons, held-out event count and frozen benchmark summary |
| GET | `/api/v1/events` | Held-out event search and pagination |
| GET | `/api/v1/events/{event_id}` | Advisory prediction |
| GET | `/api/v1/events/{event_id}/history` | Eligible CDM risk history |
| POST | `/api/v1/predict` | Forecast a catalog event or a supplied CDM sequence |
| POST | `/api/v1/ingest/preview` | Validate a raw CSV and preview event-level diagnostics |
| POST | `/api/v1/forecast` | Assess a submitted JSON CDM history at all four horizons |
| POST | `/api/v1/forecast/csv` | Assess one selected event in a validated raw CSV at all four horizons |
| GET | `/api/v1/models` | Model versions, feature schemas and horizons |
| GET | `/api/v1/metrics` | Frozen benchmark by horizon |
| GET | `/api/v1/events/{event_id}/explanation` | Signed local feature contributions |
| POST | `/api/v1/decision/simulate` | Threshold or relative-cost sweep on validation events |
| GET | `/api/v1/events/{event_id}/replay` | History and prediction before outcome reveal |
| GET | `/api/v1/events/{event_id}/outcome` | Reveal the recorded final risk separately |
| GET | `/api/v1/data-quality` | Dataset audit and warning definitions |
| GET | `/api/v1/reliability` | Held-out stress tests |
| GET | `/api/v1/events/{event_id}/forecast` | Forecast across available horizons |
| GET | `/api/v1/events/{event_id}/stability` | Decision Stability Lab for a catalog history |
| POST | `/api/v1/stability/simulate` | Seeded Lab simulation for a catalog or submitted history |
| GET | `/api/v1/stability/metrics` | Review workload and error analysis |
| POST | `/api/v1/decisions/{audit_id}/operator` | Simulate approval or record an override |
| GET | `/api/v1/decisions/{audit_id}/operator` | Read the persisted operator decision |
| GET | `/api/v1/audit` | Browse recorded advisories and operator decisions |
| GET | `/api/v1/decisions/{audit_id}/assessment` | Download a printable HTML assessment |
| GET | `/api/v1/policies` | List agency-style and custom policy presets |
| POST | `/api/v1/policies/evaluate` | Evaluate policy on held-out test set (cached in SQLite `policy_evaluations`) |
| GET | `/api/v1/events/{event_id}/decision` | Policy-aware event recommendation and tier (`MANOEUVRE`, `WATCH`, `NO_MANOEUVRE`) |
| GET | `/api/v1/workload/summary` | Workload at target recall (90/95/99%) and alert reduction with bootstrap CIs |
| GET | `/api/v1/workload/gain-curve` | Cumulative gain-curve coordinates for OrbitGuard, baseline, and random |
| POST | `/api/v1/workload/simulate` | Simulate analyst review capacity in `(0, 1]` and missed dangerous events |
| GET | `/api/v1/selective/curve` | Risk-coverage curve (Ours vs. persistence proxy) and AURC with 95% CIs |
| POST | `/api/v1/selective/operating-point` | Validation-fitted trust cutoff for target missed-threat or max escalation rate |

Risk ending in `_log10` is log base 10. Risk ending in `_probability` is on the 0–1 probability scale. `dangerous_event_probability` forecasts whether the final recorded CDM risk meets the research threshold. `recommendation_confidence` is the calibrated probability of the class corresponding to the recommended action, when calibration is available. A cost-sensitive recommendation can have confidence below 0.5. Time fields ending in `_hours` are measured in hours.

## 48-hour classifier release and analytics

The active 48-hour advisory classifier is `catboost_persistence_gate`, version `og-phase4c-6bcce1e51daf-48h`. It uses the frozen post-gate sigmoid calibration and the full-precision action threshold `0.06099217107438958`. The physical threshold defining a dangerous **final recorded CDM risk** is separately `-6` log₁₀. The continuous risk and interval fields still come from the original 48h residual model. `/models` includes the retained `regression_model_version` and the frozen ordered `classifier_features` for the composite model. Its `classifier_release_status` is `active`, `legacy` after explicit rollback, or `fallback` after release validation fails.

The 48-hour `explanation` uses `tree_shap_catboost` in raw log-odds units. `reference_output` and SHAP contributions describe the CatBoost component. The additive `catboost_persistence_gate` object shows the component probability and sigmoid, the persistence probability and weight, the pre-final-calibration blend, the gate delta and the final sigmoid delta. `catboost_raw_log_odds` is the reference plus `displayed_shap_sum` and `remaining_shap_sum`. The final calibrated gate probability matches `dangerous_event_probability`.

`GET /metrics` preserves `horizons` as the original Phase 1 internal holdout. The active release adds `locked_classifier_evaluation` from the frozen 2,167-event risk-enriched ESA competition test and its paired uncertainty artifact. `GET /dashboard` labels its benchmark scope and shows the active 48h version separately. `GET /reliability` and `/stability/metrics` continue to expose historical benchmarks. The live Lab runs the active classifier and inherits historical review rules for the retained interval. Those historical figures describe their recorded model versions. The active 48h cost simulator uses the separately labeled Phase 4C development out-of-fold evidence.

The locked evaluation is event-disjoint within the same ESA collection. Held-mission development results were mixed. The retained 48h regression has known tail-error limitations. Display the observed **82.42%** and nominal **90%** interval coverage together from `locked_classifier_evaluation.retained_interval_coverage` and `retained_interval_nominal_coverage`. Per-event intervals estimate uncertainty in continuous final recorded log₁₀ CDM risk. Their nominal coverage is a method target. Recommendations remain advisory and require simulated operator approval. [Deployment and rollback](docs/PHASE4D_DEPLOYMENT.md)

Use separate UI labels for **calibrated dangerous-event probability**, **continuous risk interval** and **decision stability**. The probability estimates whether final recorded risk meets the danger threshold. The decision stability score gives the fraction of valid, distinct observation scenarios that preserve the original advisory, when at least three can be scored. Show unavailable stability as insufficient evidence. Review flags support sensitivity analysis and human triage. Display the Phase 4F development analysis and historical stability metrics with their cohort labels. [Stability validation report](docs/reports/stability-validation.md)

## Requests and responses

The default horizon is 48 hours before TCA. The other supported horizons are 72, 96 and 120 hours when trained artifacts are available. All cutoffs are inclusive. On an event catalog, the event ID is a string, including IDs composed entirely of digits.

- `GET /events` accepts `q` for an event ID substring, `risk=all|elevated|below_threshold`, `limit=1..100` (default 25), `offset` (default 0), and `horizon_hours`. The risk filter uses the latest eligible observed risk and the model's physical research threshold. `total` is the count after filtering. `demo_presets` returns the three deterministically selected preset IDs (`low_risk`, `rising_risk`, `fragile`) and their provenance `sources` (`esa_kelvins_held_out` or `synthetic_demo_catalog`).
- `GET /events/{event_id}` accepts optional `horizon_hours`, `include_explanation` (default true), and optional `cost_ratio` (`> 0`) to evaluate the cost-sensitive threshold $1 / (1 + R)$ on demand.
- `POST /predict` accepts `event_id`, optional `horizon_hours`, and optional `include_explanation` (default true). Supply `observations` to forecast a custom series. Omit it for the held-out catalog. Each observation uses ESA `time_to_tca` in days, `risk` in log10 units, `miss_distance` in meters and `relative_speed` in m/s. Missing measurement values may be `null`. The allowable covariance and object fields follow the [ESA units](https://kelvins.esa.int/collision-avoidance-challenge/data/).
- The prediction includes `model_version`, `horizon_hours`, `cutoff_time_to_tca_hours`, both risk scales, the danger probability, the confidence, `prediction_interval`, `recommendation`, both thresholds, quality warning codes, `human_review_required`, `review_flag` (Stability Lab flag), `explanation` and `audit_id`.
- Use `GET /events/{event_id}/replay` for a blind demonstration. It provides the latest-CDM baseline, eligible history and prediction. Make the explicit request to its `outcome_url` (or pass `reveal=true` on `/api/replay/{event_id}`) when the judge asks to reveal the recorded outcome and sealed `post_cutoff_cdms`.
- `POST /decision/simulate` accepts `horizon_hours`, positive `miss_cost` and `unnecessary_cost`, and up to 100 `thresholds` from 0 to 1. It returns validation-only confusion matrices, counts, precision, recall and cost. The recommendation confidence reflects the supported class probability even when cost-sensitive actions choose a class below 0.5.
- `GET /events/{event_id}/forecast` returns entries for trained horizons with either a prediction or `insufficient_history`. `GET /data-quality` maps warning codes to human-readable messages.

The [OpenAPI export](docs/openapi.json) defines the typed schemas. [Captured HTTP responses](docs/api_examples.json) cover the historical replay and fixture upload workflows, operator actions, assessment exports and errors. Both the schema and API responses are served locally. The optional interactive Swagger UI loads its standard static assets from a CDN.

## Review and approval

The `review` object is additive. `mandatory_human_approval` is true for every advisory. An operator records a simulated approval or override under the prediction's audit ID. `priority_review` and `stability_lab_review_required` reflect the same diagnostic flag from the active Lab rules. The Lab measures robustness to the tested perturbations and its frozen evaluation showed limited sensitivity to dangerous misses.

`review.uncertainty_warning` and `uncertainty_warning_codes` retain the interval warnings. `review.data_quality_warnings` contains significant input and calibration quality codes. `review.reasons` combines the original warning codes and the Lab's reasons. `recommendation`, `dangerous_event_probability`, `observation_stability` and `recommendation_confidence` are also present in the review object for display. Their original fields and meanings are preserved. Use these values independently when showing the advisory action, calibrated probability of a dangerous **final recorded CDM risk**, scenario agreement, and confidence in the supported action.

The original top-level `human_review_required` remains a broad warning flag. The current intervals exceed its legacy width threshold. Use `review.priority_review` for diagnostic triage and `review.mandatory_human_approval` for the operator workflow.

## Custom CSV and JSON forecasts

Send the [example CSV](docs/example_cdm_fixture.csv) as raw request bytes with `Content-Type: text/csv`. It contains explicitly synthetic test fixtures. The CSV requires the header columns `event_id`, `time_to_tca` and `risk`. Optional headers are the remaining fields declared by `CDMInput`. Blank measurements and blank risk values represent missing observations. Relative time-to-TCA is measured in days and `risk` is log₁₀ probability. Header names are case-sensitive. Unknown and repeated header names fail validation. The service accepts UTF-8 with or without a BOM.

1. `POST /ingest/preview` validates the CSV and returns its SHA-256, missing optional columns, row and field validation errors, and diagnostics per event. Eligibility counts exclude exact duplicate CDMs after normalization. `additional_rows_at_tied_times` counts additional distinct rows with the same event time. Preview succeeds with `valid: false` for row errors. Malformed files and invalid headers return HTTP 422. Preview works without a model and creates no audit records.
2. If `valid` is true, select an `event_id` from the preview and send the same bytes to `POST /forecast/csv?event_id=...`. The service validates the bytes again and computes the raw file hash itself. Use the JSON `POST /forecast` with `event_id` and `observations` if the client already has validated observations. Both routes accept optional `include_explanation`, default `false`. Uploaded files are processed in memory.
3. The forecast returns 48h, 72h, 96h and 120h entries. Each entry contains `status`, `eligible_cdm_count`, the latest usable observed risk and its persistence estimate in log₁₀ units. A `ready` entry contains the full existing `prediction` schema with a new audit ID. `insufficient_history` means the horizon has no usable eligible risk. `model_unavailable` means an individual trained horizon is absent. These two statuses carry `prediction: null`. If the entire bundle is absent, the request returns HTTP 503. Available forecasts are committed together. There are no audit rows for unavailable horizons.

`test-fixture-alpha` exercises all four horizons. `test-fixture-beta` exercises mixed availability. Use the preview to populate selectors and call forecast when the operator requests scoring. Catalog prediction and forecast GETs also create audit rows when they serve new advisories. Browse with the catalog, history and stability routes where possible.

Default limits are 524,288 bytes and 1,000 records for CSV, and 2,097,152 bytes for other POST bodies under `/api/v1`. Set `ORBITGUARD_CSV_MAX_BYTES`, `ORBITGUARD_CSV_MAX_ROWS` or `ORBITGUARD_JSON_MAX_BYTES` before starting the service to change the bounds. The JSON `observations` schema retains its 1,000-item limit.

## Decision Stability Lab

Existing prediction fields retain their types and forecast meanings. Prediction responses add a `stability` summary, and `data_quality_warnings` can include new Lab codes. `human_review_required` includes both the original quality checks and the Lab's review flags. Display `stability.observation_stability` and `recommendation_confidence` as separate quantities.

The event stability route accepts `horizon_hours` and works at all four trained horizons. A simulation request can specify a seed and a list of up to eight miss-to-false-positive cost ratios. Omit `observations` to use a catalog history, or submit the same CDM list accepted by `POST /predict`. An empty `cost_ratios` list requests observation scenarios only.

```json
{"event_id":"349","horizon_hours":48,"seed":7,"cost_ratios":[5,20,40]}
```

The observation scenarios remove the latest message, run two seeded CDM subsamples, mask noncritical measurements, perturb recorded risk with synthetic uniform jitter of up to ±0.3 log₁₀ units, and omit observations within 24 hours of the cutoff. Every scenario starts from eligible CDMs. The response records original and scenario probabilities and recommendations, probability change, flips, and warnings. Only distinct changed histories with a usable prediction contribute to agreement. `unchanged`, `duplicate` and `insufficient_history` describe excluded cases. Agreement is null below three valid scenarios.

Cost scenarios vary the validation-selected action threshold while preserving the original probability. They are excluded from observation agreement. `/stability/metrics` exposes the development-holdout assessment and retrospective frozen Phase 1 replay statistics. `/metrics` and `/reliability` continue to serve the original frozen benchmarks.

## Simulated operator decisions

Use the `audit_id` from a prediction. An approval records the model's recommendation. An override requires the opposite recommendation and a nonblank reason. Both actions store advisory records. The response includes the original recommendation, model version, recorded time, cutoff, thresholds, cost settings and stability snapshot. Older audit rows can have a null stability snapshot.

```json
{"action":"approve"}
```

```json
{"action":"override","decision":"NO_MANOEUVRE","reason":"Simulated analyst review identified unresolved CDM quality concerns."}
```

Repeat an identical POST to retrieve the recorded decision. A conflicting decision for the same audit ID returns HTTP 409. A new forecast creates a new audit ID and allows a new decision.

## Audit history and assessment exports

Use `GET /audit?offset=0&limit=25` and optional `event_id` to browse advisories newest first. `limit` is 1–100. The response includes prediction time in UTC, model version, horizon, data source, input provenance where available, stability and review reasons, and operator action and rationale when recorded. Legacy entries are retained and may have null provenance or missing assessment snapshot fields.

The historical ESA histories use relative time-to-TCA. Label frontend orbit sketches as illustrative and keep them visually distinct from measured CDM history and risk forecasts. UTC audit timestamps refer to the advisory record creation time.

The raw SHA-256 covers the exact selected upload bytes, including other events and post-cutoff rows in the same file. The eligible-observation SHA-256 covers only the selected event's cutoff-eligible observations. Version `orbitguard-cdm-v1` serializes the declared field order, numeric values as JSON numbers, missing values as `null`, and object type as text. Exact duplicate normalized rows are collapsed using the same feature boundary. Rows are ordered by descending time remaining, with source order preserved for distinct rows tied in time. Only additions, deletions or changes to eligible observations affect the eligible digest. The feature pipeline version records the SHA-256 of the feature module. Horizon and model version are stored independently with each advisory.

Download `GET /decisions/{audit_id}/assessment` as `text/html`. The attachment contains the persisted advisory snapshot and current operator decision. It omits the observed final CDM outcome by default. To explicitly reveal a held-out outcome and enable an outcome-inclusive assessment, call `GET /events/{event_id}/outcome?audit_id={audit_id}` with the matching catalog advisory. Then request `/decisions/{audit_id}/assessment?include_outcome=true`. The ordinary outcome URL still works without an audit ID. Custom submissions have no associated recorded outcome, even when their event ID matches an ESA catalog entry.

## Error responses

Failures use `{"error":{"code":"…","message":"…"}}`. Input validation also includes `fields` with the location and reason.

| HTTP | Codes | Handling |
| --- | --- | --- |
| 404 | `EVENT_NOT_FOUND`, `AUDIT_RECORD_NOT_FOUND` | Select a known event or audit record |
| 409 | `OPERATOR_DECISION_EXISTS`, `OUTCOME_NOT_REVEALED` | Show the existing decision or request an explicit audit-linked reveal |
| 413 | `CSV_LIMIT_EXCEEDED`, `REQUEST_TOO_LARGE` | Reduce the upload size or record count |
| 415 | `CSV_CONTENT_TYPE_REQUIRED` | Send UTF-8 CSV bytes with `Content-Type: text/csv` |
| 422 | `INVALID_REQUEST`, `INVALID_CSV`, `INVALID_HORIZON`, `INSUFFICIENT_HISTORY`, `INVALID_OPERATOR_DECISION` | Fix the request or display the cutoff or decision error |
| 500 | `SERVER_ERROR` | Show a generic service error. Diagnostic details stay in the backend log |
| 503 | `MODEL_UNAVAILABLE`, `HORIZON_UNAVAILABLE`, `AUDIT_UNAVAILABLE`, `METRICS_UNAVAILABLE` | Display an unavailable state |

`/health`, `/dashboard` and `/models` expose readiness even before artifacts are loaded. `/health` uses HTTP 200 for a reachable service. It reports `degraded` when a core serving horizon, audit storage, or the configured release is unavailable. Optional analytical artifacts can be unavailable while core prediction is healthy.

The 48-hour event catalog supports `advisory=manoeuvre` and `advisory=no_manoeuvre`. An optional `decision_threshold` in [0, 1] simulates a list threshold. The default uses the frozen threshold. `risk` still filters by latest observed risk. `advisory_manoeuvre_count` counts the full 48-hour catalog at the requested threshold. `predicted_final_risk_log10` is the forecast where available.

Audit history includes the stored dangerous-event probability, decision threshold, and advisory cost inputs. The log10 forecast is nullable for older records without a stored forecast snapshot.

The health response flags `leadtime_available` and `selective_operating_point_available` indicate whether the corresponding optional artifacts loaded. A cached lead-time summary can remain available without the lead-time artifact.

## Policy Presets

`GET /api/v1/policies` reads `config/policies.yaml` (`kelvins_esa`, `nasa_cara`, `custom`). `POST /api/v1/policies/evaluate` runs held-out test evaluation with 1,000-resample event bootstrap 95% CIs and caches runs in `policy_evaluations` keyed by `(policy_id, model_version, data_hash, split_name, cost_ratio, red_log10, watch_log10)`. Policies with fewer than 30 test positives flag `low_statistical_power: true` (`status: "insufficient_positives"` at zero positives). `GET /api/v1/events/{event_id}/decision?policy={id}&cost_ratio={R}` returns `{decision, tier, p_high, p_watch, threshold_used, confidence, estimation_mode, source_note, advisory_notice}`, where `WATCH` counts as `NO_MANOEUVRE` in binary metrics and custom thresholds use the validation residual CDF regression estimate.

## Workload Reduction

`GET /api/v1/events` includes `priority_rank` (1-based rank ordered by calibrated $P(\text{high-risk})$) and `priority_score` for 48h held-out events. `GET /api/v1/workload/summary` and `/api/v1/workload/gain-curve` evaluate the test set under the selected policy with deterministic `(-score, event_id)` + tie-group averaging and persist seeded 1,000-resample bootstrap runs in `workload_runs`. `POST /api/v1/workload/simulate` rejects `capacity_fraction` outside `(0, 1]` with HTTP 422 and omits `hours_saved` (`null`) unless `minutes_per_event` is supplied.

## Selective Decisions (`ESCALATE`)

`GET /api/v1/events/{event_id}/decision` includes `outcome` (`MANOEUVRE`, `NO_MANOEUVRE`, `ESCALATE`), `binary_decision`, `trust` (`1 - P(error)`), and plain-English `reasons` (`[{code, text}]`), while `decision_audit` and `GET /api/v1/audit` record `trust`, `outcome`, and `reasons`. `GET /api/v1/selective/curve` caches held-out test risk-coverage curves and AURC with 95% CIs in `selective_runs`, and `POST /api/v1/selective/operating-point` fits the trust threshold strictly on cross-fitted validation events.

## Earliest Trusted Decision Time (Cutoff Sweep)

`POST /api/v1/leadtime/run` and `GET /api/v1/leadtime/summary` evaluate stacked LightGBM + calibrated XGBoost models across cutoffs `C = {6, 5, 4, 3, 2}` days at validation-matched false-alarm budget against the persistence baseline, persisting held-out test results and 1,000-resample event bootstrap 95% CIs across both all-available and common-subset cohorts in `leadtime_runs` (keyed by `model_version`, `data_hash`). `GET /api/v1/events/{event_id}/leadtime` returns `{event_id, cutoffs:[{c, available, decision, p_high, interval, threshold}], earliest_stable, flips, advisory_notice}`. `GET /api/v1/dashboard` returns `leadtime_headline` only when a stored `leadtime_runs` record exists (`null` otherwise).

## Phase 1 Calibration, Stability & Operational Telemetry Contracts

- **Active 48-hour Ensemble:** Default serving uses the floor-clipped LightGBM regressor (`np.clip(y_final_risk, -12.0, 0.0)`) and validation-calibrated XGBoost classifier (`validation_platt_sigmoid` when `val n_pos < 100`) under Bayes cost-sensitive threshold $P \ge 1 / (1 + R)$ (`1/21 ≈ 0.047619` at default `R = 20:1`). Continuous intervals use asymmetric 90% validation residual quantiles `(q05, q95)`.
- **Dataset Provenance (`/health`, `/api/health`):** Exposes `dataset_label` (`"ESA Kelvins Zenodo 4463683"` vs. `"Synthetic Kelvins Fixture"`), `is_synthetic`, `events_total`, and `eligible_events_total` (`max(time_to_tca) >= 2.0` and `min(time_to_tca) < 1.0`).
- **Canonical Stability & Confidence Demotion (`/events/{id}`, `/predict`, `/events/{id}/stability`):** Returns `stability_label` (`FIRM` when score `>= 0.80` and `review_flag == false`, `BORDERLINE` when `[0.60, 0.80)` or flagged at `>= 0.80`, `FRAGILE` when `< 0.60` or `< 3` distinct valid scenarios), `kept_count`, `total_scenarios`, `scenarios` (including `cross_model_lgbm_agreement`), `summary_text`, `confidence_band` (`HIGH | MEDIUM | LOW`), and `confidence_demoted` (automatic 1-band demotion when `review_flag == true`).
- **Telemetry Quality Watch:** Every prediction includes pre-48h `telemetry_quality` (`status`: `ROBUST | DILUTION_WATCH | SPARSE_OD`, `deferral_reason`: `NONE | EVIDENCE_INSUFFICIENCY | DECISION_FRAGILITY | BOTH`, `note`).
- **Held-Out Evaluation (`GET /api/v1/evaluate`, `GET /api/evaluate`):** Serves persisted `evaluation_runs` rows from `registry/decisions.sqlite` comparing OrbitGuard AI vs. Persistence (LRP), Logistic Regression, and Random Forest on identical ESA-eligible test events with seeded 1,000-resample event bootstrap 95% CIs (`seed = 42`), `kelvins_loss_L = mse_hr / f2` (`null` when undefined), Leave-One-Mission-Out (`mission_id`), Stability Lab flagged vs. unflagged error audit, multi-tier operational policies (`-6`, `-5`, `-4`), selective risk-coverage, and analyst workload triage.

## Local and LAN startup

Run the server from the repository root with:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

For trusted LAN access, use the backend laptop's private Wi-Fi address and the exact URL from which the frontend is served. When each teammate serves the UI locally, the browser origin remains `http://localhost:5173`. Add the teammate's LAN origin if they serve the UI by private address.

```powershell
ipconfig
$orbitLanIp = Read-Host "IPv4 address of the private Wi-Fi adapter"
$env:ORBITGUARD_CORS_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host $orbitLanIp --port 8000
```

Set the frontend API base URL to `http://<backend-private-ip>:8000` and confirm the teammate can load `/health`. This is a trusted-network prototype with simulated operator decisions. Production deployment requires authenticated operator identity and stronger access controls for prediction, audit and outcome access.
