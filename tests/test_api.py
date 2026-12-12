"""Integration tests for FastAPI backend contract, DB sync, Stability Lab, and T-48h enforcement."""

from __future__ import annotations

from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from backend.main import app, resolve_cors_origins
from backend.router import ServiceState
from ml.predict import ConjunctionPredictor, classify_risk_tier, decide_action
from ml.stability import evaluate_cached_stability


@pytest.fixture(scope="module", autouse=True)
def _isolate_module_database(tmp_path_factory: pytest.TempPathFactory) -> Iterator[Path]:
    """Guarantee tests/test_api.py never reads or mutates data/orbitguard.db."""
    db_file = tmp_path_factory.mktemp("api_db") / "test_api_orbitguard.db"
    mp = pytest.MonkeyPatch()
    mp.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    if hasattr(app.state, "service"):
        delattr(app.state, "service")
    try:
        yield db_file
    finally:
        if hasattr(app.state, "service"):
            delattr(app.state, "service")
        mp.undo()


@pytest.fixture(scope="module")
def api_client(_isolate_module_database: Path) -> Iterator[TestClient]:
    """Shared TestClient bound to the isolated temporary SQLite database."""
    with TestClient(app) as client:
        yield client


def test_health_events_and_detail_contract(api_client: TestClient) -> None:
    state: ServiceState = app.state.service
    assert "test_api_orbitguard.db" in str(state.engine.url)
    assert "orbitguard.db" != Path(str(state.engine.url)).name

    health_res = api_client.get("/api/health")
    assert health_res.status_code == 200
    health = health_res.json()
    assert health["status"] == "ok"
    assert health["model_loaded"] is True
    assert health["cutoff_hours"] == 48.0
    assert health["database_backend"] in {"sqlite", "postgresql"}
    assert health["is_synthetic"] is True
    assert "brier_score" in health["metrics"]
    assert "uncalibrated_brier_score" in health["metrics"]
    assert "expected_calibration_error" in health["metrics"]
    assert "baseline_recall" in health["metrics"]
    assert "stability_score" in health["metrics"]

    res_10 = api_client.get("/api/events?limit=5&cost_ratio=10")
    assert res_10.status_code == 200
    assert res_10.json()["decision_threshold"] == 0.0909

    res_100 = api_client.get("/api/events?limit=5&cost_ratio=100")
    assert res_100.status_code == 200
    assert res_100.json()["decision_threshold"] == 0.0099

    list_res = api_client.get("/api/events?limit=15&filter=all&cost_ratio=50")
    assert list_res.status_code == 200
    payload = list_res.json()
    assert len(payload["events"]) == 15
    assert payload["flagged_count"] > 0
    assert all(
        ev["stability_status"] in {"FIRM", "BORDERLINE", "FRAGILE"}
        for ev in payload["events"]
    )
    assert all(0 <= ev["stability_passed"] <= 5 for ev in payload["events"])
    assert payload["cutoff_days"] == 2.0
    assert payload["cost_ratio"] == 50.0
    assert payload["decision_threshold"] == 0.0196
    assert payload["pitch_demo_event_id"] is not None
    demos = payload["curated_demos"]
    assert demos["low_risk_event_id"] is not None
    assert demos["rising_risk_event_id"] is not None
    assert demos["fragile_event_id"] is not None

    flagged_res = api_client.get("/api/events?limit=20&filter=flagged&cost_ratio=50")
    assert flagged_res.status_code == 200
    flagged_payload = flagged_res.json()
    assert flagged_payload["total"] == payload["flagged_count"]
    assert all(
        ev["stability_status"] in {"FRAGILE", "BORDERLINE"}
        for ev in flagged_payload["events"]
    )

    first_event_id = payload["events"][0]["event_id"]
    detail_res = api_client.get(f"/api/events/{first_event_id}")
    assert detail_res.status_code == 200
    detail = detail_res.json()
    assert detail["summary"]["event_id"] == first_event_id
    assert len(detail["cdm_history"]) >= 1
    assert all(cdm["time_to_tca"] >= 2.0 for cdm in detail["cdm_history"])
    assert len(detail["risk_confidence_interval"]) == 2
    assert "persistence_decision" in detail["baseline_comparison"]
    assert detail["stability"]["status"] in {"FIRM", "BORDERLINE", "FRAGILE"}
    assert len(detail["stability"]["checks"]) == 5
    assert all("delta_probability" in c for c in detail["stability"]["checks"])
    assert len(detail["data_hash"]) == 64
    assert detail["model_version"]
    assert all("shap_value" in d and "narrative" in d for d in detail["key_drivers"])

    replay_res = api_client.get(f"/api/events/{demos['rising_risk_event_id']}/replay")
    assert replay_res.status_code == 200
    replay = replay_res.json()
    assert all(cdm["time_to_tca"] < 2.0 for cdm in replay["post_cutoff_cdms"])
    assert replay["tca_outcome_label"] in {"HIGH_RISK", "SAFE"}

    eval_res = api_client.get("/api/evaluation")
    assert eval_res.status_code == 200
    eval_data = eval_res.json()
    assert len(eval_data["models"]) == 5
    assert eval_data["bootstrap_resamples"] == 1000
    assert len(eval_data["tradeoff_curve"]) > 0
    emp = eval_data["empirical_stability"]
    assert emp["flagged_error_rate"] > emp["firm_error_rate"]

    audit_post = api_client.post(
        "/api/audit",
        json={
            "event_id": demos["rising_risk_event_id"],
            "action": "APPROVE",
            "cost_ratio": 50.0,
            "operator_note": "Approved during API verification",
        },
    )
    assert audit_post.status_code == 200
    audit_entry = audit_post.json()
    assert audit_entry["action"] == "APPROVE"
    assert len(audit_entry["data_hash"]) == 64

    audit_list = api_client.get("/api/audit?limit=10")
    assert audit_list.status_code == 200
    assert audit_list.json()["total"] >= 1


def test_predict_and_stability_endpoints_enforce_t48h_firewall(
    api_client: TestClient,
) -> None:
    base_cdms: list[dict[str, Any]] = [
        {
            "time_to_tca": 4.8,
            "risk": -7.8,
            "miss_distance": 380.0,
            "relative_speed": 11000.0,
        },
        {
            "time_to_tca": 2.2,
            "risk": -6.7,
            "miss_distance": 195.0,
            "relative_speed": 11005.0,
        },
    ]

    res_clean = api_client.post(
        "/api/predict",
        json={"event_id": "API-TEST-1", "cdms": base_cdms, "cost_ratio": 50.0},
    )
    assert res_clean.status_code == 200
    clean_data = res_clean.json()
    assert clean_data["cdm_count_used"] == 2
    assert clean_data["dropped_post_cutoff_rows"] == 0
    assert len(clean_data["risk_confidence_interval"]) == 2

    # Missing/null max_risk_estimate must match ml.features fallback identically
    raw_df = pd.DataFrame([{**row, "event_id": "API-TEST-1"} for row in base_cdms])
    ml_pred = ConjunctionPredictor.from_artifacts().predict_events(raw_df, cost_ratio=50.0)[0]
    assert clean_data["manoeuvre_probability"] == pytest.approx(
        ml_pred.manoeuvre_probability, rel=0.0, abs=1e-12
    )
    assert clean_data["predicted_final_log10_risk"] == ml_pred.predicted_final_log10_risk
    assert clean_data["decision"] == ml_pred.decision
    assert clean_data["risk_tier"] == ml_pred.risk_tier

    null_mre_cdms = [{**row, "max_risk_estimate": None} for row in base_cdms]
    res_null_mre = api_client.post(
        "/api/predict",
        json={"event_id": "API-TEST-1", "cdms": null_mre_cdms, "cost_ratio": 50.0},
    )
    assert res_null_mre.status_code == 200
    assert res_null_mre.json()["manoeuvre_probability"] == clean_data["manoeuvre_probability"]

    res_leaky = api_client.post(
        "/api/predict",
        json={
            "event_id": "API-TEST-1",
            "cost_ratio": 50.0,
            "cdms": [
                *base_cdms,
                {
                    "time_to_tca": 0.4,
                    "risk": -28.0,
                    "miss_distance": 12000.0,
                    "relative_speed": 11005.0,
                },
            ],
        },
    )
    assert res_leaky.status_code == 200
    leaky_data = res_leaky.json()
    assert leaky_data["cdm_count_used"] == 2
    assert leaky_data["dropped_post_cutoff_rows"] == 1
    assert leaky_data["manoeuvre_probability"] == clean_data["manoeuvre_probability"]
    assert leaky_data["predicted_final_log10_risk"] == clean_data["predicted_final_log10_risk"]

    stab_res = api_client.post(
        "/api/stability",
        json={"event_id": "API-TEST-1", "cdms": base_cdms, "cost_ratio": 50.0},
    )
    assert stab_res.status_code == 200
    stab_data = stab_res.json()
    assert stab_data["status"] in {"FIRM", "BORDERLINE", "FRAGILE"}
    assert len(stab_data["checks"]) == 5
    assert all("delta_probability" in c for c in stab_data["checks"])

    res_post_only = api_client.post(
        "/api/predict",
        json={
            "event_id": "API-TEST-LATE",
            "cdms": [
                {
                    "time_to_tca": 1.1,
                    "risk": -4.2,
                    "miss_distance": 90.0,
                    "relative_speed": 12500.0,
                }
            ],
        },
    )
    assert res_post_only.status_code == 422


def test_cost_ratio_decision_and_stability_parity(api_client: TestClient) -> None:
    state: ServiceState = app.state.service
    cost_ratios = (10, 20, 30, 50, 75, 100)
    borderline_ids = ("EVT-02217", "EVT-08517")

    for ratio in cost_ratios:
        expected_thr = state.predictor.resolve_threshold(cost_ratio=float(ratio))

        for eid in borderline_ids:
            q_res = api_client.get(f"/api/events?search={eid}&cost_ratio={ratio}")
            assert q_res.status_code == 200
            q_matches = [ev for ev in q_res.json()["events"] if ev["event_id"] == eid]
            assert len(q_matches) == 1
            q_ev = q_matches[0]

            d_res = api_client.get(f"/api/events/{eid}?cost_ratio={ratio}")
            assert d_res.status_code == 200
            detail = d_res.json()

            s_res = api_client.post(
                "/api/stability",
                json={"event_id": eid, "cost_ratio": float(ratio)},
            )
            assert s_res.status_code == 200
            stab = s_res.json()

            assert detail["decision_threshold"] == expected_thr
            assert q_res.json()["decision_threshold"] == expected_thr
            assert q_ev["manoeuvre_probability"] == detail["summary"]["manoeuvre_probability"]
            assert q_ev["decision"] == detail["summary"]["decision"]
            assert q_ev["stability_status"] == detail["stability"]["status"] == stab["status"]
            assert q_ev["stability_score"] == detail["stability"]["score"] == stab["score"]
            detail_passed = sum(1 for c in detail["stability"]["checks"] if not c["flipped"])
            assert q_ev["stability_passed"] == detail_passed

        # Verify full 12,868-event aggregate counts match ML + cached stability
        summary_res = api_client.get(f"/api/events?limit=1&cost_ratio={ratio}")
        assert summary_res.status_code == 200
        summary_payload = summary_res.json()

        expected_manoeuvre = sum(
            1
            for p in state.cached_predictions
            if decide_action(p.manoeuvre_probability, expected_thr) == "MANOEUVRE"
        )
        expected_flagged = sum(
            1
            for p in state.cached_predictions
            if evaluate_cached_stability(p, state.drop_cache, expected_thr)[0] != "FIRM"
        )
        assert summary_payload["total"] == len(state.cached_predictions)
        assert summary_payload["manoeuvre_count"] == expected_manoeuvre
        assert summary_payload["flagged_count"] == expected_flagged

        # Check the 2 events closest to this cost-ratio threshold across queue/detail/stability
        nearest = sorted(
            state.cached_predictions,
            key=lambda p: abs(p.manoeuvre_probability - expected_thr),
        )[:2]
        for base_pred in nearest:
            nq = api_client.get(f"/api/events?search={base_pred.event_id}&cost_ratio={ratio}")
            nd = api_client.get(f"/api/events/{base_pred.event_id}?cost_ratio={ratio}")
            ns = api_client.post(
                "/api/stability",
                json={"event_id": base_pred.event_id, "cost_ratio": float(ratio)},
            )
            assert nq.status_code == 200 and nd.status_code == 200 and ns.status_code == 200
            nq_item = next(
                ev for ev in nq.json()["events"] if ev["event_id"] == base_pred.event_id
            )
            exp_dec = decide_action(base_pred.manoeuvre_probability, expected_thr)
            exp_status, exp_score, exp_passed = evaluate_cached_stability(
                base_pred, state.drop_cache, expected_thr
            )
            assert nq_item["decision"] == nd.json()["summary"]["decision"] == exp_dec
            assert (
                nq_item["stability_status"]
                == nd.json()["stability"]["status"]
                == ns.json()["status"]
                == exp_status
            )
            assert (
                nq_item["stability_score"]
                == nd.json()["stability"]["score"]
                == ns.json()["score"]
                == exp_score
            )
            assert nq_item["stability_passed"] == exp_passed

    # Verify top-500 queue + flagged subset parity at default cost_ratio=50
    thr_50 = state.predictor.resolve_threshold(cost_ratio=50.0)
    by_id = {p.event_id: p for p in state.cached_predictions}
    for filter_mode in ("all", "flagged"):
        page_res = api_client.get(f"/api/events?limit=500&filter={filter_mode}&cost_ratio=50")
        assert page_res.status_code == 200
        for ev in page_res.json()["events"]:
            base_pred = by_id[ev["event_id"]]
            exp_dec = decide_action(base_pred.manoeuvre_probability, thr_50)
            exp_tier = classify_risk_tier(
                base_pred.manoeuvre_probability, base_pred.predicted_final_log10_risk, thr_50
            )
            exp_status, exp_score, exp_passed = evaluate_cached_stability(
                base_pred, state.drop_cache, thr_50
            )
            assert ev["decision"] == exp_dec
            assert ev["risk_tier"] == exp_tier
            assert ev["stability_status"] == exp_status
            assert ev["stability_score"] == exp_score
            assert ev["stability_passed"] == exp_passed

    # Exact unrounded threshold_override parity
    override_thr = 0.01957
    q_ov = api_client.get(f"/api/events?search=EVT-02217&threshold={override_thr}")
    d_ov = api_client.get(f"/api/events/EVT-02217?threshold={override_thr}")
    s_ov = api_client.post(
        "/api/stability",
        json={"event_id": "EVT-02217", "threshold_override": override_thr},
    )
    assert q_ov.status_code == 200 and d_ov.status_code == 200 and s_ov.status_code == 200
    assert q_ov.json()["decision_threshold"] == override_thr
    assert d_ov.json()["decision_threshold"] == override_thr
    q_item = next(ev for ev in q_ov.json()["events"] if ev["event_id"] == "EVT-02217")
    assert q_item["decision"] == d_ov.json()["summary"]["decision"]
    assert q_item["stability_status"] == d_ov.json()["stability"]["status"] == s_ov.json()["status"]


def test_route_aliases_and_cors_configuration(
    api_client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    eval_canonical = api_client.get("/api/evaluation")
    eval_alias = api_client.get("/api/evaluate")
    assert eval_canonical.status_code == 200
    assert eval_alias.status_code == 200
    assert eval_alias.json() == eval_canonical.json()

    list_payload = api_client.get("/api/events?limit=1").json()
    demo_id = list_payload["curated_demos"]["rising_risk_event_id"]

    replay_canonical = api_client.get(f"/api/events/{demo_id}/replay")
    replay_path_alias = api_client.get(f"/api/replay/{demo_id}")
    replay_query_alias = api_client.get(f"/api/replay?event_id={demo_id}")
    replay_default_alias = api_client.get("/api/replay")
    assert replay_canonical.status_code == 200
    assert replay_path_alias.status_code == 200
    assert replay_query_alias.status_code == 200
    assert replay_default_alias.status_code == 200
    assert replay_path_alias.json() == replay_canonical.json()
    assert replay_query_alias.json() == replay_canonical.json()
    assert replay_default_alias.json() == replay_canonical.json()

    decision_res = api_client.post(
        "/api/decision",
        json={
            "event_id": demo_id,
            "action": "OVERRIDE",
            "cost_ratio": 50.0,
            "operator_note": "Decision alias verification",
        },
    )
    assert decision_res.status_code == 200
    decision_entry = decision_res.json()
    assert decision_entry["action"] == "OVERRIDE"
    assert len(decision_entry["data_hash"]) == 64

    audit_ids = {entry["id"] for entry in api_client.get("/api/audit?limit=20").json()["entries"]}
    assert decision_entry["id"] in audit_ids

    monkeypatch.delenv("CORS_ORIGINS", raising=False)
    defaults = resolve_cors_origins()
    assert "http://localhost:5173" in defaults
    assert "http://127.0.0.1:4173" in defaults

    monkeypatch.setenv("CORS_ORIGINS", "https://ops.example.com, http://127.0.0.1:4173")
    merged = resolve_cors_origins()
    assert "http://127.0.0.1:4173" in merged
    assert "https://ops.example.com" in merged
    assert len(merged) == len(set(merged))
