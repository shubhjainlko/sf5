# Selective Decisions (`ESCALATE`) Guide

OrbitGuard AI adds a third human-in-the-loop outcome — **`ESCALATE`** — alongside `MANOEUVRE` and `NO_MANOEUVRE` (`ml/selective.py`). Binary metrics fall back to `binary_decision` while flagged escalations carry plain-English reasons.

## Signals & Validation-Only Error Predictor
1. **Margin:** `|P(high) - cutoff|`.
2. **Interval straddle:** Conformal prediction interval crossing `red_log10` (`"Prediction interval crosses the threshold"`).
3. **Stability score:** Passed/total scenarios (`"Fragile under stress tests"`).
4. **Model disagreement:** Active 48h regressor vs. classifier decision (`"Models disagree"`).
5. **Data quality:** `cdm_count` (`"Few CDMs received"`) and combined covariance sigma.

The error predictor (`LogisticRegression`) is cross-fitted (`5`-fold stratified) strictly on the **validation** split (`registry/models/selective_error_predictor.joblib`) to estimate `trust = 1 - P(error)`. Operating points (`POST /api/v1/selective/operating-point`) fit `trust_cutoff` on validation only and report achieved test coverage and error rates without test-set tuning. If OrbitGuard's AURC does not beat the persistence proxy `|last_risk - threshold|`, the UI and API explicitly state `"No improvement observed on this split"`.
