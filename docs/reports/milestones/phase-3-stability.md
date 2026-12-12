# OrbitGuard AI Phase 3 backend handoff

The serving service uses the original four prediction horizons (48h, 72h, 96h and 120h), trained models and frozen benchmark. Forecasts target **final recorded CDM risk** and recommendations are **advisory**.

## Delivered

- Structured review information distinguishes mandatory operator approval, Lab priority review, uncertainty, data quality, probability, observation stability and recommendation confidence. The original warning fields and interval estimates remain available.
- The UTF-8 CSV preview groups events and diagnoses schema errors, missing values, duplicate rows, tied relative times and per-horizon eligibility. CSV bytes are processed in memory. The [example input](docs/example_cdm_fixture.csv) is synthetic and demonstrates complete and mixed horizon availability.
- Custom CSV and JSON histories use the original cutoff and feature pipeline. Each ready horizon returns the persistence comparison, forecast, interval, warnings and model version. Proposed actions and input digests are committed together for ready horizons.
- SQLite audit history includes advisory and operator details, timestamp, model, horizon, provenance and stability. New tables hold assessment snapshots and reveal markers alongside existing records.
- Printable HTML reports use persisted advisory data and escape operator rationale. A held-out outcome becomes available in the report after an explicit reveal linked to the same audit ID.
- Request limits, structured failure responses, captured HTTP examples and [six held-out demo scenarios](DEMO_EVENTS.md) support the Mission Control integration.

## New API operations

| Operation | Purpose |
| --- | --- |
| `POST /api/v1/ingest/preview` | Validate raw CSV and preview event-level diagnostics |
| `POST /api/v1/forecast` | Forecast a JSON CDM history at four horizons |
| `POST /api/v1/forecast/csv` | Forecast a selected event from raw CSV |
| `GET /api/v1/audit` | Browse paginated advisory and operator history |
| `GET /api/v1/decisions/{audit_id}/assessment` | Download an audit-linked HTML assessment |

## Verification

The project test suite returned **35 passed** with one existing Starlette deprecation warning. Live Uvicorn verification covered **24 OpenAPI paths and 25 operations**, both report variants, CORS, default upload limits and all six demo cases. The [OpenAPI export](docs/openapi.json) and [HTTP captures](docs/api_examples.json) are generated from that running service. The ESA archive, original model bundle, Phase 2 candidate, and frozen split and benchmark artifacts matched their pre-change SHA-256 digests.

## Frontend integration and limitations

Follow the [API contract](API_CONTRACT.md). Send raw CSV bytes to preview and, after event selection, to CSV forecast. Render the returned horizon statuses and use each ready prediction's audit ID for operator decisions and download. Use the explicit audit-linked reveal only when the operator requests the final recorded CDM risk. Preserve the original assessment download as the blind option.

The validated Lab rules prioritize diagnostic review. Their frozen 48-hour evaluation captured one of five dangerous misses. The original intervals remain wide, and the associated warning can be present even at full observation stability. ESA observations have relative time-to-TCA and lack absolute event dates. Uploaded files have no ground-truth outcome. Historical audit entries can lack input digests and interval snapshot fields. Production exposure would require authenticated operator identity and stronger access controls.

Work deferred beyond the hackathon includes production authentication, a PDF generation service, and new scientific evaluation or model fitting. The Phase 2 research candidate remains separate from the serving service.
