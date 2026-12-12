# ESA Kelvins external evaluation dataset

**Ready for one locked 48-hour evaluation.** The official competition test contains **24,484 CDMs and 2,167 conjunctions**. All observations meet the cutoff, all events have exactly one verified final recorded CDM risk label, and raw-source mapping found zero event overlap with the original training archive or any checked local cohort. The competition test and training files come from the same ESA collection. It is an event-disjoint competition benchmark with an enriched sampling design. [ESA competition data](https://live.kelvins.esa.int/collision-avoidance-challenge/data/) · [Zenodo release](https://doi.org/10.5281/zenodo.4463683)

## Downloaded inventory

| File | Bytes | Contents |
| --- | ---: | --- |
| `Collision Avoidance Challenge - Dataset.zip` | 221,128,642 | Official distribution archive |
| Standalone `test_data.csv` | 35,303,060 | 24,484 × 103 public cutoff-eligible CDMs for 2,167 events |
| Bundled `kelvins_competition_data/test_data.csv` | 35,303,060 | Byte-identical copy of the standalone test |
| `kelvins_competition_data/test_data_private.csv` | 3,042,300 | 2,167 × 103 final-CDM rows, with `true_risk` in place of `risk` |
| `kelvins_competition_data/train_data.zip` | 87,718,091 | Byte-identical copy of the frozen training ZIP. Its `train_data.csv` member is 233,600,296 bytes with 162,634 rows, 103 columns and 13,154 events |
| `raw_data/raw_data_2015-2019.gz` | 118,399,589 | 199,082 × 103 source CDMs for 15,321 events |
| `raw_data/raw_data_2015-2019.txt` | 8,020 | ESA collection and field documentation |

Every extracted member matched the SHA-256 computed directly from its archive entry. The outer ZIP also matched the repository-recorded Zenodo MD5. Exact column names, data types, byte sizes and full SHA-256 values are in the [validation manifest](docs/external_dataset_validation.json).

## Cutoff and labels

- The 103 public columns and their parsed types match the frozen training table exactly. `time_to_tca` is CDM creation relative to TCA in days and ranges from **2.000213 to 6.993169**. There are zero observations below or exactly at two days, zero invalid timing or observed-risk values, zero exact duplicate rows, and zero duplicate event–time pairs. Histories contain **1–17** CDMs.
- The largest missing fields are chaser RCS (**7,465 rows, 30.49%**), each weather index (**1,329, 5.43%**), several velocity-covariance fields (**1,217–1,223, 4.97–5.00%**), and target RCS (**499, 2.04%**). Several chaser position covariance and tracking fields are missing in six rows (**0.02%**). The manifest lists each field and its exact rate. Missing measurements remain missing in the prepared observations.
- The public and private event IDs join one to one, with zero unmatched IDs, duplicate labels, conflicting labels or invalid labels. The label CDM times range from **−0.066980 to 0.977200 days** to TCA. All 2,167 `true_risk` values matched the last CDM in the mapped raw event within `1e−12` log₁₀ units. The prepared label field is `final_risk_log10`, meaning final recorded CDM risk expressed as log₁₀ collision probability. [ESA target definition](https://live.kelvins.esa.int/collision-avoidance-challenge/data/)

## Overlap by cohort

| Existing cohort | Matching released numeric IDs | Matching raw-source events | Matching observation or 48h history fingerprints |
| --- | ---: | ---: | ---: |
| Original ESA training | 2,167 | 0 | 0 |
| Phase 1 test | 281 | 0 | 0 |
| Phase 2 confirmation | 348 | 0 | 0 |
| Phase 4 development | 1,056 | 0 | 0 |
| Dedicated calibration | 291 | 0 | 0 |

The competition files reuse numeric IDs in separate namespaces. Fingerprinting relative time, geometry and covariance resolved all **162,634 training CDMs**, **24,484 public test CDMs** and **2,167 private label CDMs** to unique raw source rows. The public and private mappings identify the same 2,167 raw conjunctions. The release has relative timestamps and anonymized identifiers, so this verifies disjoint encounters within the release and leaves chronological and cross-provider generalization unmeasured.

## Prepared files

- [Observations](external_datasets/locked_kelvins_48h/observations.csv.gz) contain 24,484 rows and 40 columns. All 2,167 histories passed the shared 48-hour feature extraction boundary.
- [Ground truth](external_datasets/locked_kelvins_48h/ground_truth/labels.csv.gz) contains 2,167 rows and two columns. Keep it separate until the final candidate and scoring protocol are frozen.
- [Validation manifest](docs/external_dataset_validation.json), [provenance and handling](docs/EXTERNAL_DATASET_PROVENANCE.md) and [preparation script](scripts/prepare_esa_evaluation.py) record the checks and data lineage. The data directory is Git-ignored.

Independent verification rechecked the nine input and output SHA-256 digests, exact observation and label round trips, the label join and all 13 protected project hashes. Ten feature-firewall and partition tests passed. The reserved model evaluation has yet to run.
