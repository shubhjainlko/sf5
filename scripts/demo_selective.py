import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.service import OrbitGuard

svc = OrbitGuard(Path("registry/models/orbitguard.joblib"), Path("registry/decisions.sqlite"), classifier_release=Path("registry/releases/phase4d.json"))
curve = svc.selective_curve(policy_id="kelvins_esa")
print(f"Run {curve['run_id'][:8]}: ours_aurc={curve['ours_aurc']['estimate']:.4f} base_aurc={curve['baseline_aurc']['estimate']:.4f} improved={curve['improvement_observed']}")
op = svc.selective_operating_point(policy_id="kelvins_esa", max_escalation_rate=0.20)
print(f"Operating point (val<=20% esc): cutoff={op['trust_cutoff']:.3f} test_esc={op['test_escalation_rate']*100:.1f}% test_err={op['test_error_rate']*100:.2f}%")
