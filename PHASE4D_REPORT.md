# OrbitGuard AI Phase 4D deployment report

The frozen Phase 4C classifier is active on the existing local API at `127.0.0.1:8000`. The successful cutover took **15.01 seconds** through live model-version, threshold and metrics verification. The service uses the existing SQLite audit database.

| Horizon | Active classifier version | Continuous risk and intervals |
| --- | --- | --- |
| 48h | `og-phase4c-6bcce1e51daf-48h` | `og-2e70d0fd4733-48h` |
| 72h | `og-2e70d0fd4733-72h` | Original 72h bundle |
| 96h | `og-2e70d0fd4733-96h` | Original 96h bundle |
| 120h | `og-2e70d0fd4733-120h` | Original 120h bundle |

The classifier uses the byte-identical saved CatBoost–persistence gate, fitted sigmoid calibration, frozen ordering of 80 features and fitted missing-value handling. The advisory triggers at calibrated dangerous-event probability `0.06099217107438958`. Dangerous events are defined using the physical threshold of `−6` in log₁₀ final recorded CDM collision risk. The retained risk prediction and interval are continuous log₁₀ values. [Release manifest](artifacts/releases/phase4d.json)

## Frozen ESA results

The benchmark covers 2,167 event-disjoint conjunctions from the risk-enriched ESA competition cohort, including 150 dangerous events. The comparison uses cost `20 × FN + FP`.

| 48h decision policy | Recall | False negatives | False positives | Cost |
| --- | ---: | ---: | ---: | ---: |
| Frozen CatBoost–persistence gate | 80.7% | 29 | 80 | 660 |
| Latest-CDM persistence | 76.7% | 35 | 63 | 763 |
| Previously deployed 48h classifier | 46.0% | 81 | 35 | 1,655 |

Cost fell **60.1%** against the previously deployed classifier and **13.5%** against persistence. Dangerous misses fell **64.2%** against the previously deployed classifier. The paired 95% intervals for the cost difference, calculated as candidate minus reference, were **[−1,226.15, −770.00]** against the previous classifier and **[−207, −21]** against persistence. The existing metrics endpoint exposes the frozen benchmark separately from historical results. Phase 4D did not access locked labels or repeat outcome evaluation. [Locked benchmark](artifacts/research/phase4c/locked_evaluation_benchmark.json) · [Paired uncertainty](artifacts/research/phase4c/paired_uncertainty.json)

## Compatibility and verification

- All **41 automated tests passed** in **99.57 seconds**, with one existing Starlette deprecation warning. The six new tests cover the frozen release and its rollback. Live integration verified 24 paths and 25 operations, and the generated OpenAPI schema preserves existing response fields and required fields. [Test results](TEST_RESULTS.md) · [API contract](API_CONTRACT.md) · [HTTP examples](docs/api_examples.json)
- All 2,167 saved blind predictions matched in action and within `1e-12` for classifier probability. The retained risk estimates and both interval endpoints also matched within `1e-12`. Cutoff mutation checks, CSV prediction, replay, Stability Lab, operator actions, audit and printable assessments passed.
- The explanation endpoint returns CatBoost Tree SHAP contributions in raw CatBoost log-odds, the component calibrations, the persistence blend weight and probability effect, and the final sigmoid adjustment. The decision simulator uses saved development evidence and labels that source separately.
- Rollback switched the local API to the original 48h classifier during the cutover check. The first check compared a PowerShell-parsed decimal with a floating-point literal, which triggered rollback despite the correct threshold on the wire. The successful check verified the exact threshold in raw JSON. Automated tests also verified invalid-checksum fallback and audit persistence across rollback. The original serving bundle and a byte-identical backup remain available. [Deployment and rollback](docs/PHASE4D_DEPLOYMENT.md)

## Remaining limitations

The locked ESA cohort is event-disjoint and risk-enriched within the original ESA collection. Mission-held-out results were mixed. Deployment improved decision cost at the evaluated threshold and increased false positives to 80 from 35 for the previous model and 63 for persistence. Persistence had a lower Brier score on this cohort. Phase 4D keeps the historical Stability Lab rules and labels their validation scope. Phase 4 classifier-specific Stability Lab detection has not been measured.

Phase 4C regression and interval candidates failed their acceptance gates. The retained residual regressor had overall MAE **3.7985** and dangerous-event MAE **9.9802** in log₁₀ risk units on the competition cohort. The retained interval achieved **82.42%** coverage against a nominal **90%** with mean width **18.09** log₁₀ units. All recommendations remain advisory. [Phase 4C evaluation report](PHASE4C_REPORT.md)
