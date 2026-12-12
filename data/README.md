# ESA Kelvins Dataset Directory

Place the official ESA Kelvins Collision Avoidance Challenge CSV files here to train and evaluate on real mission data:

- `data/train_data.csv` (used for training, validation, and held-out event-split testing)
- `data/test_data.csv` (optional unlabeled or held-out evaluation CSV)

If `data/train_data.csv` is not present, `ml/train.py` and the backend automatically generate and use `data/synthetic_kelvins.csv` with the exact same core schema:

| Column | Description |
| --- | --- |
| `event_id` | Unique identifier for a close-approach conjunction event |
| `time_to_tca` | Days remaining until Time of Closest Approach (cutoff: `>= 2.0` days = T-48h) |
| `risk` | $\log_{10}$ probability of collision (`>= -6.0` is high risk) |
| `miss_distance` | Predicted closest approach distance (meters) |
| `relative_speed` | Relative velocity between chaser and target (m/s) |
| `c_sigma_r`, `c_sigma_t`, `c_sigma_n` | Chaser radial, transverse, normal position uncertainty (m) |
| `t_sigma_r`, `t_sigma_t`, `t_sigma_n` | Target radial, transverse, normal position uncertainty (m) |
| `max_risk_estimate` | Worst-case $\log_{10}$ collision risk estimate |
| `mahalanobis_distance` | Normalized miss distance accounting for combined covariance |
