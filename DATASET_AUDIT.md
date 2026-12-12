# ESA conjunction data audit

The preserved source is the official Kelvins `train_data.zip`. It contains a CRC-verified `train_data.csv` of 233,600,296 uncompressed bytes. The ZIP is 87,718,091 bytes with SHA-256 `68362fe5629cc80f17291f2d73f733bf4e922675e37b91a8ee79afadb46f3edc`. The downloaded file contains 162,634 CDMs, 13,154 conjunction events and 103 columns, matching the official documentation. [ESA Kelvins data](https://kelvins.esa.int/collision-avoidance-challenge/data/)

The data consists of anonymized conjunction messages collected by ESA from 2015 through 2019. Credit Dario Izzo, Francesca Letizia, Jose Martinez-Heras, Klaus Merz, Jan Siminski and Thomas Uriot, and ESA's Advanced Concepts Team and Space Debris Office. The Zenodo release is listed under CC BY 4.0. [ESA archive DOI](https://doi.org/10.5281/zenodo.4463683) · [License metadata](https://datasetcatalog.nlm.nih.gov/dataset?q=0002193023)

## Observed counts

| Horizon | Eligible labeled events | High risk | Low risk | Final CDM after the cutoff |
| ---: | ---: | ---: | ---: | ---: |
| 48 h | 11,942 | 323 | 11,619 | 8,892 |
| 72 h | 11,273 | 302 | 10,971 | 8,772 |
| 96 h | 10,481 | 285 | 10,196 | 8,652 |
| 120 h | 9,484 | 248 | 9,236 | 8,440 |

All 13,154 events have final risk labels, with 365 high-risk and 12,789 low-risk events across the whole archive. At 48 hours the low-to-high class ratio is about 36 to 1. Event histories contain 1–23 CDMs with a median of 13. The median consecutive CDM gap is 8.07 hours. There are zero exact duplicate rows and zero duplicate event–time pairs in the downloaded training archive. `time_to_tca` ranges from −0.150 to 6.994 days, including source CDMs created after TCA. Recorded log-risk ranges from −30 to −1.443.

## Interpretation and evaluation

- `event_id` groups CDMs. The training pipeline excludes event and mission identifiers from model inputs.
- `time_to_tca` is CDM creation-to-TCA in days. The inclusive 48-hour cutoff is `time_to_tca >= 2`. Receipt timestamps and absolute event dates are absent. Creation time is the availability proxy for this release.
- `risk` is base-10 log collision probability. Final risk uses the last CDM in each source event, including rows with negative time-to-TCA when present. The positive label is final log-risk at least `-6` by default. This target represents ESA's recorded risk estimate. [ESA scoring](https://live.kelvins.esa.int/collision-avoidance-challenge/scoring/)
- The publication describes hand-picking an enriched official test set for the competition. Kelvins publishes cutoff-censored test inputs and Zenodo catalogs the release with labels. Zenodo's archive download returned HTTP 403 from this network, so the benchmark uses four seeded stratified, event-disjoint partitions from the authentic Kelvins labeled training archive. The 48-hour partition has 6,568 training, 1,791 validation, 1,791 calibration and 1,792 held-out test events. Earlier horizons use the eligible subset within each partition. [Challenge design paper](https://arxiv.org/abs/2008.03069)
- Some histories have a last recorded message at or before the prediction cutoff in chronological time. Persistence is especially strong in that subgroup. The benchmark reports results separately for held-out events with and without a later message. Subgroup membership is computed for evaluation using the recorded final message.
- ESA publishes relative RTN components, covariance descriptors and anonymized object attributes. The challenge table lacks paired absolute state vectors and absolute epochs for reconstructing object trajectories. No orbital reconstruction is provided.

The [machine-readable audit](artifacts/metrics/dataset_audit.json) contains per-column types and missing counts, exact and timestamp-tied duplicate counts, event history length and sampling gap quantiles, risk and timing ranges, final-label prevalence, and per-horizon eligibility. The [split manifest](artifacts/metrics/split_manifest.json) stores every benchmark event ID with its assigned partition.
