# Evaluation Runs & Bootstrap Uncertainty Foundation

To support upcoming evaluation-backed features without modifying the existing prediction/audit tables or breaking `ml/features.py`'s Phase 4d SHA-256 release lock, OrbitGuard AI provides a shared persistence and statistics layer:

1. **SQLite `evaluation_runs` (`app/audit.py` -> `registry/decisions.sqlite`):**
   - Stores offline evaluation payloads (`run_id`, `feature_key`, `split_name`, `model_version`, `dataset_sha256`, `created_at_utc`, `sample_size`, `positive_count`, `bootstrap_resamples`, `bootstrap_seed`, `payload`).
   - API routes read persisted runs rather than fabricating or hardcoding figures.
2. **Event-Level Bootstrap 95% CIs (`ml/evaluation.py` -> `bootstrap_metric_ci`):**
   - Resamples whole `event_id` records with `np.random.default_rng(seed)` and requires at least `1000` resamples.
   - Emits `positive_count`, `low_positives_warning` (`positive_count < 30`), and explicit `status="not_enough_data"` (`"Not enough data"`) when sample size or positive support is insufficient.
3. **Shared Pydantic Models (`app/schemas.py`):**
   - `BootstrapMetric` and `EvaluationRunMetadata` enforce run-ID attribution, dataset caveats (proxy final-CDM label, ESA high-risk enrichment vs. relative baseline claims), and the advisory notice (`"Recommendation only. An operator approves every action."`).
