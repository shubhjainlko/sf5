# ESA conjunction data audit

The preserved source is the official Kelvins `train_data.zip`. It contains a CRC-verified `train_data.csv` of 233,600,296 uncompressed bytes. The ZIP is 87,718,091 bytes with SHA-256 `68362fe5629cc80f17291f2d73f733bf4e922675e37b91a8ee79afadb46f3edc`. The downloaded file contains 162,634 CDMs, 13,154 conjunction events and 103 columns, matching the official documentation. [ESA Kelvins data](https://kelvins.esa.int/collision-avoidance-challenge/data/)

The data consists of anonymized conjunction messages collected by ESA from 2015 through 2019. Credit Dario Izzo, Francesca Letizia, Jose Martinez-Heras, Klaus Merz, Jan Siminski and Thomas Uriot, and ESA's Advanced Concepts Team and Space Debris Office. The Zenodo release is listed under CC BY 4.0. [ESA archive DOI](https://doi.org/10.5281/zenodo.4463683) · [License metadata](https://datasetcatalog.nlm.nih.gov/dataset?q=0002193023)

## Interpretation and evaluation

- `event_id` groups CDMs. The training pipeline excludes event and mission identifiers from model inputs.
- `time_to_tca` is CDM creation-to-TCA in days. The inclusive 48-hour cutoff is `time_to_tca >= 2`. Receipt timestamps and absolute event dates are absent. Creation time is the availability proxy for this release.
- `risk` is base-10 log collision probability. Final risk uses the last CDM for each event. The positive label is final log-risk at least `-6` by default. This target represents ESA's recorded risk estimate. [ESA scoring](https://live.kelvins.esa.int/collision-avoidance-challenge/scoring/)
- The publication describes hand-picking an enriched official test set for the competition. Kelvins publishes cutoff-censored test inputs and Zenodo catalogs the release with labels. Zenodo's archive download returned HTTP 403 from this network, so the benchmark uses four seeded stratified, event-disjoint partitions from the authentic Kelvins labeled training archive. The split is 55% train and approximately 15% each validation, calibration and held-out test. [Challenge design paper](https://arxiv.org/abs/2008.03069)
- Some histories have a last recorded message at or before the prediction cutoff in chronological time. Persistence is especially strong in that subgroup. The benchmark reports results separately for held-out events with and without a later message. Subgroup membership is computed for evaluation using the recorded final message.
- ESA publishes relative RTN components, covariance descriptors and anonymized object attributes. The challenge table lacks paired absolute state vectors and absolute epochs for reconstructing object trajectories. No orbital reconstruction is provided.

The [machine-readable audit](artifacts/metrics/dataset_audit.json) contains per-column types and missing counts, exact and timestamp-tied duplicate counts, event history length and sampling gap quantiles, risk and timing ranges, final-label prevalence, and per-horizon eligibility. The [split manifest](artifacts/metrics/split_manifest.json) stores every benchmark event ID with its assigned partition.
