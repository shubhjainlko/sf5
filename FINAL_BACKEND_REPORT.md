# OrbitGuard AI final backend handover

The backend is ready for the local frontend demo. It serves the validated CatBoost–persistence classifier at 48h and the original 72h, 96h and 120h models. The release uses the committed model artifacts, fitted calibration, and exact advisory threshold `0.06099217107438958`. The original 48h residual regression and interval continue to serve alongside the classifier. Phase 4E research remains outside the serving path.

## Windows startup

From the `sanjay-backend` checkout root on Windows x64 with Python 3.14, use PowerShell.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.lock.txt
.\.venv\Scripts\python.exe -m pip check
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Serving uses the committed bundle, frozen release assets and data. It requires no retraining, external dataset download or paid credentials. `/health` should return `status` of `ok` and all four horizons. `/api/v1/models` should report `classifier_release_status` of `active` and the 48h version `og-phase4c-6bcce1e51daf-48h`. If the status is `fallback`, inspect startup logs and compare the asset files with the release manifest. Set the optional audit path using `ORBITGUARD_AUDIT_DB`. [Release verification and rollback](docs/PHASE4D_DEPLOYMENT.md) · [Release manifest](artifacts/releases/phase4d.json)

## Frontend integration

Use `http://127.0.0.1:8000/api/v1` as the API base URL. The default CORS origins are `http://localhost:5173` and `http://127.0.0.1:5173`. `ORBITGUARD_CORS_ORIGINS` accepts a comma-separated list when the frontend runs on a different local origin.

| UI flow | API behavior |
| --- | --- |
| Dashboard and explorer | Read `/dashboard`, then paginate `/events`. Use `/events/{event_id}/history` to draw cutoff-eligible CDM risk history. |
| Event forecast and explanations | Use event detail or `/events/{event_id}/forecast`. Read each horizon's availability status before rendering its advisory. `/events/{event_id}/explanation` gives the active explanation method and, at 48h, separate CatBoost, persistence blend and calibration contributions. |
| Uploaded history | Send raw `text/csv` to `/ingest/preview`. Select a validated event ID, then send the same bytes to `/forecast/csv?event_id=…`. JSON histories can use `/forecast`. |
| Stability and analytics | Use event `/stability` or `POST /stability/simulate`. Display the Lab score as scenario agreement. Use `/metrics` for benchmark scopes and retained interval coverage. |
| Blind historical replay | Use event `/replay` and reveal the outcome only when the operator asks. Use the returned outcome link and audit ID when revealing for a printable assessment. |
| Simulated operator workflow | Use `audit_id` to record an approval or override, view `/audit`, and download the printable assessment. An override requires the opposite advisory and a reason. |

Keep *calibrated dangerous-event probability*, *prediction interval* and *decision stability* visually distinct. Draw scientific charts from observed CDMs and cutoff-relative time. Label orbit sketches as illustrative. The audit timestamps record when the advisory was created. [API contract](API_CONTRACT.md) · [OpenAPI](docs/openapi.json) · [Verified examples](docs/api_examples.json) · [Demo events](DEMO_EVENTS.md)

## Scientific and operational limitations

- The 2,167-event locked benchmark is from a risk-enriched, event-disjoint cohort within the same ESA collection. Its 48h classifier recall is **80.7%** with **29 misses**, **80 false positives** and **660** cost at 20:1. Operational prevalence and cross-provider generalization are unmeasured. Mission-held-out development results were mixed.
- The retained 48h continuous risk interval covered **82.42%** of locked outcomes against a nominal **90%**. Show both values and label individual intervals as uncertainty estimates. Continuous risk has substantial dangerous-event error. The advisory uses the calibrated classifier probability and its own threshold.
- The Stability Lab provides sensitivity and review guidance. Perturbations are plausible input changes of limited scope. The development findings cannot establish independent error-detection performance. Operator approval, override and manoeuvre recommendations are simulated and advisory. [Stability Lab results](PHASE4F_REPORT.md)
- The local prototype uses SQLite and loopback access. Concurrent checks exercise a single backend worker on the demo machine. CORS controls browser access from configured origins. Keep the demo on a trusted local machine.

## Clean checkout and performance

The archived `origin/sanjay-backend` tracking commit reproduced fallback. It omitted the required 736,369-byte frozen development policy file and its checkout could convert the feature source away from the pinned bytes. Finalization includes the exact policy file and pins line endings for both the frozen feature source and the release JSON. A Git-index-only temporary checkout then started the active release and passed the full live API capture. The existing server on port 8000 stayed in service. A fresh package download and a new remote ref lookup could not be completed in this environment. The clean checkout instead used the project virtual environment, with **48 of 48** locked versions matched and `pip check` clean. The local checkpoint must reach the remote before those fixes are available to a GitHub clone.

| Loopback operation | p50 | p95 |
| --- | ---: | ---: |
| Dashboard | 8.9 ms | 10.7 ms |
| Historical event page | 10.9 ms | 13.7 ms |
| Repeated catalog prediction with audit write | 48.7 ms | 56.8 ms |
| Cached CatBoost explanation | 14.6 ms | 21.6 ms |
| Cached catalog Stability Lab | 9.9 ms | 15.1 ms |
| Custom Stability Lab | 101.5 ms | 134.7 ms |
| CSV preview | 52.4 ms | 71.1 ms |
| Four-horizon CSV forecast with audit | 651.5 ms | 1,016.9 ms |
| Audit pagination | 15.0 ms | 28.8 ms |

The isolated server reached health in **9.07 s** and shut down in **0.14 s**. The benchmark process peaked at **335 MiB** for the server and local client together. At eight concurrent clients, 32 repeat predictions returned consistent output and 32 distinct audit entries at **60.16 requests/s** with a p95 of **214.9 ms**. The benchmark used one worker, 20 serial samples per operation and a fresh loopback TCP connection per request. Its CSV fixture is small and the figures describe the demo machine. The first CatBoost explanation took **166.5 ms**. Standalone base-bundle deserialization took **7.63 s** and a full original ESA archive parse took **6.99 s**. The startup path uses the embedded replay catalog and does not parse the source archive.

Four-horizon CSV scoring was the slowest tested workflow. Its measured latency is suitable for an explicit submission in the demo. Keep validation in the preview flow, then request the full forecast when the operator selects an event. The validation retained the existing request path, inference caches and database implementation. [Performance and HTTP checks](docs/phase5a_performance.json) · [Asset load and dependency profile](docs/phase5a_asset_profile.json) · [Final test results](FINAL_TEST_RESULTS.md)
