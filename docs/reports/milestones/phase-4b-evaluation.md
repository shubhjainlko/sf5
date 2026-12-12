# OrbitGuard AI Phase 4B

**Exploratory development results at 48 hours.** The target is final recorded CDM risk. All recommendations are advisory.

The leading classification challenger, `persistence_fresh_risk_gate`, missed **11** dangerous events at cost **432**, versus **15** misses and cost **466** for the refitted reference. The classification challenger met the point-estimate gates. The leading regression challenger, `xgboost_absolute_residual_c_persistence_gate`, achieved **0.750** dangerous-event MAE and **2.973** overall MAE, versus **4.637** and **3.059** for the refitted residual reference. The regression challenger met both point-estimate gates.

## Data and protocol

- The 6,269 development events include 169 dangerous events, defined by final recorded log₁₀ risk ≥ −6. The Phase 1 test (1,792), Phase 2 confirmation (2,090) and dedicated calibration (1,791) events were excluded from all training and selection. The manifests and event masks were checked at runtime.
- Three fixed outer folds provided one prediction per event and candidate. Two inner folds per outer training partition supplied disjoint temporary sigmoid and policy-selection subsets. Base thresholds minimize inner 20:1 cost. Recall-guarded and blended policies also require inner recall at least as high as persistence. Persistence uses the fixed −6 observed-risk rule. The temporary sigmoids support development probability mapping and Brier comparison. Candidate artifacts are research refits on all development events, with dedicated calibration still pending.
- The original source hash and feature cache signature were verified. The research extractor reuses the shared eligible-row boundary. Add, remove and modify checks on post-cutoff messages preserved the measured research features. Later-CDM presence is an evaluation-only field. Threshold and model choices are exploratory because configurations and blend ingredients were screened on these development folds.
- As before, −30 is the recorded label floor. The table reports floor-specific error. Later-update status and floor membership are derived from labels only for evaluation.

## Classification · all eligible events

| Candidate | AP | ROC-AUC | Recall | Precision | F2 | FN | FP | Brier | 20:1 cost |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `persistence` | 0.4294 | 0.9716 | 0.905 | 0.508 | 0.783 | 16 | 148 | 0.01920 | 468 |
| `logistic_a` | 0.5739 | 0.9672 | 0.899 | 0.297 | 0.640 | 17 | 359 | 0.01588 | 699 |
| `random_forest_a` | 0.7794 | 0.9733 | 0.929 | 0.376 | 0.718 | 12 | 260 | 0.01134 | 500 |
| `hist_gradient_a` | 0.7860 | 0.9784 | 0.905 | 0.503 | 0.781 | 16 | 151 | 0.00991 | 471 |
| `xgboost_reference_a` | 0.7872 | 0.9770 | 0.911 | 0.481 | 0.773 | 15 | 166 | 0.01043 | 466 |
| `xgboost_shallow_a` | 0.7687 | 0.9784 | 0.917 | 0.465 | 0.768 | 14 | 178 | 0.01066 | 458 |
| `xgboost_reference_b` | 0.7499 | 0.9735 | 0.923 | 0.474 | 0.776 | 13 | 173 | 0.01095 | 433 |
| `xgboost_reference_c` | 0.7486 | 0.9768 | 0.917 | 0.453 | 0.761 | 14 | 187 | 0.01078 | 467 |
| `lightgbm_regular_a` | 0.7702 | 0.9757 | 0.923 | 0.456 | 0.766 | 13 | 186 | 0.01064 | 446 |
| `lightgbm_compact_a` | 0.7719 | 0.9758 | 0.905 | 0.475 | 0.767 | 16 | 169 | 0.01045 | 489 |
| `catboost_cpu_a` | 0.7828 | 0.9821 | 0.935 | 0.328 | 0.683 | 11 | 323 | 0.01067 | 543 |
| `xgboost_none_a` | 0.7818 | 0.9747 | 0.923 | 0.466 | 0.772 | 13 | 179 | 0.01036 | 439 |
| `xgboost_strong_a` | 0.7900 | 0.9743 | 0.911 | 0.458 | 0.761 | 15 | 182 | 0.01028 | 482 |
| `xgboost_reference_a_recall_guard` | 0.7872 | 0.9770 | 0.923 | 0.420 | 0.745 | 13 | 215 | 0.01043 | 475 |
| `persistence_blend_25` | 0.7707 | 0.9818 | 0.935 | 0.381 | 0.724 | 11 | 257 | 0.01132 | 477 |
| `ml_ensemble_25` | 0.7920 | 0.9816 | 0.923 | 0.432 | 0.752 | 13 | 205 | 0.01052 | 465 |
| `persistence_blend_50` | 0.7135 | 0.9803 | 0.941 | 0.387 | 0.731 | 10 | 252 | 0.01295 | 452 |
| `ml_ensemble_50` | 0.7923 | 0.9810 | 0.923 | 0.429 | 0.750 | 13 | 208 | 0.01058 | 468 |
| `persistence_blend_75` | 0.5445 | 0.9766 | 0.935 | 0.399 | 0.737 | 11 | 238 | 0.01558 | 458 |
| `ml_ensemble_75` | 0.7892 | 0.9806 | 0.935 | 0.386 | 0.728 | 11 | 251 | 0.01085 | 471 |
| `persistence_fresh_risk_gate` | 0.7532 | 0.9817 | 0.935 | 0.427 | 0.755 | 11 | 212 | 0.01222 | 432 |

## Regression · all eligible events

| Candidate | Overall MAE | Dangerous MAE | RMSE | Floor MAE |
| --- | --- | --- | --- | --- |
| `persistence` | 3.7011 | 0.4278 | 8.0674 | 4.9702 |
| `xgboost_direct_a` | 3.0730 | 4.8606 | 5.3237 | 2.4238 |
| `xgboost_residual_a` | 3.0586 | 4.6370 | 5.3153 | 2.4604 |
| `xgboost_absolute_residual_a` | 2.8119 | 1.4933 | 6.1100 | 3.0257 |
| `xgboost_absolute_residual_b` | 2.7771 | 1.3970 | 6.1999 | 2.8951 |
| `xgboost_absolute_residual_c` | 2.7176 | 1.4737 | 5.9407 | 2.8333 |
| `xgboost_residual_a_persistence_half` | 3.2965 | 2.4970 | 6.1419 | 3.7049 |
| `xgboost_residual_a_persistence_gate` | 3.2512 | 1.7572 | 6.2049 | 3.4081 |
| `xgboost_absolute_residual_a_persistence_half` | 3.2059 | 0.9310 | 6.8098 | 3.9813 |
| `xgboost_absolute_residual_a_persistence_gate` | 3.0465 | 0.7672 | 6.6906 | 3.5893 |
| `xgboost_absolute_residual_c_persistence_half` | 3.1546 | 0.9230 | 6.6814 | 3.8812 |
| `xgboost_absolute_residual_c_persistence_gate` | 2.9731 | 0.7495 | 6.5751 | 3.4594 |

All regression errors use log₁₀ risk units.

## Later-update comparison

| Subgroup | Classifier / regressor | Events / dangerous | FN | FP | 20:1 cost | Overall MAE | Dangerous MAE |
| --- | --- | --- | --- | --- | --- | --- | --- |
| later update | `persistence` / `persistence` | 4,664 / 55 | 16 | 148 | 468 | 4.975 | 1.314 |
| later update | `xgboost_reference_a` / `xgboost_residual_a` | 4,664 / 55 | 15 | 138 | 438 | 3.461 | 9.856 |
| later update | `persistence_fresh_risk_gate` / `xgboost_absolute_residual_c_persistence_gate` | 4,664 / 55 | 11 | 189 | 409 | 3.860 | 1.952 |
| no later update | `persistence` / `persistence` | 1,605 / 114 | 0 | 0 | 0 | 0.000 | 0.000 |
| no later update | `xgboost_reference_a` / `xgboost_residual_a` | 1,605 / 114 | 0 | 28 | 28 | 1.888 | 2.119 |
| no later update | `persistence_fresh_risk_gate` / `xgboost_absolute_residual_c_persistence_gate` | 1,605 / 114 | 0 | 23 | 23 | 0.395 | 0.169 |

The leading classifier recovered **5** dangerous events missed by persistence and introduced **0** new dangerous misses. Its **69** disagreements with persistence captured **0 of its 11** misses. The event-level miss file contains development IDs only. False positives are a proxy for unnecessary manoeuvre recommendations.

For events with a later update, the leading regression blend cut dangerous-event MAE from **9.856 to 1.952** against the refitted reference. Overall MAE in this subgroup rose from **3.461 to 3.860**, with a paired 95% interval of **[+0.283, +0.516]** for the difference. Persistence had **1.314** dangerous-event MAE on this subgroup. The gain in overall MAE across all events came from histories without a later update.

## Feature findings, gates and finalists

- Same-recipe XGBoost feature ablation gave A AP 0.7872 and cost 466, B AP 0.7499 and cost 433, C AP 0.7486 and cost 467. The compact set removes known cadence redundancy and adds robust risk dynamics with one-hour minimum gaps. The physics set adds relative RTN telemetry, covariance evolution, observed uncertainty scales and tracking quality. Observation age uses the source offset from CDM creation. Weather fields were excluded. [ESA field definitions](https://live.kelvins.esa.int/collision-avoidance-challenge/data/)
- Classification candidates passing all point-estimate gates are `xgboost_shallow_a`, `xgboost_reference_b`, `lightgbm_regular_a`, `xgboost_none_a`, `ml_ensemble_25`, `persistence_blend_50`, `persistence_blend_75`, `persistence_fresh_risk_gate`. The leading challenger's paired 95% development interval versus the refitted XGBoost reference is **[-128.025, +35.000]** for cost difference and **[-8.025, -1.000]** for miss-count difference.
- Regression candidates passing both point-estimate gates are `xgboost_absolute_residual_a`, `xgboost_absolute_residual_b`, `xgboost_absolute_residual_c`, `xgboost_absolute_residual_a_persistence_gate`, `xgboost_absolute_residual_c_persistence_gate`. The leading challenger's paired 95% interval versus the refitted residual reference is **[-0.173, -0.004]** for overall MAE difference and **[-4.575, -3.204]** for dangerous-event MAE difference.
- Take the CatBoost–persistence gate and compact XGBoost forward for calibration. The two differ by one cost unit on these folds. The gate uses the cutoff-visible observed risk and freshness to weight persistence at 75% for risk ≥ −8 and freshness ≤ 24h, and 25% otherwise. Its cost interval crosses zero against both reference policies.
- Take both the physics-enriched absolute-loss residual model and its persistence blend forward. The ungated model had the lowest overall MAE (**2.718**) and stayed close to the reference on later-update overall MAE (**3.465** versus **3.461**). The gated blend had the lowest dangerous-event MAE among models meeting both overall point-estimate gates. Its persistence weights are 85% in the same fresh, elevated-risk region and 20% otherwise. The physics features require an input mapping before any serving integration.
- Require precommitted independent confirmation before any serving change. The paired intervals condition on the exploratory selection, with candidate-selection uncertainty still outstanding.

## Resources and deliverables

The run completed in **347.4 seconds** wall time and **266.2 seconds** process CPU time, with one fit at a time, a 4-thread limit and peak process working set **0.39 GiB**. Available system RAM at launch was **1.59 GiB**. There were **125 estimator fits**, including finalist refits. Research-only packages loaded were lightgbm 4.7.0, catboost 1.2.10.

SHA-256 matched for the original ESA archive, both model bundles, the frozen metrics and split manifests, and the API contract files.

All **33** out-of-fold files were verified against the recorded event folds and subgroup counts. Decision costs and both MAE measures were recomputed from the saved predictions. Both research refits loaded successfully. The existing project suite returned **35 passed**, with one Starlette test-client deprecation warning.

- [Experiment manifest](artifacts/research/phase4/experiment_manifest.json), [event folds](artifacts/research/phase4/folds.json), [development benchmark](artifacts/research/phase4/development_benchmark.json) and [training resources](artifacts/research/phase4/training_resources.json)
- [Full classification table by subgroup](artifacts/research/phase4/classification_comparison.csv), [full regression table by subgroup](artifacts/research/phase4/regression_comparison.csv), [feature comparison](artifacts/research/phase4/feature_comparison.json) and [paired uncertainty](artifacts/research/phase4/paired_uncertainty.json)
- [Out-of-fold classification predictions](artifacts/research/phase4/oof/classification), [out-of-fold regression predictions](artifacts/research/phase4/oof/regression), [development dangerous misses](artifacts/research/phase4/dangerous_misses.csv) and [research candidate artifacts](artifacts/research/phase4/candidates)

To repeat from the repository root with the existing research overlays, set `PYTHONPATH` to the `lightgbm` and `catboost` directories under `artifacts/research/phase4/.deps`. Use the project virtual environment to run `python -m artifacts.research.phase4.run_screen --output artifacts/research/phase4/repeat`. A separate output directory keeps the original results available.
