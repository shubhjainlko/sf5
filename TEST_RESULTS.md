# OrbitGuard AI verification

The ESA archive supplied 11,942 labeled 48-hour-eligible events. The held-out benchmark uses 1,792 of those events, including 49 high-risk outcomes. The 72-, 96- and 120-hour evaluations use eligible subsets of the same held-out partition. Thresholds and model selection were fixed before evaluating that partition.

## Held-out results

| Horizon | Events | High risk | Classifier | Baseline AP | ML AP | Baseline misses | ML misses | Baseline FP | ML FP |
| ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 48 h | 1,792 | 49 | XGBoost | 0.6321 | 0.8376 | 4 | 5 | 34 | 14 |
| 72 h | 1,696 | 48 | Random forest | 0.3161 | 0.7548 | 8 | 10 | 66 | 27 |
| 96 h | 1,584 | 43 | XGBoost | 0.2607 | 0.5000 | 6 | 8 | 88 | 61 |
| 120 h | 1,450 | 38 | XGBoost | 0.1897 | 0.3511 | 7 | 7 | 112 | 107 |

The 48-hour model achieved 89.8% recall, 75.9% precision and 0.866 F2 at the deployed threshold. The persistence baseline achieved 91.8%, 57.0% and 0.818, respectively. Both had a relative cost of 114 under the default 20-to-1 missed-danger-to-false-positive ratio. False positives serve as a proxy for unnecessary manoeuvre recommendations.

The validation-selected continuous forecast uses XGBoost residual regression at every horizon. At 48 hours the overall log10 MAE was 2.91 for residual regression, 2.96 for direct regression and 3.68 for persistence. On the 49 final high-risk cases, persistence had 0.35 log10 MAE and residual regression had 3.80. A classifier with better ranking can coexist with a risk regressor that makes large errors on the high-risk subset.

## Calibration and intervals

| Horizon | Raw classifier Brier | Sigmoid-calibrated Brier | 90% interval coverage | Mean log10 interval width |
| ---: | ---: | ---: | ---: | ---: |
| 48 h | 0.00859 | 0.00779 | 90.0% | 17.96 |
| 72 h | 0.01407 | 0.01239 | 87.9% | 20.42 |
| 96 h | 0.02050 | 0.01805 | 89.6% | 24.22 |
| 120 h | 0.02515 | 0.02056 | 89.2% | 25.64 |

The 48-hour conformal interval covered 1,612 of 1,792 events and 46 of 49 high-risk events. Its held-out coverage interval was 88.5%–91.3% at 95% Wilson confidence. The intervals are very wide in log10 units, so they support a review flag and have limited usefulness for precise risk estimates. The 48-hour median CPU inference time was 19.5 ms and the 95th percentile was 25.0 ms across 64 single-event measurements covering feature extraction and predictions.

## Stress tests

At 48 hours all 309 cases with intentionally missing critical fields activated the missing-feature warning. All 309 single-CDM cases triggered sparse-history review. The stale-history scenario left 289 forecastable events, each marked stale, and 20 events without eligible history. Removing the latest message made 17 events unavailable. Each scenario records performance on the degraded events alongside the same events with clean inputs. [Stress benchmark](artifacts/metrics/reliability.json)

The [frozen benchmark JSON](artifacts/metrics/benchmark.json) also includes confusion matrices, calibration bins, regression metrics, interval diagnostics, validation selection scores, fit versions, and the validation-matched-recall comparison. The [dataset audit](DATASET_AUDIT.md) describes the non-chronological split and provenance.

## Acceptance checks

- `python -m pytest -q` completed with **14 passed** in 24.15 seconds against the final four-horizon artifact. The Starlette test client emitted one dependency deprecation warning. `python -m pip check` found no broken requirements.
- Automated tests used authentic held-out CDMs to verify feature and prediction equality after adding, deleting or altering post-cutoff observations at each trained horizon. They also verified event-disjoint partitions, exact cutoff edges, missing data, and warning behavior across degradation scenarios.
- Uvicorn restarted successfully on `127.0.0.1:8000`. Live HTTP checks verified 15 OpenAPI paths, Swagger HTML and schema, all four forecasts and cutoff histories for held-out event 2, XGBoost and random forest Tree SHAP, separate outcome reveal, both POST routes, the CORS preflight and the persisted SQLite audit row.
- [Live HTTP examples](docs/api_examples.json) capture the recorded frontend workflow for held-out event 349. Replay exposes the recorded final outcome through its separate reveal URL.

## Phase 3 backend acceptance

- The project virtual environment ran `python -m pytest -q -p no:cacheprovider` with 35 passing tests. The single warning is the existing Starlette test-client deprecation.
- The nine Phase 3 tests cover CSV schema and row diagnostics, upload and JSON request limits, all four cutoffs, mixed availability, stable input hashing and post-cutoff invariance, review separation, audit pagination and legacy persistence, transactional rollback, escaped assessments, explicit outcome reveal and structured errors.
- Live Uvicorn verification used a disposable SQLite database and exercised 24 OpenAPI paths and 25 operations. Captures include the raw CSV fixture, JSON and CSV forecasts, audit history, blind and revealed assessments, and expected validation and reveal errors. Live checks also covered the default upload byte limit and an allowed-origin CSV CORS preflight.
- The six [demo events](DEMO_EVENTS.md) were checked over HTTP for four-horizon availability, the 48-hour advisory, stability, and final recorded CDM risk after a separate reveal. SHA-256 comparison showed byte-for-byte equality for the ESA ZIP, serving and research bundles, and frozen metric and split artifacts.

## Phase 4D classifier release acceptance

- The project virtual environment ran `python -m pytest -q -p no:cacheprovider` in **99.57 seconds**. All **41 tests passed**, including six Phase 4D tests. The suite emitted one existing Starlette test-client deprecation warning. `python -m pip check` found no broken dependencies.
- Parity used 2,167 saved blind predictions and the corresponding released observations. Every advisory action matched. Classifier probabilities and the retained regression and interval outputs matched within `1e-12`. The checks did not reopen competition ground-truth labels.
- The suite verified feature order and missing-value behavior, temporal cutoff invariance, the three unchanged longer horizons, JSON and CSV input, Stability Lab, blind replay, audit, operator decisions, printable assessments, explanation additivity and probability reconstruction, and separation of frozen evaluation metrics from historical metrics.
- Explicit rollback and invalid-checksum fallback selected the original classifier. Audit records persisted across rollback. Live Uvicorn checks used a disposable SQLite database for 24 OpenAPI paths and 25 operations. The captured [OpenAPI schema](docs/openapi.json) retains the preceding contract's paths, operations, response fields, and required fields. The [HTTP examples](docs/api_examples.json) include release metadata and the frozen benchmark.
