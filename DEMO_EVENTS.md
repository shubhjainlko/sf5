# OrbitGuard AI demo events

The six examples come from the frozen ESA held-out catalog. All four forecast horizons (48h, 72h, 96h and 120h) are available for every event below. The behaviour shown is for the original serving models at 48h. Outcomes describe **final recorded CDM risk** against the −6 log₁₀ research threshold. All recommendations are **advisory**.

| Event ID | Demonstration | What to show at 48h | Facilitator outcome after reveal |
| --- | --- | --- | --- |
| `11953` | Correct dangerous prediction | `MANOEUVRE`. Observation stability is 1.00. The uncertainty warning and mandatory approval remain visible. | Dangerous |
| `7088` | Correct non-dangerous prediction | `NO_MANOEUVRE`. The stale-history scenario flips the action. | Non-dangerous |
| `6124` | Increasing observed risk | Earliest to latest usable CDM risk changes from −30.00 to −7.37 log₁₀. | Non-dangerous |
| `4408` | Decreasing observed risk | Earliest to latest usable CDM risk changes from −3.56 to −30.00 log₁₀. | Non-dangerous |
| `5427` | Unstable recommendation | Observation stability is 0.50. Seeded subsampling, synthetic risk perturbation and stale history flip the action. | Non-dangerous |
| `5253` | Missed dangerous event | `NO_MANOEUVRE` with observation stability 1.00. Lab priority review is false. Mandatory approval and the uncertainty warning still apply. | Dangerous |

1. Open `GET /api/v1/events/{event_id}/replay?horizon_hours=48`. Show cutoff-eligible CDMs, the persistence baseline, the forecast interval, and the advisory action before revealing the outcome.
2. Open `GET /api/v1/events/{event_id}/stability?horizon_hours=48` for scenario detail. Compare `5427` and `5253` to demonstrate how scenario agreement and forecast correctness can diverge.
3. On explicit reveal, request the replay `outcome_url`. Include the replay `audit_id` as a query parameter if the operator wants an outcome-inclusive report. The original assessment remains available in blind form.
4. Record a simulated approval or override by audit ID. Download `GET /api/v1/decisions/{audit_id}/assessment`. Add `include_outcome=true` only after the matching audit-linked reveal.

The held-out examples illustrate behaviour already measured on the frozen benchmark. They were selected for demonstration after evaluation. Use the [frozen verification](TEST_RESULTS.md) and [Phase 2 review analysis](PHASE2_REPORT.md) for aggregate performance claims.
