from pathlib import Path
import sqlite3

from fastapi.testclient import TestClient
import joblib
import pandas as pd
import pytest

from app.main import create_app
from ml.inference import predict
from ml.stability import assess, review_reasons, scenario_features, stability_score

ROOT = Path(__file__).resolve().parents[1]
ARTIFACT = ROOT / "artifacts" / "models" / "orbitguard.joblib"
RULES = {"agreement_threshold": .8, "width_threshold_log10": 4., "source": "test fixture"}


@pytest.fixture(scope="module")
def bundle():
    if not ARTIFACT.is_file():
        pytest.skip("The Phase 1 model bundle is required")
    return joblib.load(ARTIFACT)


@pytest.mark.parametrize("horizon", [48, 72, 96, 120])
def test_scenarios_use_cutoff_and_seed(bundle, horizon):
    model = bundle["models"][horizon]
    cutoff = horizon / 24
    event, history = next((event, frame) for event, frame in bundle["catalog"].items()
                          if (frame.time_to_tca >= cutoff).sum() >= 5)
    clean = history.loc[history.time_to_tca >= cutoff]
    after_cutoff = clean.iloc[[0]].assign(time_to_tca=cutoff - 1e-6, risk=-.001, miss_distance=1e8)
    poisoned = pd.concat([clean, after_cutoff], ignore_index=True)
    modified = poisoned.copy()
    modified.loc[modified.time_to_tca < cutoff, ["risk", "miss_distance", "c_sigma_r"]] = [-30, 1, 1e7]
    original = assess(model, event, clean, RULES, seed=33)
    assert original == assess(model, event, poisoned, RULES, seed=33)
    assert original == assess(model, event, modified, RULES, seed=33)
    noise = "synthetic_risk_perturbation"
    jitter = next(item for item in original["observation_scenarios"] if item["scenario_name"] == noise)
    assert jitter["status"] == "valid"
    perturbations = [dict((case.name, case) for case in scenario_features(clean, horizon, -6., seed)[1])
                     for seed in (33, 34)]
    assert perturbations[0][noise].features["risk_latest"] != perturbations[1][noise].features["risk_latest"]
    valid = [item for item in original["observation_scenarios"] if item["status"] == "valid"]
    assert original["valid_scenarios"] == len(valid)
    assert original["agreeing_scenarios"] == sum(not item["decision_flip"] for item in valid)
    for option in original["cost_policy_scenarios"]:
        assert option["probability_change"] == 0.
        assert option["scenario_dangerous_event_probability"] == original["original_dangerous_event_probability"]


def test_score_and_review_threshold_boundary():
    assert stability_score(True, [True, False, True, False]) == .5
    assert stability_score(True, [True, True]) is None
    assert review_reasons(.8, [], 4., RULES) == []
    assert review_reasons(.79, ["STALE_RISK"], 4.1, RULES) == [
        "DECISION_UNSTABLE", "STABILITY_LOW_DATA_QUALITY", "STABILITY_EXCESSIVE_UNCERTAINTY"]
    assert review_reasons(None, [], 1., RULES) == ["STABILITY_INSUFFICIENT_SCENARIOS"]


def test_sparse_history_and_cost_thresholds(bundle):
    rows = pd.DataFrame([{"time_to_tca": 2., "risk": -5.9}])
    report = assess(bundle["models"][48], "edge", rows, RULES, ratios=(1., 100., 20.))
    statuses = {item["scenario_name"]: item["status"] for item in report["observation_scenarios"]}
    assert statuses["latest_cdm_removed"] == "insufficient_history"
    assert statuses["stale_history"] == "insufficient_history"
    assert statuses["noncritical_features_missing"] == "unchanged"
    assert report["observation_stability"] is None
    assert report["human_review_required"] is True
    points = report["cost_policy_scenarios"]
    assert points[0]["decision_threshold"] >= points[1]["decision_threshold"]
    assert points[2]["decision_flip"] is False


def test_api_summary_and_operator_adjudication_persist(bundle, tmp_path):
    event = next(iter(bundle["catalog"]))
    prefix = f"/api/v1/events/{event}"
    path = tmp_path / "audit.sqlite"
    with TestClient(create_app(ARTIFACT, path, tmp_path / "missing.json")) as client:
        old = client.get(prefix).raise_for_status().json()
        legacy, _ = predict(bundle["models"][48], event, bundle["catalog"][event])
        for key, value in legacy.items():
            if key not in ("explanation", "data_quality_warnings", "human_review_required"):
                assert old[key] == value
        assert old["stability"]["valid_scenarios"] >= 0
        assert old["advisory"] and "recommendation_confidence" in old and "explanation" in old
        report = client.get(prefix + "/stability").raise_for_status().json()
        assert report["observation_stability"] == old["stability"]["observation_stability"]
        assert report["original_recommendation"] == old["recommendation"]
        assert client.get("/api/v1/stability/metrics").status_code == 503
        custom = client.post("/api/v1/stability/simulate", json={
            "event_id": event, "seed": 7, "cost_ratios": [],
            "observations": [{"time_to_tca": 2, "risk": -6}, {"time_to_tca": 1, "risk": -1}]}).raise_for_status().json()
        assert custom["observation_stability"] is None and custom["cost_policy_scenarios"] == []
        assert client.post("/api/v1/stability/simulate", json={
            "event_id": event, "observations": [{"time_to_tca": 1, "risk": -1}]}).status_code == 422
        assert client.post("/api/v1/stability/simulate", json={"event_id": event, "seed": -2}).status_code == 422

        operation = f"/api/v1/decisions/{old['audit_id']}/operator"
        assert client.get(operation).status_code == 404
        alternate = "MANOEUVRE" if old["recommendation"] == "NO_MANOEUVRE" else "NO_MANOEUVRE"
        assert client.post(operation, json={"action": "override", "decision": alternate}).status_code == 422
        assert client.post(operation, json={"action": "approve", "decision": alternate}).status_code == 422
        assert client.post(operation, json={"action": "override", "decision": old["recommendation"],
                                           "reason": "Same action"}).status_code == 422
        override = {"action": "override", "decision": alternate, "reason": "Simulated analyst review"}
        record = client.post(operation, json=override).raise_for_status().json()
        assert client.post(operation, json=override).raise_for_status().json() == record
        assert client.post(operation, json={"action": "approve"}).status_code == 409
        assert record["stability"] == old["stability"] and record["advisory"]
        assert record["decision_threshold"] == old["decision_threshold"]
        approval = client.get(prefix).raise_for_status().json()
        approved = client.post(f"/api/v1/decisions/{approval['audit_id']}/operator",
                               json={"action": "approve"}).raise_for_status().json()
        assert approved["operator_decision"] == approved["original_recommendation"]
    with TestClient(create_app(ARTIFACT, path)) as restarted:
        assert restarted.get(operation).raise_for_status().json() == record
    with sqlite3.connect(path) as database:
        assert database.execute("SELECT count(*) FROM operator_decisions").fetchone() == (2,)
        original_row = database.execute("SELECT recommendation FROM decision_audit WHERE id = ?",
                                        (old["audit_id"],)).fetchone()
        assert original_row == (old["recommendation"],)


def test_published_stability_metrics_match_frozen_catalog(bundle, tmp_path):
    metrics = ROOT / "artifacts" / "metrics" / "stability_phase2.json"
    if not metrics.is_file():
        pytest.skip("Complete the Phase 2 Stability Lab replay first")
    with TestClient(create_app(ARTIFACT, tmp_path / "audit.sqlite", metrics)) as client:
        result = client.get("/api/v1/stability/metrics").raise_for_status().json()
        assert set(result["frozen_v1_replay"]) == {"48", "72", "96", "120"}
        for horizon, replay in result["frozen_v1_replay"].items():
            groups = replay["groups"]
            assert groups["flagged"]["events"] + groups["unflagged"]["events"] == replay["events"]
            assert replay["review_workload"] == groups["flagged"]["events"] / replay["events"]
            v1 = bundle["metrics"]["horizons"][horizon]["classifier"]
            for metric in ("false_negatives", "false_positives"):
                assert groups["flagged"][metric] + groups["unflagged"][metric] == v1[metric]
