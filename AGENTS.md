# OrbitGuard AI maintenance

- Work from the repository root. Run `python -m pytest` with the project virtual environment.
- Keep `ml.features.extract_features` as the shared training and inference feature boundary. Use only cutoff-eligible CDMs and the declared observation fields.
- Preserve event-disjoint partitions. Fit preprocessing and weights on train, choose models and decision thresholds on validation, and fit calibration and intervals on calibration. Treat test metrics as read-only evidence.
- Keep ESA archives intact under `data/raw/`. Model bundles under `registry/models/` are trusted local Joblib files produced by the trainer.
- When changing public response fields, regenerate `docs/openapi.json` and revise `API_CONTRACT.md`.
- Label all outcomes as final recorded CDM risk and all recommendations as advisory.
