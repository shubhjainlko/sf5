# Evaluation Runs & Bootstrap Uncertainty Foundation

To support upcoming evaluation-backed features without modifying the existing prediction/audit tables or breaking `ml/features.py`'s Phase 4d SHA-256 release lock, OrbitGuard AI provides a shared persistence and statistics layer:

1. **SQLite `evaluation_runs` (`app/audit.py` -> `registry/decisions.sqlite`):**
   - Stores offline evaluation payloads (`run_id`, `feature_key`, `split_name`, `model_version`, `dataset_sha256`, `created_at_utc`, `sample_size`, `positive_count`, `bootstrap_resamples`, `bootstrap_seed`, `payload`).
   - API routes read persisted runs rather than fabricating or hardcoding figures.
2. **Event-Level Bootstrap 95% CIs (`ml/evaluation.py` -> `bootstrap_metric_ci`):**
   - Resamples whole `event_id` records with `np.random.default_rng(seed)` and requires at least `1000` resamples.
   - Emits `positive_count`, `low_positives_warning` (`positive_count < 30`), and explicit `status="not_enough_data"` (`"Not enough data"`) when sample size or positive support is insufficient.
3. **Shared Pydantic Models (`app/schemas.py`):**
   - `BootstrapMetric`, `EvaluationRunMetadata`, and `EvaluateResponse` enforce run-ID attribution, dataset caveats (proxy final-CDM label, ESA high-risk enrichment vs. relative baseline claims), and the advisory notice (`"Recommendation only. An operator approves every action."`).
4. **ESA Eligibility Gate, Floor-Clipped LightGBM & Canonical Stability (`ml/evaluate.py`, `ml/training.py`, `ml/stability.py`):**
   - Held-out evaluation filters strictly to ESA-eligible events (`max(time_to_tca) >= 2.0` and `min(time_to_tca) < 1.0`) while logging both total and eligible sample counts.
   - LightGBM regressors clip training targets at `[-12.0, 0.0]` to remove `-30.0` floor drag, while official `MSE_HR` and compound Kelvins loss `L = MSE_HR / F2` evaluate strictly on unclipped true high-risk events (`r_true >= -6.0`), with asymmetric 90% validation residual quantiles `(q05, q95)`.
   - Stability Lab combines observation perturbations with LightGBM cross-model exceedance checks (`P_lgbm(r >= -6.0) >= 1/(1+R)`) under canonical bands (`FIRM >= 0.80`, `BORDERLINE [0.60, 0.80)`, `FRAGILE < 0.60 or insufficient_history`) and automatic 1-level confidence demotion when `review_flag` is set.
