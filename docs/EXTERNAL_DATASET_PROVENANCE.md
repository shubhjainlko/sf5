# Locked ESA Kelvins cohort provenance and handling

**Cohort:** `esa_kelvins_official_test` · **Use:** one locked, event-disjoint 48-hour evaluation. Source data are attributed to Dario Izzo, Francesca Letizia, Jose Martinez-Heras, Klaus Merz, Jan Siminski, Thomas Uriot and ESA under CC BY 4.0. [Dataset DOI](https://doi.org/10.5281/zenodo.4463683) · [License and release metadata](https://datasetcatalog.nlm.nih.gov/dataset?q=0002193023) · [Competition schema](https://live.kelvins.esa.int/collision-avoidance-challenge/data/)

## Identity and integrity

The [validation manifest](external_dataset_validation.json) records SHA-256 digests for the original ZIP, extracted files, standalone public test and prepared outputs. It also records the verified archive member inventory, complete schemas, missingness, event coverage and overlap counts. The release ZIP matched the MD5 recorded in the repository, and all extracted members matched the ZIP entries. The bundled training ZIP matched the frozen local ESA archive.

The original training, public test and private label rows were independently mapped to `raw_data_2015-2019.gz`. The fingerprint uses time-to-TCA, miss distance, relative speed, all six relative RTN components, and both objects’ three position sigmas. Each finite value is normalized to 11 significant digits for the first lookup. The single remaining row resolved at 10 significant digits. Fingerprints use fixed-order little-endian 64-bit float bytes and SHA-256. The lookup excludes numeric release IDs, mission IDs and risk values. Candidate matches must be unique and pass a numeric tolerance check and a separate mission consistency check. Whole-event mappings must be one to one. A second overlap check compares time-aware geometry, geometry without time-to-TCA, and order-independent multisets of 48-hour-eligible observation fingerprints.

Public `risk` is a per-observation value. Private `true_risk` is the final recorded CDM risk. Public and private `event_id` joins were cross-checked against the mapped raw-event IDs. Each private row matches the minimum `time_to_tca` in its raw event and its recorded `risk` within an absolute tolerance of `1e−12`. The evaluator should join on `event_id` **within this cohort**. Numeric IDs are reused in the original ESA training namespace.

## Prepared files and evaluation controls

- `external_datasets/locked_kelvins_48h/observations.csv.gz` contains only public, cutoff-eligible rows, sorted by event and descending time-to-TCA. The 40-column projection retains `event_id`, the 23 current observation fields, and the extra telemetry needed for the Phase 4B physics features. The projection omits mission IDs and weather fields. Preserve source units and missing values, and pass histories through `ml.features.extract_features` at 48 hours for the existing feature set.
- `external_datasets/locked_kelvins_48h/ground_truth/labels.csv.gz` contains `event_id` and `final_risk_log10`. It stays separate while features are built and predictions are written. Join it for scoring after the candidate, input mapping, calibration, policy thresholds and metrics are frozen.
- Verify the two output SHA-256 hashes before the locked run. Use the cohort only for that evaluation. Training and calibration continue to use their existing, dedicated paths and manifests. `/external_datasets/` is ignored by Git, and the lock directory sits outside the trainer’s raw and processed data paths.

The holdout uses the same anonymized ESA collection and the competition’s hand-picked sampling. It provides an event-disjoint test of the recipe. Dates and receipt timestamps are unavailable, and performance on future operational conjunctions remains a separate validation question.

The [preparation script](../scripts/prepare_esa_evaluation.py) verifies archive membership, cutoff, label provenance and disjointness before producing the separate files. It refuses to overwrite an existing lock.
