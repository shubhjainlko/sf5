"""Phase 1 scientific, leakage-invariance, stability, telemetry-quality, and /api/evaluate tests."""

from pathlib import Path

from fastapi.testclient import TestClient
import joblib
import numpy as np
import pandas as pd
import pytest

from app.main import create_app
from app.provenance import observation_provenance
from ml.features import DEFAULT_RISK_THRESHOLD, OBSERVATION_COLUMNS, assess_telemetry_quality, extract_features
from ml.stability import assess, canonical_stability_label, compute_confidence_band

ROOT = Path(__file__).resolve().parents[1]
MODEL = ROOT / "registry" / "models" / "orbitguard.joblib"


def test_canonical_stability_and_confidence_demotion_invariants() -> None:
    # 4/5 (0.80) with no review_flag -> FIRM; 4/5 with review_flag -> BORDERLINE (never FRAGILE)
    assert canonical_stability_label(0.80, False, 0.80) == "FIRM"
    assert canonical_stability_label(0.80, True, 0.80) == "BORDERLINE"
    assert canonical_stability_label(0.70, True, 0.80) == "BORDERLINE"
    assert canonical_stability_label(0.59, True, 0.80) == "FRAGILE"
    assert canonical_stability_label(None, True, 0.80) == "FRAGILE"

    # Never FIRM when review_flag is True; never FRAGILE when score >= 0.80
    for score in (None, 0.0, 0.4, 0.6, 0.8, 0.85, 1.0):
        for flag in (False, True):
            effective_flag = True if (score is None or score < 0.80) else flag
            label = canonical_stability_label(score, effective_flag, 0.80)
            if effective_flag:
                assert label != "FIRM"
            if score is not None and score >= 0.80:
                assert label != "FRAGILE"

    band_high, dem_high = compute_confidence_band(0.001, 1.0 / 21.0, "NO_MANOEUVRE", True)
    assert (band_high, dem_high) == ("MEDIUM", True)
    band_med, dem_med = compute_confidence_band(0.03, 1.0 / 21.0, "NO_MANOEUVRE", True)
    assert (band_med, dem_med) == ("LOW", True)


def test_cross_model_contradiction_triggers_disagreement() -> None:
    if not MODEL.is_file():
        pytest.skip("Trained OrbitGuard model artifact is required")
    bundle = joblib.load(MODEL)
    model_48 = bundle["models"][48]
    # Find or construct an event and test forced contradiction via modified residual quantile
    eid, base_rows = next(
        (k, df) for k, df in bundle["catalog"].items() if len(df) >= 5
    )
    # Build synthetic copy of model where LightGBM upper 90% is forced below -6 while XGBoost predicts MANOEUVRE
    manoeuvre_id = next(
        (k for k, out in bundle["outcomes"].items() if out["dangerous"] and len(bundle["catalog"][k]) >= 5),
        eid,
    )
    rows = bundle["catalog"][manoeuvre_id]
    # Find high-risk event where XGB says MANOEUVRE at low cost threshold R=1000
    low_thr_model = {
        **model_48,
        "decision_threshold": 1e-4,
        "residual_q05": -5.0,
        "residual_q95": 0.0,
        "target_floor_clip": -12.0,
        "direct": _ConstantReg(-9.5),
        "residual": _ConstantReg(0.0),
        "risk_model": "direct",
        "validation_residuals": np.full(100, -1.0),
    }
    rules = {"agreement_threshold": 0.80, "width_threshold_log10": 15.0, "source": "contradiction-test"}
    report = assess(low_thr_model, manoeuvre_id, rows, rules, seed=42, cost_ratio=1000.0)
    assert report["original_recommendation"] == "MANOEUVRE"
    assert report["cross_model_agreement"]["agrees"] is False
    assert report["cross_model_agreement"]["contradicts_upper_ci"] is True
    assert "MODEL_DISAGREEMENT" in report["data_quality_warnings"]
    assert report["review_flag"] is True
    assert report["stability_label"] != "FIRM"


class _ConstantReg:
    def __init__(self, value: float) -> None:
        self.value = float(value)

    def predict(self, frame: pd.DataFrame) -> np.ndarray:
        return np.full(len(frame), self.value, dtype=float)


def test_telemetry_quality_triggers_without_leakage() -> None:
    base = pd.DataFrame(
        [
            {"time_to_tca": 5.0, "risk": -8.0, "miss_distance": 500.0, "relative_speed": 10000.0, "max_risk_estimate": -7.2},
            {"time_to_tca": 4.0, "risk": -7.5, "miss_distance": 450.0, "relative_speed": 10000.0, "max_risk_estimate": -6.8},
            {"time_to_tca": 2.5, "risk": -6.5, "miss_distance": 400.0, "relative_speed": 10000.0, "max_risk_estimate": -5.2},
        ]
    )
    feats = extract_features(base, 48, DEFAULT_RISK_THRESHOLD)
    q_dil = assess_telemetry_quality(feats.values, review_flag=False)
    assert q_dil["status"] == "DILUTION_WATCH"
    assert q_dil["deferral_reason"] == "EVIDENCE_INSUFFICIENCY"

    q_both = assess_telemetry_quality(feats.values, review_flag=True)
    assert q_both["deferral_reason"] == "BOTH"

    sparse = base.iloc[:2].copy()
    feats_sp = extract_features(sparse, 48, DEFAULT_RISK_THRESHOLD)
    assert assess_telemetry_quality(feats_sp.values, review_flag=False)["status"] == "SPARSE_OD"

    cov_anom = base.copy()
    cov_anom["c_sigma_r"] = [500.0, 500.0, 1500.0]
    feats_cov = extract_features(cov_anom, 48, DEFAULT_RISK_THRESHOLD)
    assert assess_telemetry_quality(feats_cov.values, review_flag=False)["status"] == "SPARSE_OD"


def test_adversarial_post_48h_mutation_invariance_and_api_contracts(tmp_path: Path) -> None:
    if not MODEL.is_file():
        pytest.skip("Trained OrbitGuard model artifact is required")
    bundle = joblib.load(MODEL)
    eid, pre_df = next(
        (k, df) for k, df in bundle["catalog"].items() if len(df) >= 5
    )

    clean_obs = pre_df.reindex(columns=OBSERVATION_COLUMNS).replace([np.inf, -np.inf], np.nan)
    mutated_rows = pd.concat(
        [
            clean_obs,
            pd.DataFrame(
                [
                    {
                        "time_to_tca": 1.99,
                        "risk": -0.5,
                        "miss_distance": 1.0,
                        "relative_speed": 14000.0,
                        "max_risk_estimate": -0.1,
                        "c_sigma_r": 99999.0,
                    },
                    {
                        "time_to_tca": 0.25,
                        "risk": -0.1,
                        "miss_distance": 0.5,
                        "relative_speed": 14000.0,
                        "max_risk_estimate": -0.1,
                        "c_sigma_r": 99999.0,
                    },
                ]
            ),
        ],
        ignore_index=True,
    )

    # 1. Bitwise hash and feature invariance
    prov_clean = observation_provenance(clean_obs, 48)
    prov_mut = observation_provenance(mutated_rows, 48)
    assert prov_clean["eligible_observations_sha256"] == prov_mut["eligible_observations_sha256"]

    db_path = tmp_path / "phase1_verify.sqlite"
    with TestClient(create_app(MODEL, db_path)) as client:
        # 2. Health provenance
        h1 = client.get("/api/health")
        h2 = client.get("/health")
        assert h1.status_code == 200 and h2.status_code == 200
        hp = h1.json()
        assert hp["events_total"] == 13154
        assert hp["eligible_events_total"] == 8293
        assert hp["is_synthetic"] is False
        assert "ESA Kelvins" in hp["dataset_label"]

        # 3. Post-48h-only predict rejected with HTTP 422
        rej = client.post(
            "/api/predict",
            json={
                "event_id": "POST-ONLY-TEST",
                "observations": [{"time_to_tca": 1.5, "risk": -3.0, "miss_distance": 120.0}],
            },
        )
        assert rej.status_code == 422

        # 4. Predict bitwise invariance across clean vs post-48h mutated payload
        p_clean = client.post(
            "/api/predict",
            json={
                "event_id": eid,
                "observations": clean_obs.where(clean_obs.notna(), None).to_dict(orient="records"),
            },
        )
        p_mut = client.post(
            "/api/predict",
            json={
                "event_id": eid,
                "observations": mutated_rows.where(mutated_rows.notna(), None).to_dict(orient="records"),
            },
        )
        assert p_clean.status_code == 200 and p_mut.status_code == 200
        j1 = {k: v for k, v in p_clean.json().items() if k != "audit_id"}
        j2 = {k: v for k, v in p_mut.json().items() if k != "audit_id"}
        assert j1 == j2
        assert j1["telemetry_quality"]["status"] in ("ROBUST", "DILUTION_WATCH", "SPARSE_OD")
        assert j1["stability_label"] in ("FIRM", "BORDERLINE", "FRAGILE")
        assert j1["confidence_band"] in ("HIGH", "MEDIUM", "LOW")

        # 5. GET /api/evaluate persisted in SQLite evaluation_runs
        ev = client.get("/api/evaluate")
        assert ev.status_code == 200, ev.text
        ev_body = ev.json()
        assert ev_body["n_events_total"] == len(bundle["catalog"])
        assert ev_body["n_events_eligible"] == ev_body["n_events"] < ev_body["n_events_total"]
        assert set(ev_body["models"]) >= {"orbitguard_ai", "persistence_lrp", "logistic_regression", "random_forest"}
        assert ev_body["models"]["orbitguard_ai"]["mse_hr"] is not None
        assert ev_body["lomo_summary"]["available"] is True
        assert ev_body["stability_lab_audit"]["error_rate_flagged"] is not None
        assert len(ev_body["multi_tier_policies"]) == 5
        assert ev_body["analyst_workload"]["human_review_pct"] is not None
