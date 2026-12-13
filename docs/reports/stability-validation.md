# OrbitGuard AI Phase 4F Stability Lab validation

**Keep the Decision Stability Lab as a sensitivity-analysis and human-review aid.** The warning groups showed higher development error rates, but neither warning rule caught the only dangerous miss. Agreement measures resistance to the tested input changes and cannot establish prediction accuracy.

## Scope and results

The active 48h classifier `og-phase4c-6bcce1e51daf-48h` was replayed at its frozen threshold of `0.06099217107438958` across **6,269 development events**, including **169** dangerous events. These labels were available during fitting. The original Phase 1 test, Phase 2 confirmation, dedicated calibration, and locked competition cohorts were excluded. The analysis used the existing Lab rules, including minimum agreement `1.0`, and changed no decision policy, interval or warning thresholds.

- **33,866 of 37,614** attempted observation scenarios were valid and distinct. They produced **401 flips**, or **1.18%** (event-bootstrap 95% interval **1.03–1.34%**). At least one scenario flipped the decision on **273 of 6,269** events, or **4.35%** (95% interval **3.86–4.87%**), including cases with too few scenarios for a stability score.
- **6,002** events had enough scenarios to report a score. Their mean per-event agreement was **98.80%**. Mean absolute probability change was **0.78 percentage points** (95% interval **0.71–0.85**), with a **1.43-point** 95th percentile.
- Twenty-four raw development histories reproduced the same score, advisory probability and review flags through the production Lab code and the batch validator. A different seed changed agreement for **2 of 24** histories. The original probabilities stayed the same.

| Observation scenario | Valid | Flips | Mean absolute change, percentage points |
| --- | ---: | ---: | ---: |
| Remove latest CDM | 6,002 | 136 | 1.38 |
| Seeded removal 1 | 5,466 | 33 | 0.37 |
| Seeded removal 2 | 6,002 | 30 | 0.32 |
| Mask noncritical features | 6,269 | 10 | 0.11 |
| Bounded log-risk jitter | 6,269 | 49 | 0.51 |
| Stale history | 3,858 | 143 | 2.67 |

Checks preserved cutoff eligibility and the original geometry and telemetry for row-removal and risk-jitter scenarios. Jitter changed finite log₁₀ risk by at most `0.3` and was capped at zero. Only the declared noncritical columns were masked. The single-CDM fixture returned unscoreable removal and stale-history scenarios with no probability. Insufficient, duplicate and unchanged scenarios were excluded from agreement. These are controlled sensitivity checks and do not model orbital dynamics or instrument noise.

## Association with errors and dangerous misses

The fitted development replay yielded **185 false positives and one false negative**. The error-rate intervals pair warning and outcome data by event and use 1,000 bootstrap resamples stratified by final dangerous-event label. They condition on the fitted model and development cohort.

| Warning rule | Flagged events | Errors flagged | Error rate flagged / unflagged | Rate difference, paired 95% interval | Dangerous misses flagged |
| --- | ---: | ---: | ---: | ---: | ---: |
| Instability only | 269 (4.29%) | 50 of 186 | 18.59% / 2.27% | +16.32 points [11.96, 21.38] | 0 of 1 |
| Any Lab review reason | 2,246 (35.83%) | 88 of 186 | 3.92% / 2.44% | +1.48 points [0.58, 2.49] | 0 of 1 |

The Wilson 95% interval for dangerous-miss detection is **0–79.35%** with just one miss. The association mainly reflects false positives. The warning rules have insufficient evidence as miss detectors. Historical stability metrics still describe their original model and cohort. The locked ESA competition labels stayed closed.

## Uncertainty display

The analytics API reports the retained 48h interval's **82.42% empirical coverage** alongside **90% nominal coverage** on the locked risk-enriched competition cohort. Display both figures with the cohort. Calibrated probability estimates the chance of a dangerous final recorded CDM risk. The interval describes uncertainty around the continuous log-risk estimate. Decision stability summarizes agreement across valid tested scenarios. The three fields have distinct meanings.

The run took **675.59 seconds**. [Machine-readable results](docs/stability_phase4f.json) · [Validation command](scripts/validate_stability.py) · [Frontend contract](API_CONTRACT.md)
