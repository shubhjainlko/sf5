# Phase 4D classifier deployment and rollback

The release activates `og-phase4c-6bcce1e51daf-48h` for classification. It uses the frozen CatBoost–persistence artifact and its fitted sigmoid, with threshold `0.06099217107438958`. `og-2e70d0fd4733-48h` continues to supply the continuous risk estimate and split-conformal interval. The standard `app.main:app` entry point enables the Phase 4D classifier by default when local release checks pass.

## Activate and verify

1. Run from the repository root with the project virtual environment. Install `requirements.lock.txt` if required and run `python -m pip check`. The verified Windows runtime uses CatBoost `1.2.10`.
2. Provision and verify the trusted local base bundle at `registry/models/orbitguard.joblib` and its byte-identical rollback copy at `registry/models/rollback/orbitguard.pre-phase4d.joblib` against [the release manifest](../registry/releases/phase4d.json).
3. Provision `final_candidate_48h.joblib`, `locked_evaluation_protocol.json`, `locked_evaluation_benchmark.json`, `paired_uncertainty.json` and `second_seed_development_oof.csv.gz` under `registry/models/releases/phase4d/`. Startup checks and uses these exact files. The policy CSV contains development evidence used by the decision simulator. The competition labels are separate and are unnecessary for serving.
4. Start or restart the normal backend. `ORBITGUARD_CLASSIFIER_RELEASE` can name the release manifest and defaults to `registry/releases/phase4d.json`. Use `ORBITGUARD_MODEL_DIR` for an alternate trusted model directory. Place optional `leadtime_model.joblib` and `selective_error_predictor.joblib` beside the base bundle and per-policy bundles under `policies/`.

For the two optional Phase 1 bundles, see the [artifact recovery procedure](guides/phase1-artifact-recovery.md).

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Confirm `GET /api/v1/models` reports `classifier_release_status: active`, the new classifier at 48h and the original version and model for each longer horizon. `GET /api/v1/metrics` should include `locked_classifier_evaluation`. A missing or invalid release leaves the base classifier available and reports `classifier_release_status: fallback`. Check the startup log for the failed check.

## Roll back

Set the configuration in the service shell and restart using the same SQLite audit database. The original model bundle already supplies rollback without a file replacement.

```powershell
$env:ORBITGUARD_CLASSIFIER_RELEASE = 'legacy'
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Confirm `/api/v1/models` reports `legacy` and the 48-hour XGBoost version `og-2e70d0fd4733-48h`. Existing advisory and operator rows retain their recorded version and threshold. If the base bundle itself is damaged, verify the backup hash before restoring it to `registry/models/orbitguard.joblib`. To reactivate, clear the override from the service configuration and restart with the validated release present.

The console uses same-origin `/api/v1` and `/health` requests. Vite proxies these paths to loopback Uvicorn. A deployed static host must forward them to the backend or build with `VITE_API_BASE_URL` and allow the console origin through `ORBITGUARD_CORS_ORIGINS`.
