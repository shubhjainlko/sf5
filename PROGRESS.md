# Progress

The workspace contains the ESA ingestion pipeline, shared temporal firewall, model training and benchmarking, FastAPI service, SQLite audit and acceptance tests. The official ESA training ZIP is available at `data/raw/train_data.zip` and has passed CRC and published count checks.

Run `python -m ml.training` from the workspace root to train all horizons. The trainer creates a feature cache and checkpoints after each horizon. Live inference reads `artifacts/models/orbitguard.joblib` on startup. The validation and final test partitions are frozen by event in `artifacts/metrics/split_manifest.json`.

The final verification records go in `TEST_RESULTS.md` and `API_CONTRACT.md`.
