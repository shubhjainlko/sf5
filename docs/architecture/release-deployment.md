# Phase 4D classifier deployment and rollback

The release activates `og-phase4c-6bcce1e51daf-48h` for classification. It uses the frozen CatBoost–persistence artifact and its fitted sigmoid, with threshold `0.06099217107438958`. `og-2e70d0fd4733-48h` continues to supply the continuous risk estimate and split-conformal interval. The standard `app.main:app` entry point enables the Phase 4D classifier by default when local release checks pass.

## Activate and verify

1. Run from the repository root with the project virtual environment. Install `requirements.lock.txt` if required and run `python -m pip check`. The verified Windows runtime uses CatBoost `1.2.10`.
2. Keep `artifacts/models/orbitguard.joblib` as the base bundle. Verify its SHA-256 against [the release manifest](../artifacts/releases/phase4d.json) and preserve a byte-identical copy at `artifacts/models/rollback/orbitguard.pre-phase4d.joblib`.
3. Copy the existing `final_candidate_48h.joblib`, `locked_evaluation_protocol.json`, `locked_evaluation_benchmark.json`, `paired_uncertainty.json` and `second_seed_development_oof.csv.gz` from `artifacts/research/phase4c/` into `artifacts/models/releases/phase4d/`. Copy the files as bytes and check them against the manifest. The release reads the frozen research evidence and development policy file. It requires no access to the locked competition labels.
4. Start or restart the normal backend. `ORBITGUARD_CLASSIFIER_RELEASE` can name the release manifest and defaults to `artifacts/releases/phase4d.json`. Leave `ORBITGUARD_MODEL_DIR` pointed to the directory holding the baseline and release files.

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

Confirm `/api/v1/models` reports `legacy` and the 48-hour XGBoost version `og-2e70d0fd4733-48h`. Existing advisory and operator rows retain their recorded version and threshold. If the base bundle itself is damaged, verify the backup hash before restoring it to `artifacts/models/orbitguard.joblib`. To reactivate, clear the override from the service configuration and restart with the validated release present.
