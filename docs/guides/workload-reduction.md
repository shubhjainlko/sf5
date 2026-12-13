# Workload Reduction Guide

OrbitGuard AI evaluates analyst review-queue efficiency by ordering held-out test events by calibrated $P(\text{high-risk})$ versus the latest pre-cutoff `risk_log10` persistence baseline (`ml/workload.py`).

## Definitions & Deterministic Tie Handling
- **Tie handling:** Events are sorted deterministically by `(-score, str(event_id))`, and identical-score tie groups distribute positive label mass evenly across the group so `gain_curve` and `k_at_recall` are independent of input row order and give `workload_reduction = 0.0` when two score vectors are identical.
- **Workload at target recall ($90\%$, $95\%$, $99\%$):** Smallest fraction $k$ of reviewed events reaching target recall, with `workload_reduction = 1 - k_ours / k_baseline` and `alert_reduction = fp_baseline - fp_ours`, each backed by 1,000-resample seeded event bootstrap 95% CIs stored in SQLite (`workload_runs`).
- **Capacity simulation (`POST /api/v1/workload/simulate`):** Rejects `capacity_fraction` outside `(0, 1]` with HTTP `422` and omits `hours_saved` (`null`) unless `minutes_per_event` is explicitly provided.
- **Caveats:** Relative comparison on identical held-out events; final recorded CDM risk is a proxy label; `Recommendation only. An operator approves every action.`
