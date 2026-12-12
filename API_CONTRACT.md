# OrbitGuard AI API contract

The local base URL is `http://127.0.0.1:8000`. Interactive schemas are at `/docs` and the machine-readable contract is at `/openapi.json`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | Service and artifact readiness |
| GET | `/api/v1/dashboard` | Available horizons, held-out event count and frozen benchmark summary |
| GET | `/api/v1/events` | Held-out event search and pagination |
| GET | `/api/v1/events/{event_id}` | Advisory prediction |
| GET | `/api/v1/events/{event_id}/history` | Eligible CDM risk history |
| POST | `/api/v1/predict` | Forecast a catalog event or a supplied CDM sequence |
| GET | `/api/v1/models` | Model versions, feature schemas and horizons |
| GET | `/api/v1/metrics` | Frozen benchmark by horizon |
| GET | `/api/v1/events/{event_id}/explanation` | Signed local feature contributions |
| POST | `/api/v1/decision/simulate` | Threshold or relative-cost sweep on validation events |
| GET | `/api/v1/events/{event_id}/replay` | History and prediction before outcome reveal |
| GET | `/api/v1/events/{event_id}/outcome` | Reveal the recorded final risk separately |
| GET | `/api/v1/data-quality` | Dataset audit and warning definitions |
| GET | `/api/v1/reliability` | Held-out stress tests |
| GET | `/api/v1/events/{event_id}/forecast` | Forecast across available horizons |

Risk ending in `_log10` is log base 10. Risk ending in `_probability` is on the 0–1 probability scale. `dangerous_event_probability` forecasts whether the final recorded CDM risk meets the research threshold. `recommendation_confidence` is the calibrated probability of the class corresponding to the recommended action, when calibration is available. A cost-sensitive recommendation can have confidence below 0.5. Time fields ending in `_hours` are measured in hours.

## Requests and responses

The default horizon is 48 hours before TCA. The other supported horizons are 72, 96 and 120 hours when trained artifacts are available. All cutoffs are inclusive. On an event catalog, the event ID is a string, including IDs composed entirely of digits.

- `GET /events` accepts `q` for an event ID substring, `risk=all|elevated|below_threshold`, `limit=1..100` (default 25), `offset` (default 0), and `horizon_hours`. The risk filter uses the latest eligible observed risk and the model's physical research threshold. `total` is the count after filtering.
- `POST /predict` accepts `event_id`, optional `horizon_hours`, and optional `include_explanation` (default true). Supply `observations` to forecast a custom series. Omit it for the held-out catalog. Each observation uses ESA `time_to_tca` in days, `risk` in log10 units, `miss_distance` in meters and `relative_speed` in m/s. Missing measurement values may be `null`. The allowable covariance and object fields follow the [ESA units](https://kelvins.esa.int/collision-avoidance-challenge/data/).
- The prediction includes `model_version`, `horizon_hours`, `cutoff_time_to_tca_hours`, both risk scales, the danger probability, the confidence, `prediction_interval`, `recommendation`, both thresholds, quality warning codes, `human_review_required`, `explanation` and `audit_id`.
- Use `GET /events/{event_id}/replay` for a blind demonstration. It provides the latest-CDM baseline, eligible history and prediction. Make the explicit request to its `outcome_url` when the judge asks to reveal the recorded outcome.
- `POST /decision/simulate` accepts `horizon_hours`, positive `miss_cost` and `unnecessary_cost`, and up to 100 `thresholds` from 0 to 1. It returns validation-only confusion matrices, counts, precision, recall and cost. The recommendation confidence reflects the supported class probability even when cost-sensitive actions choose a class below 0.5.
- `GET /events/{event_id}/forecast` returns entries for trained horizons with either a prediction or `insufficient_history`. `GET /data-quality` maps warning codes to human-readable messages.

The [OpenAPI export](docs/openapi.json) defines the typed schemas. [Captured HTTP responses](docs/api_examples.json) come from held-out event 349 and include health, dashboard, listing, replay, outcome, prediction, simulation and errors. Both the schema and API responses are served locally. The optional interactive Swagger UI loads its standard static assets from a CDN.

## Error responses

Failures use `{"error":{"code":"…","message":"…"}}`. Input validation also includes `fields` with the location and reason.

| HTTP | Codes | Handling |
| --- | --- | --- |
| 404 | `EVENT_NOT_FOUND` | Select an ID from the held-out catalog |
| 422 | `INVALID_REQUEST`, `INVALID_HORIZON`, `INSUFFICIENT_HISTORY` | Fix the request or display that this cutoff has no usable risk sample |
| 503 | `MODEL_UNAVAILABLE`, `HORIZON_UNAVAILABLE`, `AUDIT_UNAVAILABLE` | Display an unavailable state |

`/health`, `/dashboard` and `/models` expose readiness even before artifacts are loaded.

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

Set the frontend API base URL to `http://<backend-private-ip>:8000` and confirm the teammate can load `/health`. The service is designed for local and same-network development without authentication. Keep it on the private network.
