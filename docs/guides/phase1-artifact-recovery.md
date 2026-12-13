# Phase 1 artifact recovery

The two optional artifacts belong in `registry/models/`. Restore originals from a trusted release copy with a recorded SHA-256 and original build provenance. Verify each checksum before deserializing its Joblib file.

| Artifact | Expected compatibility |
| --- | --- |
| `selective_error_predictor.joblib` | Schema 1, a fitted predictor for the active 48-hour model, and out-of-fold trust, error, and missed-event vectors from the eligible validation partition. |
| `leadtime_model.joblib` | Schema 1, the archived ESA dataset SHA-256, matching estimator feature order, and thresholds for all five cutoffs at 6, 5, 4, 3, and 2 days. |

## Rebuild after approval

Run from the repository root in the pinned project environment.

```powershell
.\.venv\Scripts\python.exe -u -m scripts.rebuild_phase1_auxiliary
```

The script verifies the serving bundle, archive and Phase 4D files and stages new outputs under `.pytest_cache/phase1-recovery/`. Preserve or move the outputs from any previous run before starting another. The repository dataset and original model bundles are read-only inputs.

The selective fit cross-fits on the 459 original validation events untouched by the Phase 4D classifier's development and calibration. The original 1,792-event test partition remains reserved for evaluation. Lead Time uses the frozen train, validation and calibration roles with the same cutoff-eligible observation fields. The script checks eligibility and shared-extractor parity for the trusted 48-, 72-, 96- and 120-hour caches and extracts the 6-day histories through the shared feature function. Neither workflow accesses locked competition labels.

Before installation, verify staged output digests and fitted schemas, then start an isolated API with the staged files and a temporary SQLite database. Compare its four model descriptions and locked benchmark summary with the running deployment. Evaluate both workflows on the frozen internal holdout and record the actual results with the artifact and input hashes. Treat rebuilt artifacts as new outputs.

After validation, install only the two Joblib bundles alongside the existing serving bundle and restart Uvicorn. Confirm both optional availability flags on `/health`, the active Phase 4D release on `/api/v1/models`, and both workflow endpoints. Rerun the two targeted backend tests and the Lead Time browser test.

```powershell
.\.venv\Scripts\python.exe -m pytest -q tests/test_selective_api.py::test_selective_curve_operating_point_and_audit_persistence tests/test_leadtime_api.py::test_leadtime_endpoints_cache_common_subset_and_dashboard_headline
npm.cmd --prefix frontend run test:e2e -- --workers=1 --grep "leadtime sweep"
```
