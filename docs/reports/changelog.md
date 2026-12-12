# Progress

The workspace contains the ESA ingestion pipeline, shared temporal firewall, four trained horizons, frozen benchmarks, FastAPI service, SQLite audit and acceptance tests. The official ESA training ZIP is available at `data/raw/train_data.zip` and passed CRC and published count checks.

Run `python -m ml.training` from the workspace root to train all horizons. The trainer creates a feature cache and checkpoints after each horizon. Live inference reads `artifacts/models/orbitguard.joblib` on startup. The validation and final test partitions are frozen by event in `artifacts/metrics/split_manifest.json`.

The verification records are in `TEST_RESULTS.md`, the frontend contract is in `API_CONTRACT.md`, and the recorded HTTP responses and OpenAPI export are under `docs/`.

Phase 2 adds the Decision Stability Lab and simulated operator audit to the existing API. The serving model and frozen benchmark remain at the Phase 1 configuration. See `PHASE2_REPORT.md` for the research candidate's confirmation results and the Lab validation.

Phase 3 adds separate approval and priority-review signals, bounded CSV validation, four-horizon custom assessment, input provenance, paginated audit history and printable assessments. See the [Phase 3 report](PHASE3_REPORT.md), [demo events](DEMO_EVENTS.md) and [frontend API contract](API_CONTRACT.md).
