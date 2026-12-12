# OrbitGuard AI Phase 4C

**The single locked 48-hour evaluation is complete.** The Phase 4 classifier passed the prespecified miss and decision-cost gates and is eligible for deployment review. The Phase 4 regressor failed the overall MAE gate. Its prediction intervals failed the minimum coverage gate. The recommendation is to retain the deployed regressor and interval method. No deployment was performed.

## Locked cohort and protocol

The official ESA competition test supplied **2,167 event-disjoint conjunctions**, including **150 (6.92%)** with final recorded CDM risk at or above −6 log₁₀ collision probability. The competition selected a risk-enriched cohort from the same anonymized ESA collection. Phase 4B development had 169 dangerous events in 6,269 (2.70%). The result measures out-of-sample performance **within the ESA collection**. All actions are advisory and false positives are a proxy for unnecessary manoeuvre recommendations. [Dataset provenance](docs/EXTERNAL_DATASET_PROVENANCE.md)

The [locked protocol](artifacts/research/phase4c/locked_evaluation_protocol.json) froze the original Phase 4B component artifacts, feature code, calibrators, thresholds, intervals, metrics, acceptance gates and hashes. All three [prediction files](artifacts/research/phase4c/predictions) covered the same 2,167 events and were hashed before the single ground-truth join. Eight sample events produced identical outputs for all three systems after synthetic post-cutoff rows were added and modified. The Phase 1 test and Phase 2 confirmation cohorts remained outside fitting and selection. [Prediction hashes](artifacts/research/phase4c/locked_predictions_manifest.json)

## Development robustness and calibration

- The saved Phase 4B gate outputs reproduced from the original out-of-fold files. Rebuilding the two components on the same development data yielded **zero prediction difference**. The final pipeline uses the saved Phase 4B components.
- The second development seed again passed the classifier and regressor point-estimate gates. The classifier had **10 misses and cost 429**, against **17 and 550** for the refitted reference and **16 and 468** for persistence. The regressor achieved **2.964 overall MAE and 0.751 dangerous-event MAE**, against **3.037 and 4.759** for the refitted reference. The mission-held-out costs for the challenger versus persistence were **72 vs 76** (mission 5, 1,091 events), **103 vs 83** (mission 1, 938 events) and **125 vs 87** (mission 15, 885 events). Mission sensitivity remains a consideration for classifier deployment review. [Development robustness](artifacts/research/phase4c/development_robustness.json)
- Development out-of-fold Brier scores were **0.012277** for component sigmoids, **0.012113** for a post-gate sigmoid and **0.012272** for post-gate isotonic calibration. The post-gate sigmoid was fit on the dedicated **1,791 events, including 48 dangerous events**. Apparent Brier on that fitting partition was **0.010709**, with ECE **0.005121**. The decision threshold was fixed at **0.060992** from development out-of-fold scores using 20:1 cost and a recall floor based on persistence. [Calibration details](artifacts/research/phase4c/probability_calibration.json)
- Development global, observed-risk-stratified and locally scaled conformal intervals covered **90.81%, 90.45% and 90.08%**, with mean widths **22.95, 15.12 and 10.77** log₁₀ units. Locally scaled was selected. Final radii were fit on the dedicated calibration partition, with a global fallback below 40 calibration events in an observed-risk band. Nominal coverage was **90%**. The frozen locked gate required **at least 88% coverage**, coverage within two percentage points of deployed or higher, and lower mean and median widths. [Interval selection and fit](artifacts/research/phase4c/prediction_intervals.json)

## Locked classification results

| System | AP | ROC-AUC | Precision | Recall | F2 | FN | FP | Confusion matrix | Brier | 20:1 cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| Latest-CDM persistence | 0.6651 | 0.9445 | 64.61% | 76.67% | 0.7391 | 35 | 63 | `[[1954,63],[35,115]]` | 0.03772 | 763 |
| Deployed 48h model | 0.5949 | 0.9544 | 66.35% | 46.00% | 0.4901 | 81 | 35 | `[[1982,35],[81,69]]` | 0.04827 | 1,655 |
| Phase 4 CatBoost–persistence gate | 0.6619 | 0.9533 | 60.20% | 80.67% | 0.7553 | 29 | 80 | `[[1937,80],[29,121]]` | 0.03946 | 660 |

Confusion matrices are `[[TN, FP], [FN, TP]]`. Persistence uses the latest observed −6 log₁₀ risk rule for decisions and a dedicated-partition sigmoid for Brier and reliability. Locked ECE was **0.02608** for persistence, **0.04639** for deployed and **0.03274** for Phase 4. The candidate’s mean predicted dangerous-event probability was **3.66%**, while the observed rate was **6.92%** on this cohort. [Reliability bins](artifacts/research/phase4c/reliability_bins.csv)

**Classification passed.** Phase 4 had **52 fewer misses and 995 less decision cost** than deployed, and **6 fewer misses and 103 less cost** than persistence. Paired 95% intervals for the Phase 4 cost difference were **[−1,226.15, −770.00]** versus deployed and **[−207, −21]** versus persistence. Miss-count intervals were **[−64, −41]** and **[−11, −2]**, respectively. The candidate generated **45 more false positives than deployed** and **17 more than persistence**. The AP interval versus deployed crossed zero. Persistence retained the lower Brier score. [Paired uncertainty](artifacts/research/phase4c/paired_uncertainty.json)

## Locked regression and intervals

| System | Overall log₁₀ MAE | Dangerous-event MAE | RMSE | Empirical coverage | Mean width | Median width |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Latest-CDM persistence | 5.2087 | 1.7466 | 9.6377 | 85.37% | 30.34 | 33.00 |
| Deployed 48h model | 3.7985 | 9.9802 | 6.3917 | 82.42% | 18.09 | 18.11 |
| Phase 4 physics-enriched residual with persistence gate | 4.0340 | 2.2898 | 7.9331 | 85.09% | 11.81 | 3.50 |

- **Regression failed the overall MAE gate.** Dangerous-event MAE improved versus deployed with a paired 95% difference interval of **[−8.428, −6.967]**. Overall MAE worsened with interval **[+0.063, +0.410]**. Persistence retained the lowest dangerous-event MAE, and deployed retained the lowest overall MAE and RMSE.
- **Intervals failed the 88% minimum coverage gate.** The Phase 4 interval covered **1,844 of 2,167** events. It reduced mean and median width versus deployed, with a paired coverage difference of **+1.29 to +4.20 percentage points** and a mean-width difference of **−6.81 to −5.71 log₁₀ units**. The Phase 4 interval covered **138/150 dangerous events (92.0%)** and **1,706/2,017 other events (84.6%)**. Coverage across the three observed-risk groups was **1,264/1,302**, **349/477** and **231/388**, respectively. The persistence comparison uses a global conformal radius fit on the dedicated calibration partition. [Interval subgroup table](artifacts/research/phase4c/interval_subgroups.csv)

The paired intervals use 1,000 event-level resamples stratified by final risk class. They quantify differences on this risk-enriched cohort conditional on the frozen fits. Mission shift, changes in operational prevalence and retraining variability remain outside those uncertainty estimates.

## Deployment recommendation and deliverables

Consider the **classifier only** for a separate deployment review, including false-positive workload and calibration on an operationally representative cohort. Retain the existing continuous risk model and prediction intervals. The serving system and its assets were preserved.

The measured runtime was **182.27 seconds** on four threads, including **178.17 seconds** of preparation and **4.10 seconds** of locked scoring. All 13 protected hashes matched. Ten existing cutoff and partition tests passed.

- [Final calibrated candidate](artifacts/research/phase4c/final_candidate_48h.joblib) · [Frozen evaluation protocol](artifacts/research/phase4c/locked_evaluation_protocol.json) · [Locked prediction manifest](artifacts/research/phase4c/locked_predictions_manifest.json)
- [Locked benchmark JSON](artifacts/research/phase4c/locked_evaluation_benchmark.json) · [Model comparison CSV](artifacts/research/phase4c/model_comparison.csv) · [Paired uncertainty](artifacts/research/phase4c/paired_uncertainty.json)
