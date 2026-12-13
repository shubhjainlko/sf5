"""HTTP and real-artifact acceptance tests."""

from itertools import combinations
from pathlib import Path
import json
import sqlite3

from fastapi.testclient import TestClient
import joblib
import numpy as np
import pandas as pd
import pytest

from app.main import create_app
from ml.data import load_training
from ml.features import OBSERVATION_COLUMNS
from ml.inference import predict

ROOT = Path(__file__).resolve().parents[1]
MODEL = ROOT / "registry" / "models" / "orbitguard.joblib"
DATA = ROOT / "data" / "raw" / "train_data.zip"


@pytest.fixture(scope="module")
def authentic_bundle():
    if not MODEL.is_file():
        pytest.skip("Run offline ESA training to exercise the trained-artifact acceptance tests")
    return joblib.load(MODEL)


@pytest.mark.parametrize("host", ["localhost", "127.0.0.1"])
@pytest.mark.parametrize("port", [5173, 5174])
def test_local_console_preflight_and_degraded_health(tmp_path, host, port):
    with TestClient(create_app(model_path=tmp_path / "missing.joblib", database=tmp_path / "audit.sqlite")) as client:
        origin = f"http://{host}:{port}"
        preflight = client.options("/api/v1/forecast/csv", headers={
            "Origin": origin, "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        })
        assert preflight.status_code == 200
        assert preflight.headers["Access-Control-Allow-Origin"] == origin
        health = client.get("/health", headers={"Origin": origin})
        assert health.json() == {"status": "degraded", "model_status": "unavailable",
                                 "available_horizons": [], "audit_status": "ready",
                                 "leadtime_available": False, "selective_operating_point_available": False}
        assert health.headers["Access-Control-Allow-Origin"] == origin


def test_unavailable_and_request_validation(tmp_path):
    with TestClient(create_app(tmp_path / "missing.joblib", tmp_path / "audit.sqlite")) as client:
        assert client.get("/health").json()["model_status"] == "unavailable"
        assert client.get("/api/v1/models").json() == {"status": "unavailable", "items": []}
        assert client.get("/api/v1/dashboard").json()["status"] == "unavailable"
        absent = client.get("/api/v1/events")
        assert absent.status_code == 503
        assert absent.json()["error"]["code"] == "MODEL_UNAVAILABLE"
        bad = client.post("/api/v1/predict", json={"event_id": "bad id", "horizon_hours": 24})
        assert bad.status_code == 422
        assert bad.json()["error"]["code"] == "INVALID_REQUEST"
        assert client.get("/docs").status_code == 200
        assert "/api/v1/events/{event_id}/outcome" in client.get("/openapi.json").json()["paths"]


def test_esa_ingestion_and_manifest(authentic_bundle):
    if not DATA.is_file():
        pytest.skip("Official ESA training archive is unavailable")
    raw = load_training(DATA)
    assert raw.shape == (162634, 103)
    assert raw.event_id.nunique() == 13154
    payload = json.loads((ROOT / "registry" / "metrics" / "split_manifest.json").read_text(encoding="utf-8"))
    partitions = payload["partitions"]
    assert payload["chronological"] is False
    assert all(not set(a).intersection(b) for a, b in combinations(partitions.values(), 2))
    assert set(authentic_bundle["catalog"]) == set(map(str, partitions["test"]))
    assert all(rows.time_to_tca.min() >= 2 for rows in authentic_bundle["catalog"].values())


def test_real_firewall_predictions_and_post_cutoff_perturbations(authentic_bundle):
    if not DATA.is_file():
        pytest.skip("Official ESA training archive is unavailable")
    raw = load_training(DATA)
    models = authentic_bundle["models"]
    for horizon, model in models.items():
        cutoff = horizon / 24
        test_ids = set(map(int, authentic_bundle["catalog"]))
        groups = raw.loc[raw.event_id.isin(test_ids)].groupby("event_id").time_to_tca.agg(["min", "max"])
        event_id = groups.index[(groups["min"] < cutoff) & (groups["max"] >= cutoff)][0]
        full = raw.loc[raw.event_id.eq(event_id)].reindex(columns=OBSERVATION_COLUMNS)
        eligible = full.loc[full.time_to_tca.ge(cutoff)]
        changed = full.copy()
        changed.loc[changed.time_to_tca.lt(cutoff), ["risk", "miss_distance", "c_sigma_r"]] = [-2., 1e11, 1e11]
        late = full.loc[full.time_to_tca.lt(cutoff)].assign(risk=-1., miss_distance=-99.)
        added = pd.concat([full, late], ignore_index=True)
        expected, expected_features = predict(model, str(event_id), full)
        for candidate in (eligible, changed, added):
            result, features = predict(model, str(event_id), candidate)
            assert result == expected
            pd.testing.assert_series_equal(pd.Series(features.values), pd.Series(expected_features.values))


def test_real_frontend_workflow_and_sqlite_audit(authentic_bundle, tmp_path):
    database = tmp_path / "audit.sqlite"
    with TestClient(create_app(MODEL, database)) as client:
        assert client.get("/health").json()["model_status"] == "ready"
        listing = client.get("/api/v1/events?limit=2").json()
        assert listing["total"] == len(authentic_bundle["catalog"])
        event = listing["items"][0]["event_id"]
        base = f"/api/v1/events/{event}"
        assert client.get(f"/api/v1/events?q={event}&limit=1").json()["items"]
        assert client.get("/api/v1/events?limit=0").status_code == 422
        assert client.get("/api/v1/events?risk=elevated&limit=1").json()["items"][0]["latest_risk_elevated"]
        assert client.get("/api/v1/events?limit=1&horizon_hours=24").status_code == 422
        assert client.get("/api/v1/events/does-not-exist").status_code == 404
        response = client.get(base + "/replay")
        assert response.status_code == 200, response.text
        replay = response.json()
        prediction = replay["prediction"]
        assert "final_risk_log10" not in replay and "final_risk_log10" not in prediction
        assert replay["baseline_final_risk_log10"] == prediction["latest_observed_risk_log10"]
        assert min(row["time_to_tca_hours"] for row in replay["history"]["items"]) >= 48
        assert prediction["explanation"]["main_contributing_factors"]
        assert client.get(base + "/explanation").json() == prediction["explanation"]
        assert client.get(base + "/history").json() == replay["history"]
        revealed = client.get(replay["outcome_url"]).json()
        assert revealed["final_risk_log10"] == authentic_bundle["outcomes"][event]["final_risk_log10"]
        submitted = client.post("/api/v1/predict", json={"event_id": event}).json()
        assert prediction["predicted_final_risk_log10"] == submitted["predicted_final_risk_log10"]
        assert prediction["recommendation"] in {"MANOEUVRE", "NO_MANOEUVRE"}
        assert 0 <= prediction["recommendation_confidence"] <= 1
        assert prediction["prediction_interval"]["lower_log10"] <= prediction["predicted_final_risk_log10"]
        assert client.get(base + "/forecast").json()["forecasts"]
        for path in ("dashboard", "models", "metrics", "data-quality", "reliability"):
            assert client.get(f"/api/v1/{path}").status_code == 200
        reliability = client.get("/api/v1/reliability").json()["horizons"]
        for horizon in reliability.values():
            for name, warning in (("critical_features_missing", "MISSING_CRITICAL_FEATURES"),
                                  ("single_message", "SPARSE_HISTORY"), ("stale_history", "STALE_RISK")):
                degraded = horizon["scenarios"][name]["degraded"]
                if degraded["events"]:
                    assert degraded["warning_counts"][warning] == degraded["events"]
                    assert degraded["human_review_events"] == degraded["events"]
        metrics_snapshot = client.get("/api/v1/metrics").json()
        tuning = client.post("/api/v1/decision/simulate", json={"miss_cost": 30, "thresholds": [.04, .09]})
        assert tuning.status_code == 200, tuning.text
        result = tuning.json()
        assert result["partition"] == "validation"
        for point in result["points"]:
            assert point["relative_cost"] == 30 * point["false_negatives"] + point["false_positives"]
        assert client.get("/api/v1/metrics").json() == metrics_snapshot
        cors = client.options("/api/v1/predict", headers={"Origin": "http://localhost:5173",
                              "Access-Control-Request-Method": "POST"})
        assert cors.headers["access-control-allow-origin"] == "http://localhost:5173"
        with sqlite3.connect(database) as connection:
            row = connection.execute("SELECT recommendation, cutoff_hours FROM decision_audit WHERE id = ?",
                                     (prediction["audit_id"],)).fetchone()
        assert row == (prediction["recommendation"], 48)


def test_input_submission_uses_same_48h_firewall(authentic_bundle, tmp_path):
    event_id, rows = next(iter(authentic_bundle["catalog"].items()))
    raw = rows.replace([np.inf, -np.inf], np.nan).to_json(orient="records")
    payload = {"event_id": event_id, "observations": json.loads(raw), "include_explanation": True}
    with TestClient(create_app(MODEL, tmp_path / "audit.sqlite")) as client:
        earlier = client.post("/api/v1/predict", json=payload)
        payload["observations"].append({"time_to_tca": 1.9999, "risk": -1.1, "miss_distance": 15.})
        contaminated = client.post("/api/v1/predict", json=payload)
        assert earlier.status_code == contaminated.status_code == 200
        assert {k: v for k, v in earlier.json().items() if k != "audit_id"} == {
            k: v for k, v in contaminated.json().items() if k != "audit_id"}
