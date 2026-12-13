# Policy Presets Guide

OrbitGuard AI supports switching decision thresholds across agency-style conventions (`config/policies.yaml`) without changing the T-48h feature boundary (`ml.features.extract_features`):

- **`kelvins_esa` (`-6.0 log10`, `1e-6`):** Standard Kelvins challenge threshold (`49` test positives in `1,792` held-out events). Uses a dedicated class-weighted XGBoost classifier calibrated on validation (`registry/models/policies/clf_kelvins_esa.joblib`).
- **`nasa_cara` (`-4.0` red / `-4.155` watch / `-7.0` attention context):** *"NASA CARA-style, as publicly documented; thresholds can be mission-specific. Does not reproduce NASA's operational process."* Because the ESA test partition contains `0` positives at `-4.0` (`< 30`), evaluations flag `low_statistical_power: true` and `status: "insufficient_positives"` and fall back to the validation residual CDF regression estimate.
- **`custom`:** Operator-supplied red threshold (and optional watch threshold) using $P(\text{final} \ge \tau) = 1 - F_{\text{resid}}(\tau - \hat{y})$ (`"Regression-based estimate"`).

### Tier Logic & Caveats
- `P(high) >= 1 / (1 + R)` -> `MANOEUVRE` (tier `MANOEUVRE`); else if `watch_log10` is defined and `P(watch) >= 1 / (1 + R)` -> `NO_MANOEUVRE` (tier `WATCH`); else `NO_MANOEUVRE`.
- Cached runs persist in SQLite `policy_evaluations` (`registry/decisions.sqlite`) keyed by `(policy_id, model_version, data_hash, split_name, cost_ratio, red_log10, watch_log10)` with 1,000-resample event bootstrap 95% CIs.
- **Recommendation only. An operator approves every action.**
