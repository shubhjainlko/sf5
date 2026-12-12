# OrbitGuard AI Phase 2

Neural Knights · StarForge · SW-5 Satellite Collision Risk Predictor

The Decision Stability Lab and simulated operator audit are served with the original Phase 1 models. The Phase 2 candidate improved high-risk point estimates and produced narrower intervals at comparable empirical coverage. Its overall regression MAE and classification cost failed confirmation against the refitted Phase 1 recipe. It remains a research artifact.

## Protocol

Phase 1 is tagged `orbitguard-phase1` at commit `869e6a1`. Phase 2 reserved 2,090 events from the original training and validation pool. The remaining events supplied 4,701 for fitting and 1,568 for selection. The 1,791 original calibration events were disjoint from all three groups. The comparison refitted the Phase 1 recipe on these same partitions. The 1,792 original test events were excluded from the new fitting, selection and confirmation.

The protocol is event-disjoint and retrospective. The ESA tables give CDM creation time relative to TCA. They omit absolute event dates needed to verify chronological partitions. [ESA data](https://live.kelvins.esa.int/collision-avoidance-challenge/data/)

## 48-hour decision policy

The selection study compared the calibrated probability threshold, a persistence rescue, and a guarded rescue using eligible risk, interval width, quality warnings and perturbation agreement around the reference decision. It minimized validation cost with dangerous-event recall at least as high as persistence. The selected threshold was 1.0 with the persistence rescue, so its action on this dataset reduced to persistence. The classifier's calibrated score remained available for ranking and confidence.

| Policy on the same 2,090 events, including 57 dangerous cases | Average precision | Misses | False positives | Recall | Relative cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| Persistence | 0.415 | 2 | 51 | 96.49% | 91 |
| Refitted Phase 1 recipe | 0.916 | 2 | 47 | 96.49% | 87 |
| Validation-selected Phase 2 policy | 0.916 | 2 | 51 | 96.49% | 91 |

The updated and reference policies share the selected histogram-gradient-boosting classifier and independent sigmoid calibration. Both have held-out Brier score 0.00689. Costs count a dangerous miss as 20 and a false positive as 1. False positives are a proxy for unnecessary manoeuvre recommendations. [Validation curves](docs/phase2_validation_curves.png) · [Curve data](artifacts/metrics/phase2_validation_curves.json)

## 48-hour risk and uncertainty

The regression study compared persistence, the direct and residual recipes, extra tail-weighted residuals, absolute-loss residuals, fixed blends and observed-risk-dependent mixtures. Validation chose an absolute-loss residual expert with full persistence at latest eligible log-risk of −7 or higher. The learned residual receives progressively more weight from −7 to −9. The gate uses the latest eligible CDM alone.

| Estimate | Overall log₁₀ MAE | Overall log₁₀ RMSE | Dangerous-subset log₁₀ MAE | Dangerous-subset bias |
| --- | ---: | ---: | ---: | ---: |
| Persistence | 3.832 | 8.290 | 0.240 | −0.178 |
| Refitted Phase 1 recipe | 3.071 | 5.227 | 4.256 | −4.145 |
| Phase 2 mixture | 3.121 | 6.818 | 0.343 | −0.281 |

The reference's large negative tail bias accounts for much of its high-risk error. The gate reduces that bias by keeping an already-elevated CDM estimate. The overall and tail results measure different parts of the risk distribution.

We evaluated constant-width, observed-risk-stratified, locally scaled and conformalized quantile intervals. A split within development validation chose the interval method. Original calibration events then set the finite-sample radii. The selected groups use latest observed risk at cutpoints −20 and −8, with a global fallback below 40 calibration events in a group. Coverage by **final** outcome class is a diagnostic on a different grouping from the one used to fit the radii. [Conformal prediction tutorial](https://arxiv.org/abs/2107.07511)

| Nominal 90% interval | Empirical coverage | Mean width | Median width | Dangerous coverage |
| --- | ---: | ---: | ---: | ---: |
| Refit Phase 1 global | 88.95% | 18.30 | 18.43 | 49/57 |
| Phase 2 observed-risk stratified | 88.04% | 14.13 | 1.72 | 56/57 |

Widths are in log₁₀ units. The median narrowed substantially, and some intervals remained wide. Overall coverage fell short of 90% and the dangerous subgroup is small.

## Mission robustness

The mission ID was used to define held-out groups and excluded from model features. Six missions met the minimum of 100 events and 10 dangerous events in the Phase 2 selection pool. The exploratory leave-one-mission-out XGBoost AP ranged from 0.521 to 0.944 across those groups. Each held mission stayed outside its fit and threshold validation. This is a mission-shift sensitivity check within the same ESA release. [ESA mission field](https://live.kelvins.esa.int/collision-avoidance-challenge/data/) · [Full benchmark and mission results](artifacts/metrics/phase2_benchmark.json)

## Decision Stability Lab

The Lab applies six interventions to cutoff-eligible histories and reuses the active classifier, calibration and thresholds for all predictions. A valid scenario changes the history and produces a forecast. The observation stability score is the share of valid scenarios that agree with the original recommendation, with a minimum of three scenarios. Cost-ratio scenarios vary operator preferences and are kept outside observation agreement.

An event is flagged by the Lab for insufficient scenario support, low observation agreement, material input quality warnings, or excessive interval width. Development validation selected review rules by maximizing the share of errors captured minus the share of events flagged, within a 10%–75% workload target when feasible. The chosen agreement threshold was 1.0 with the 90th-percentile width cutoff. Width cutoffs for the frozen serving models use their Phase 1 validation covariates. The earlier prediction quality warnings still contribute to the overall API review flag. The evaluated cohorts use the Lab-specific flag.

| 48 h evaluation | Cohort | Events | Error rate | Dangerous recall | Misses | False positives | Log₁₀ risk MAE |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Phase 2 development holdout, refitted reference | Flagged | 707 | 4.10% | 39/40 | 1 | 28 | 3.63 |
| Phase 2 development holdout, refitted reference | Unflagged | 1,383 | 1.45% | 16/17 | 1 | 19 | 2.78 |
| Frozen Phase 1 replay, serving model | Flagged | 652 | 1.38% | 36/37 | 1 | 8 | 3.35 |
| Frozen Phase 1 replay, serving model | Unflagged | 1,140 | 0.88% | 8/12 | 4 | 6 | 2.66 |

The development holdout review flagged **33.8% of events** and captured **29 of 49 errors**. The flagged-minus-unflagged error-rate difference had a 95% event-bootstrap interval of **+1.17 to +4.37 percentage points**. On the frozen serving replay at 48 hours, review flagged **36.4% of events** and captured **9 of 19 errors**. Its corresponding interval was **−0.41 to +1.60 percentage points**, so the serving-model result at 48 hours is inconclusive. Four of its five missed dangerous events were unflagged.

The frozen 72-, 96-, and 120-hour replays flagged 34.0%, 35.7%, and 39.8% of eligible events and captured 56.8%, 49.3%, and 56.1% of errors, respectively. These retrospective comparisons reflect the combined contributions of observation stability, data quality and interval width. [Group metrics and 600-replicate bootstrap intervals](artifacts/metrics/stability_phase2.json)

## Verification

- `python -m pytest -q` returned **26 passed** in 60.50 seconds. The single warning is the existing Starlette test-client deprecation. `pip check` found no broken requirements.
- Live verification covered all 19 OpenAPI paths, all four Lab horizons, cutoff invariance, persisted approval and override, and a CORS preflight. The existing route paths and prediction-field schemas were preserved. Prediction responses add a stability block and Lab review warning codes.
- SHA-256 checks verified the original ESA ZIP, serving model bundle, frozen benchmark, reliability metrics and split manifest byte for byte.

## Artifacts

- The original model bundle is `artifacts/models/orbitguard.joblib`. The evaluated candidate is `artifacts/models/phase2_candidate.joblib`.
- [Phase 2 benchmark](artifacts/metrics/phase2_benchmark.json), [split manifest](artifacts/metrics/phase2_split_manifest.json) and [Stability Lab metrics](artifacts/metrics/stability_phase2.json) record the comparisons and evaluation populations.
- [API contract](API_CONTRACT.md), [OpenAPI export](docs/openapi.json) and [live examples](docs/api_examples.json) cover frontend integration.
