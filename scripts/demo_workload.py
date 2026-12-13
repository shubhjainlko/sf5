import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.service import OrbitGuard

svc = OrbitGuard(Path("registry/models/orbitguard.joblib"), Path("registry/decisions.sqlite"), classifier_release=Path("registry/releases/phase4d.json"))
summary = svc.workload_summary(policy_id="kelvins_esa", targets=[0.90, 0.95, 0.99])
print(f"Run {summary['run_id'][:8]} (n={summary['n_events']}, pos={summary['n_positive']}):")
for row in summary["targets"]:
    print(f"  target={int(row['target_recall']*100)}% k_ours={row['k_ours']['estimate']:.3f} k_base={row['k_baseline']['estimate']:.3f} reduction={row['workload_reduction']['estimate']*100:.1f}% alerts_saved={int(row['alert_reduction']['estimate'])}")
sim = svc.workload_simulate(policy_id="kelvins_esa", capacity_fraction=0.10, capacity_events_per_day=None, total_events_per_day=None, minutes_per_event=None)
print(f"At 10% capacity ({sim['events_reviewed']} events): missed baseline={sim['baseline_dangerous_missed']} vs ours={sim['ours_dangerous_missed']}")
