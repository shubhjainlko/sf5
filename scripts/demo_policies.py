import sys; from pathlib import Path; sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.service import OrbitGuard

svc = OrbitGuard(Path("registry/models/orbitguard.joblib"), Path("registry/decisions.sqlite"), classifier_release=Path("registry/releases/phase4d.json"))
for pid in ("kelvins_esa", "nasa_cara", "custom"):
    res = svc.evaluate_policy(policy_id=pid, split="test", cost_ratio=20.0)
    print(f"{pid}: n={res['n_events']} pos={res['n_positive']} status={res['status']} missed={res['model']['missed_threats']} unnec={res['model']['unnecessary_manoeuvres']}")
