# OrbitGuard AI Phase 4E multi-horizon optimization

**Retain all serving models.** No 72h, 96h or 120h classifier passed every development decision gate. The ungated physics-enriched absolute-loss residual regressor reduced both overall and dangerous-event MAE against a matched out-of-fold reference at all three horizons. The 120h candidate also reduced both MAEs on the later-CDM subgroup with paired intervals below zero. It is the strongest candidate for independent regression confirmation. The available ESA data supplied no genuinely unused, suitable confirmation cohort. Phase 4E made no serving or API changes.

## Cohort and protocol

The target is **final recorded CDM risk** in log₁₀ collision probability. A dangerous event has final risk at or above −6. All model recommendations are advisory. All experiments used authentic ESA histories and each horizon's eligible CDMs only. Later-CDM presence is a retrospective grouping variable.

| Horizon | Development events / dangerous | With later CDM | Without later CDM | Dedicated calibration |
| --- | ---: | ---: | ---: | ---: |
| 72h | 5,918 / 153 | 4,601 / 56 | 1,317 / 97 | 1,680 / 45 |
| 96h | 5,498 / 146 | 4,547 / 77 | 951 / 69 | 1,558 / 44 |
| 120h | 4,971 / 128 | 4,439 / 85 | 532 / 43 | 1,398 / 36 |

- The development universe is the original Phase 4 event set. The 1,792 Phase 1 test events, 2,090 Phase 2 confirmation events and 1,791 dedicated calibration events were excluded from development and threshold selection at every horizon. The Phase 1 split covers all 11,942 training-release events forecastable at 48h. The 1,212 remaining training-release events cannot have observations at any earlier cutoff. Prior validated fingerprint provenance maps all 15,321 source events to the training or the already evaluated competition release. The 2,167 competition labels remained closed. [Split preparation](artifacts/research/phase4e/preparation.json) · [ESA provenance](docs/EXTERNAL_DATASET_PROVENANCE.md)
- Three stratified event-disjoint outer folds reused the Phase 4B framework. Column filtering, median preprocessing and positive-class weights were fit inside each model's training subset. Two inner cross-fits supplied sigmoid and threshold-selection scores on disjoint development subsets. The cost is `20 × FN + FP`. The gate and 50% hybrid retain the Phase 4 persistence recall guard. Development thresholds were frozen before the horizon-specific dedicated sigmoid fits.
- The **frozen deployed** row applies the exact saved model and threshold to the overlapping original training and validation population. Its scores are descriptive. The **matched refit** uses its estimator, weight and model-family recipe within the three development folds. At 72h this classifier is a random forest. At 96h and 120h it is XGBoost. All three reference regressors use the deployed residual recipe. The matched refit is the fairer development comparison, with no independent evidence implied.
- Base features came from the provenance-matched existing caches. Every horizon passed an independent eligibility census and six future-row removal, mutation and insertion checks with shared extraction. Cache representatives and the three ordered research feature sets were also checked against raw development CDMs. All three horizons use the saved Phase 4 estimator recipes and gate settings. [Training protocol](artifacts/research/phase4e/training_protocol.json)

## Classification

Cells give **false negatives / false positives / decision cost**. The horizon tables include average precision, ROC-AUC, precision, recall, F2, Brier, confusion matrices and separate later-CDM groups.

| Candidate | 72h | 96h | 120h |
| --- | ---: | ---: | ---: |
| Latest-CDM persistence | 12 / 235 / 475 | 19 / 300 / 680 | 22 / 347 / 787 |
| Frozen deployed, overlapping cohort | 3 / 87 / 147 | 3 / 177 / 237 | 3 / 313 / 373 |
| Matched deployed-recipe refit | 22 / 187 / 627 | 20 / 397 / 797 | 14 / 496 / 776 |
| CatBoost–persistence gate | 11 / 281 / 501 | 18 / 359 / 719 | 18 / 414 / 774 |
| Compact XGBoost | 10 / 288 / 488 | 34 / 295 / 975 | 25 / 580 / 1,080 |
| CatBoost with 50% persistence | 11 / 284 / 504 | 18 / 361 / 721 | 18 / 429 / 789 |

- **72h:** All three challengers passed both miss comparisons and cut cost against the matched refit. All failed the persistence cost gate. Compact XGBoost cut matched-refit cost by **139** with a paired 95% interval of **[−280, −3.98]** and added **13** cost versus persistence with interval **[−59, 64]**.
- **96h:** The gate and 50% hybrid passed both miss comparisons and lowered point cost versus the matched refit, and failed the persistence cost gate. Compact XGBoost failed all four gates. The CatBoost gate cost difference versus the matched refit was **−78 [−190.03, 30.03]**.
- **120h:** The CatBoost gate passed both cost gates and the persistence miss gate. It missed **4 more** dangerous events than the matched refit, with interval **[−1, 10]**, and its **13-point** cost reduction against persistence had interval **[−115, 80]**. The hybrid failed the matched miss gate and both cost gates. Compact XGBoost failed all four gates.
- Against the frozen model on its overlapping cohort, every classifier failed the reference miss and cost gates. Against persistence, paired evidence for positive classifier gains was inconclusive even where the point estimates improved. The intervals resample the same events 1,000 times within final-risk strata and condition on the fixed OOF predictions. They do not cover fit or recipe selection variability.

## Regression

Cells give **overall MAE / dangerous-event MAE** in log₁₀ risk units. The horizon tables also include RMSE and subgroup results.

| Candidate | 72h | 96h | 120h |
| --- | ---: | ---: | ---: |
| Latest-CDM persistence | 5.813 / 0.393 | 8.167 / 0.581 | 10.362 / 1.122 |
| Frozen deployed, overlapping cohort | 3.231 / 2.236 | 4.022 / 3.222 | 4.675 / 4.151 |
| Matched deployed-recipe refit | 3.941 / 5.906 | 4.894 / 7.830 | 5.743 / 9.172 |
| Physics residual with persistence gate | 4.232 / 1.113 | 5.825 / 1.682 | 7.185 / 2.395 |
| Ungated physics absolute-loss residual | 3.522 / 3.192 | 4.604 / 5.207 | 5.485 / 7.169 |

The ungated model passed both point gates versus the matched refit at every horizon. Paired 95% overall-MAE differences were **[−0.484, −0.354]**, **[−0.354, −0.225]** and **[−0.333, −0.188]**. The paired dangerous-event MAE differences were **[−3.159, −2.268]**, **[−3.154, −2.082]** and **[−2.637, −1.400]**. The gated residual failed the overall-MAE gate at all horizons. In the overlapping frozen-model comparison, the ungated model failed both point gates and the gated model failed the overall gate at every horizon.

For histories with later CDMs, the ungated model lowered dangerous-event MAE versus the matched refit from **10.258 to 6.977**, **10.660 to 7.894** and **10.768 to 9.147**. Its overall MAE was **4.176**, **5.015** and **5.547**, versus **4.232**, **5.047** and **5.706**. The later-CDM overall-MAE interval crosses zero at 72h and 96h. At 120h it is **[−0.236, −0.085]**, with a dangerous-event MAE interval of **[−2.351, −0.913]**. Persistence had the lowest dangerous-event MAE in both the full and later-CDM cohorts and much higher overall MAE in the later-CDM cohorts. Its zero error in the no-later-CDM subgroup is expected because the latest eligible risk is the final recorded risk there.

## Calibration, compatibility and eligibility

| Horizon | Final gate threshold | Compact XGBoost threshold | 50% hybrid threshold | Gate Brier on calibration fit |
| --- | ---: | ---: | ---: | ---: |
| 72h | 0.094099 | 0.071950 | 0.115835 | 0.01178 |
| 96h | 0.078523 | 0.043437 | 0.071278 | 0.01803 |
| 120h | 0.083840 | 0.040238 | 0.084566 | 0.01949 |

The CatBoost gate uses a post-gate sigmoid. At 120h the calibration partition had 36 dangerous events, so three component cross-fit folds gave each fit at least 20 positives. The 72h and 96h calibrations used two folds. A monotonic final sigmoid maps the development-chosen gate threshold without re-optimizing the advisory boundary. The table's Brier scores are apparent fitting-partition diagnostics. The development benchmark uses fold-local component calibration and is not an evaluation of the final fitted sigmoid and threshold.

The CatBoost gate worked in a temporary API instance using the existing forecast, CSV, blind replay, Stability Lab, model metadata and explanation contracts. Its CatBoost explanation reconstructed the served probability, and the existing 48h frozen analytics remained separate. Compact XGBoost's native feature contributions summed to its raw output. It would need the compact cutoff-feature mapping in production. Both physics regressors require additional raw telemetry. Sixteen fields used by the research physics extractor are absent from public JSON and CSV input, including relative RTN position and velocity, along with tracking and covariance fields. End-to-end candidate interval coverage, research-metric publication and review-rule effectiveness remain unverified. [Compatibility results](artifacts/research/phase4e/verification.json)

**Eligibility:** Keep the current 72h, 96h and 120h models. If a genuinely unused cohort becomes available, precommit the 120h ungated physics residual candidate, its feature mapping and the overall and dangerous-event MAE gates before opening outcomes. The 72h and 96h regression results merit secondary confirmation. Hold all classifier alternatives at research status. The validated 48h classifier, its exact threshold `0.06099217107438958`, and its risk and interval models remain active on `127.0.0.1:8000`.

## Deliverables and resources

| Horizon | Classification | Regression | Paired 95% intervals | Gates | Calibrators and fitted candidates |
| --- | --- | --- | --- | --- | --- |
| 72h | [CSV](artifacts/research/phase4e/72h/classification.csv) | [CSV](artifacts/research/phase4e/72h/regression.csv) | [JSON](artifacts/research/phase4e/72h/paired_uncertainty.json) | [JSON](artifacts/research/phase4e/72h/acceptance.json) | [Calibration](artifacts/research/phase4e/72h/calibration.json) · [Joblib](artifacts/research/phase4e/72h/candidates.joblib) |
| 96h | [CSV](artifacts/research/phase4e/96h/classification.csv) | [CSV](artifacts/research/phase4e/96h/regression.csv) | [JSON](artifacts/research/phase4e/96h/paired_uncertainty.json) | [JSON](artifacts/research/phase4e/96h/acceptance.json) | [Calibration](artifacts/research/phase4e/96h/calibration.json) · [Joblib](artifacts/research/phase4e/96h/candidates.joblib) |
| 120h | [CSV](artifacts/research/phase4e/120h/classification.csv) | [CSV](artifacts/research/phase4e/120h/regression.csv) | [JSON](artifacts/research/phase4e/120h/paired_uncertainty.json) | [JSON](artifacts/research/phase4e/120h/acceptance.json) | [Calibration](artifacts/research/phase4e/120h/calibration.json) · [Joblib](artifacts/research/phase4e/120h/candidates.joblib) |

The run trained **108 estimators**, including fold and final refits. These were 30 CatBoost classifiers, 30 compact XGBoost classifiers, 9 matched random forest classifiers, 18 matched XGBoost classifiers, 12 physics absolute-loss residual regressors and 9 matched residual regressors. Fitting was serial with at most four native threads. Preparation took **206.57 s**, training and calibration **112.89 s**, and final benchmark calculation **7.23 s**. Peak measured research-process working set was **0.39 GiB**, with about **2.58 GiB** available at preparation launch. Elapsed time from preparation launch to final verification was **11 min 7 s**, including checks and retries. [Runtime and resources](artifacts/research/phase4e/runtime.json)

**41 tests passed in 86.81 s**, with the existing Starlette test-client deprecation warning. All **31 protected SHA-256 hashes** matched before and after. Sixty resamples were independently recomputed against the existing metric implementation. Live health, the exact 48h threshold, all four model versions and the OpenAPI document matched. [Verification](artifacts/research/phase4e/verification.json) · [Candidate manifest](artifacts/research/phase4e/candidate_manifest.json)

The feature caches, fold checkpoints and candidate files are stored under `artifacts/research/phase4e/`. To resume from the repository root, use the project virtual environment and run `python -m artifacts.research.phase4e.prepare`, then `python -m artifacts.research.phase4e.train`, `python -m artifacts.research.phase4e.benchmark` and `python -m artifacts.research.phase4e.verify`. Training itself supplies the four-thread environment limit. Set `OMP_NUM_THREADS`, `OPENBLAS_NUM_THREADS` and `MKL_NUM_THREADS` to `4` for the other commands. Completed feature and fold checkpoints are reused. [Machine-readable results and before/after hash record](artifacts/research/phase4e/results.json)
