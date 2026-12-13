# Earliest Trusted Decision Time (`ml/leadtime.py`)

OrbitGuard AI evaluates how early a conjunction manoeuvre decision can be trusted across a sweep of cutoffs $C = \{6, 5, 4, 3, 2\}$ days before TCA (`T-6d` down to `T-2d`). At cutoff $c$, all CDMs with `time_to_tca < c` are masked out before invoking `ml.features.extract_features(eligible, 48)` (`T-48h` firewall invariant).

## Core Definitions

1. **Available at cutoff $c$:** An event is eligible at cutoff $c$ if it contains at least one valid risk observation with `time_to_tca >= c` days.
2. **Stacked Cutoff Models (`registry/models/leadtime_model.joblib`):** A single stacked feature table includes `cutoff_days` alongside `extract_features` aggregates across `train`, `validation`, and `calibration` partitions (strictly event-disjoint by `event_id`). A `LGBMRegressor` predicts final $\log_{10}(\text{risk})$ with calibration conformal 90% intervals, while an `XGBClassifier` calibrated via logistic (Platt) scaling estimates $P(\text{final} \ge -6)$.
3. **Matched Validation False-Alarm Budget:** For each cutoff $c$, the operating threshold $\theta_c$ is selected strictly on the **validation** split so OrbitGuard's negative false-positive rate matches the Persistence baseline (`risk_latest >= -6`) at cutoff $c$. This makes recall directly comparable across cutoffs without threshold leakage.
4. **All-Available vs. Common Subset:**
   - **All-Available:** Evaluates every held-out test event available at cutoff $c$ (`n=1,302` at `T-6d` up to `n=1,792` at `T-2d`). Earlier cutoffs contain fewer events and fewer than 30 dangerous events at `T-6d`, triggering low-statistical-power warnings.
   - **Common Subset:** Holds event composition fixed across all five cutoffs (only events present at every $c \in \{6, 5, 4, 3, 2\}$) so cohort shifts never masquerade as a recall trend.
5. **Earliest Stable vs. Earliest Correct Time:**
   - **Earliest Stable Time (live, label-free):** Largest cutoff $c$ whose decision matches every later available cutoff down to `T-2d`.
   - **Earliest Correct Time (evaluation only):** Largest cutoff $c$ whose decision matches the true recorded high-risk outcome at $c$ and at every later cutoff down to `T-2d`.
   - **Flip Count:** Number of decision transitions along the available descending sequence.

## Guardrails & Honest Reporting
- All evaluation runs persist in SQLite `leadtime_runs` keyed by `(model_version, data_hash)` with 1,000-resample event bootstrap 95% confidence intervals (`seed=42`).
- Cutoffs with `< 30` dangerous events flag `low_statistical_power: true`.
- Outcomes measure **final recorded CDM risk** (a proxy label, not an observed collision), and recommendations remain strictly advisory: *"Recommendation only. An operator approves every action."*

## Observed Held-Out Evaluation (`run_id=9666a26a`, `n=1,792` test events)
- **All-available (matched validation FPR):** `T-6d` `75.9%` vs Persistence `82.8%` (`n=1,302`, `+29`, low statistical power); `T-5d` `78.9%` vs `81.6%` (`n=1,450`, `+38`); `T-4d` `88.4%` vs `86.0%` (`n=1,584`, `+43`); `T-3d` `89.6%` vs `83.3%` (`n=1,696`, `+48`); `T-2d` `89.8%` vs `91.8%` (`n=1,792`, `+49`).
- **Common subset (`n=1,302`, `+29`, `< 30` low statistical power):** `T-6d` `75.9%` vs `82.8%`; `T-5d` `86.2%` vs `89.7%`; `T-4d..T-2d` `93.1%` vs `93.1%`.
- **Honest interpretation:** OrbitGuard matches or leads Persistence at `T-4d` and `T-3d` on all available events (`88.4%` vs `86.0%`, `89.6%` vs `83.3%`), does not beat Persistence at equal FPR at `T-6d`, `T-5d`, or `T-2d`, and tracks identical `93.1%` recall from `T-4d` onward on the fixed common subset. Among `49` dangerous test events, `24` stabilized at `T-6d` (`22` earliest-correct at `T-6d`).
