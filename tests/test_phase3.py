"""CSV, provenance, review and assessment acceptance tests."""

import csv
from hashlib import sha256
from io import StringIO
from pathlib import Path
import sqlite3

from fastapi.testclient import TestClient
import pandas as pd
import pytest

from app.audit import DecisionAudit
from app.main import create_app
from app.provenance import observation_provenance

ROOT = Path(__file__).resolve().parents[1]
MODEL = ROOT / "registry" / "models" / "orbitguard.joblib"
FIXTURE = ROOT / "docs" / "example_cdm_fixture.csv"
BASE = "/api/v1"
CSV_HEADERS = {"Content-Type": "text/csv"}
HORIZONS = [48, 72, 96, 120]


@pytest.fixture(scope="module")
def client(tmp_path_factory):
    if not MODEL.is_file():
        pytest.skip("The frozen four-horizon serving artifact is required")
    db = tmp_path_factory.mktemp("phase3") / "audit.sqlite"
    app = create_app(MODEL, db)
    with TestClient(app) as http:
        assert http.get("/health").json()["available_horizons"] == HORIZONS
        yield http


def csv_request(client, path, data):
    return client.post(BASE + path, content=data, headers=CSV_HEADERS)


def test_csv_preview_schema_and_row_diagnostics(tmp_path):
    with TestClient(create_app(tmp_path / "missing.joblib", tmp_path / "audit.sqlite")) as http:
        valid = ("event_id,time_to_tca,risk,miss_distance\n"
                 "a,4,-8,100\na,4,-8,100\na,4,-7,\na,2,-6,95\nb,2,,\n")
        preview = csv_request(http, "/ingest/preview", valid).raise_for_status().json()
        assert preview["valid"] and preview["total_rows"] == 5
        assert preview["raw_file_sha256"] == sha256(valid.encode()).hexdigest()
        assert "relative_speed" in preview["missing_optional_columns"]
        first, second = preview["events"]
        assert first["event_id"] == "a" and first["exact_duplicate_rows"] == 1
        assert first["additional_rows_at_tied_times"] == first["missing_values"]["miss_distance"] == 1
        assert [h["eligible_cdm_count"] for h in first["horizons"]] == [3, 2, 2, 0]
        assert second["horizons"][0]["status"] == "insufficient_history"
        assert second["horizons"][0]["eligible_cdm_count"] == 1

        invalid = ("event_id,time_to_tca,risk\n,2,-8\na,no,-7\na,2,inf\na,2,1\na,2,-7,extra\na,2,-7\n")
        result = csv_request(http, "/ingest/preview", invalid).raise_for_status().json()
        assert result["valid"] is False and result["invalid_rows"] == 5 and result["total_rows"] == 6
        assert [(item["row"], item["field"]) for item in result["row_errors"]] == [
            (2, "event_id"), (3, "time_to_tca"), (4, "risk"), (5, "risk"), (6, None)]
        rejected = csv_request(http, "/forecast/csv?event_id=a", invalid)
        assert rejected.status_code == 422 and rejected.json()["error"]["fields"][0]["location"] == ["row", 2, "event_id"]
        for malformed in (b"\xff", b"event_id,time_to_tca,risk\na,2,\"unterminated", "event_id,time_to_tca\na,2\n",
                          "event_id,time_to_tca,risk,risk\na,2,-9,-8\n", "event_id,time_to_tca,risk,final_risk\na,2,-9,-8\n"):
            response = csv_request(http, "/ingest/preview", malformed)
            assert response.status_code == 422 and response.json()["error"]["code"] == "INVALID_CSV"
        assert http.post(BASE + "/ingest/preview", json={}).status_code == 415
        assert http.post(BASE + "/forecast", json={"event_id": "a", "observations": [
            {"time_to_tca": 2, "risk": -6}]}).json()["error"]["code"] == "MODEL_UNAVAILABLE"


def test_byte_and_row_limits_apply_before_scoring(tmp_path, monkeypatch):
    monkeypatch.setenv("ORBITGUARD_CSV_MAX_BYTES", "80")
    monkeypatch.setenv("ORBITGUARD_CSV_MAX_ROWS", "2")
    monkeypatch.setenv("ORBITGUARD_JSON_MAX_BYTES", "64")
    with TestClient(create_app(tmp_path / "missing.joblib", tmp_path / "audit.sqlite")) as http:
        chunks = iter([b"a" * 40, b"b" * 40, b"c"])
        too_big = csv_request(http, "/ingest/preview", chunks)
        assert too_big.status_code == 413 and too_big.json()["error"]["code"] == "CSV_LIMIT_EXCEEDED"
        rows = b"event_id,time_to_tca,risk\na,2,-7\na,2,-7\na,2,-7\n"
        assert csv_request(http, "/ingest/preview", rows).status_code == 413
        assert csv_request(http, "/forecast/csv?event_id=a", rows).status_code == 413
        response = http.post(BASE + "/predict", content=b" " * 65, headers={"Origin": "http://localhost:5173"})
        assert response.status_code == 413 and response.json()["error"]["code"] == "REQUEST_TOO_LARGE"
        assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_eligible_digest_dedup_order_ties_and_numeric_representation():
    rows = pd.DataFrame({"time_to_tca": [3, 2, 2], "risk": [-8, -7, -6], "miss_distance": [-0., None, None]})
    variant = pd.concat([rows.iloc[[1, 0, 2]], rows.iloc[[1]],
                         pd.DataFrame({"time_to_tca": [1.9], "risk": [-1.]})], ignore_index=True)
    variant.loc[1, "miss_distance"] = 0
    first = observation_provenance(rows, 48)
    assert first == observation_provenance(variant, 48)
    assert first != observation_provenance(rows.iloc[[0, 2, 1]], 48)
    assert observation_provenance(rows, 72) != first
    assert len(first["eligible_observations_sha256"]) == 64


def test_forecast_csv_all_horizons_cutoffs_and_input_traceability(client):
    raw = FIXTURE.read_text(encoding="utf-8")
    event = "test-fixture-alpha"
    path = "/forecast/csv?event_id=" + event
    base, changed, removed = [csv_request(client, path, data).raise_for_status().json()["forecasts"]
                              for data in (raw, raw.replace("1.75,-4", "1.75,-1") + f"{event},1.5,-2,40,12800,33,16\n",
                                           "\n".join(line for line in raw.splitlines() if ",1.75," not in line))]
    assert [entry["horizon_hours"] for entry in base] == HORIZONS
    assert [entry["eligible_cdm_count"] for entry in base] == [5, 4, 3, 2]
    assert [entry["persistence_final_risk_log10"] for entry in base] == [-6.5, -7, -9, -10]
    observations = [{key: val for key, val in row.items() if key != "event_id"}
                    for row in csv.DictReader(StringIO(raw)) if row["event_id"] == event]
    from_json = client.post(BASE + "/forecast", json={"event_id": event, "observations": observations}
                            ).raise_for_status().json()["forecasts"]
    history = client.get(BASE + "/audit", params={"event_id": event, "limit": 30}).raise_for_status().json()["items"]
    by_id = {row["audit_id"]: row for row in history}
    for predictions in zip(base, changed, removed, from_json):
        assert all(entry["status"] == "ready" for entry in predictions)
        payloads = [entry["prediction"] for entry in predictions]
        assert all({k: v for k, v in item.items() if k != "audit_id"} ==
                   {k: v for k, v in payloads[0].items() if k != "audit_id"} for item in payloads)
        audited = [by_id[item["audit_id"]] for item in payloads]
        assert {item["horizon_hours"] for item in audited} == {predictions[0]["horizon_hours"]}
        provenance = [item["provenance"] for item in audited]
        assert len({item["eligible_observations_sha256"] for item in provenance}) == 1
        assert len({item["raw_file_sha256"] for item in provenance}) == 4
        assert provenance[0]["raw_file_sha256"] == sha256(raw.encode()).hexdigest()
        assert audited[0]["source"] == "uploaded_csv" and audited[-1]["source"] == "submitted_cdms"
        assert provenance[-1]["raw_file_sha256"] is None
        assert all("final_risk_log10" not in item and "outcome" not in item for item in payloads)
    assert csv_request(client, "/forecast/csv?event_id=absent", raw).status_code == 404


def test_forecast_insufficient_and_missing_horizons(client, monkeypatch):
    for event, rows, count in (("late-only", [{"time_to_tca": 1.999, "risk": -8}], 0),
                               ("null-risk", [{"time_to_tca": 5, "risk": None}], 1)):
        request = {"event_id": event, "observations": rows}
        reply = client.post(BASE + "/predict", json=request)
        assert reply.status_code == 422 and reply.json()["error"]["code"] == "INSUFFICIENT_HISTORY"
        items = client.post(BASE + "/forecast", json=request).raise_for_status().json()["forecasts"]
        assert [(row["status"], row["eligible_cdm_count"], row["prediction"]) for row in items] == [
            ("insufficient_history", count, None)] * 4
        assert client.get(BASE + "/audit", params={"event_id": event}).json()["total"] == 0

    models = client.app.state.orbitguard.bundle["models"]
    monkeypatch.delitem(models, 120)
    result = client.post(BASE + "/forecast", json={"event_id": "mixed-horizons", "observations": [
        {"time_to_tca": 5, "risk": None}, {"time_to_tca": 2, "risk": -6}]}).raise_for_status().json()
    assert [item["status"] for item in result["forecasts"]] == [
        "ready", "insufficient_history", "insufficient_history", "model_unavailable"]
    assert [item["eligible_cdm_count"] for item in result["forecasts"]] == [2, 1, 1, 1]


def test_review_separation_from_legacy_signals(client):
    payload = {"event_id": "11953", "include_explanation": False}
    legacy = client.post(BASE + "/predict", json=payload).raise_for_status().json()
    sparse = client.post(BASE + "/predict", json={"event_id": "review-sparse", "include_explanation": False,
        "observations": [{"time_to_tca": 2, "risk": -8}]}).raise_for_status().json()
    for item in (legacy, sparse):
        review = item["review"]
        assert item["advisory"] and item["human_review_required"] and review["mandatory_human_approval"]
        assert review["priority_review"] == review["stability_lab_review_required"] == item["stability"]["human_review_required"]
        assert not set(review["data_quality_warnings"]).intersection({"WIDE_PREDICTION_INTERVAL", "INTERVAL_CROSSES_RISK_THRESHOLD"})
        assert review["observation_stability"] == item["stability"]["observation_stability"]
        assert review["recommendation"] == item["recommendation"]
        assert review["dangerous_event_probability"] == item["dangerous_event_probability"]
        assert review["recommendation_confidence"] == item["recommendation_confidence"]
    assert legacy["review"]["uncertainty_warning"]
    assert set(legacy["review"]["uncertainty_warning_codes"]).intersection({"WIDE_PREDICTION_INTERVAL", "INTERVAL_CROSSES_RISK_THRESHOLD"})
    assert sparse["review"]["priority_review"] and "SPARSE_HISTORY" in sparse["review"]["data_quality_warnings"]
    assert "STABILITY_INSUFFICIENT_SCENARIOS" in sparse["review"]["reasons"]
    assert legacy["review"]["observation_stability"] == 1.0
    assert not legacy["review"]["priority_review"]


def test_audit_history_assessment_and_explicit_reveal(client):
    event = next(iter(client.app.state.orbitguard.bundle["catalog"]))
    path = f"{BASE}/events/{event}"
    before_page = client.get(BASE + "/audit", params={"event_id": event}).json()
    replay = client.get(path + "/replay").raise_for_status().json()
    served = replay["prediction"]
    assert "final_risk_log10" not in replay and "final_risk_log10" not in served
    audit_id = served["audit_id"]
    assert client.get(BASE + "/audit", params={"event_id": event, "limit": 1}).json()["total"] == before_page["total"] + 1
    decision = f"{BASE}/decisions/{audit_id}"
    action = {"action": "override", "decision": "NO_MANOEUVRE" if served["recommendation"] == "MANOEUVRE" else "MANOEUVRE",
              "reason": "<review-note> Confirm & compare"}
    assert client.post(decision + "/operator", json=action).status_code == 200
    assert client.post(decision + "/operator", json={"action": "approve"}).status_code == 409
    latest = client.get(BASE + "/audit", params={"event_id": event, "limit": 1}).json()["items"][0]
    assert latest["audit_id"] == audit_id and latest["predicted_at_utc"]
    assert latest["model_recommendation"] == served["recommendation"]
    assert latest["override_reason"] == action["reason"] and latest["selected_action"] == action["decision"]
    earlier = client.get(BASE + "/audit", params={"event_id": event, "limit": 1, "offset": 1}).json()["items"]
    assert earlier == before_page["items"][:1]
    assert client.get(BASE + "/audit?limit=0").status_code == 422

    report_path = decision + "/assessment"
    report = client.get(report_path).raise_for_status()
    assert report.headers["content-disposition"] == f'attachment; filename="orbitguard-assessment-{audit_id}.html"'
    assert "Team Neural Knights" in report.text and "@media print" in report.text
    assert "&lt;review-note&gt; Confirm &amp; compare" in report.text and "<review-note>" not in report.text
    assert latest["provenance"]["eligible_observations_sha256"] in report.text
    assert "Revealed historical outcome" not in report.text
    assert client.get(report_path, params={"include_outcome": True}).status_code == 409
    assert client.get(replay["outcome_url"]).status_code == 200
    assert client.get(report_path, params={"include_outcome": True}).status_code == 409
    other = next(key for key in client.app.state.orbitguard.bundle["catalog"] if key != event)
    assert client.get(f"{BASE}/events/{other}/outcome", params={"audit_id": audit_id}).status_code == 404
    outcome = client.get(replay["outcome_url"], params={"audit_id": audit_id}).raise_for_status().json()
    assert outcome["target"] == "final_recorded_cdm_risk"
    assert "Revealed historical outcome" in client.get(report_path, params={"include_outcome": True}).text
    assert "Revealed historical outcome" not in client.get(report_path).text
    assert client.get(BASE + "/decisions/999999999/assessment").status_code == 404
    custom = client.post(BASE + "/predict", json={"event_id": event, "include_explanation": False,
        "observations": [{"time_to_tca": 2, "risk": -8}]}).raise_for_status().json()
    assert client.get(replay["outcome_url"], params={"audit_id": custom["audit_id"]}).status_code == 404
    assert client.get(f"{BASE}/decisions/{custom['audit_id']}/assessment?include_outcome=true").status_code == 409


def test_existing_sqlite_records_survive_additive_schema(client, tmp_path):
    event_id = next(iter(client.app.state.orbitguard.bundle["catalog"]))
    prediction = client.get(f"{BASE}/events/{event_id}?include_explanation=false").raise_for_status().json()
    database = tmp_path / "prior.sqlite"
    original = DecisionAudit(database)
    old_id = original.record(prediction, "held_out_replay")
    expected = original.adjudicate(old_id, "approve", None, None)
    with sqlite3.connect(database) as connection:
        connection.execute("DROP TABLE prediction_details")
        connection.execute("DROP TABLE assessment_reveals")
    upgraded = DecisionAudit(database)
    assert upgraded.operator_record(old_id) == expected
    legacy = upgraded.history(event_id, 0, 10)["items"][0]
    assert legacy["provenance"] is None and legacy["model_recommendation"] == prediction["recommendation"]
    assert upgraded.assessment(old_id).get("prediction_interval") is None


def test_structured_unexpected_error_and_audit_storage_failure(client, monkeypatch):
    backend = client.app.state.orbitguard
    request = {"event_id": "failed-storage", "observations": [{"time_to_tca": 5, "risk": -8}]}
    record = backend.audit._record

    def unavailable(connection, prediction, source, provenance):
        if prediction["horizon_hours"] == 72:
            raise sqlite3.OperationalError("private diagnostic")
        return record(connection, prediction, source, provenance)

    with monkeypatch.context() as patch:
        patch.setattr(backend.audit, "_record", unavailable)
        response = client.post(BASE + "/forecast", json=request)
        assert response.status_code == 503 and response.json()["error"]["code"] == "AUDIT_UNAVAILABLE"
        assert "private diagnostic" not in response.text
    assert client.get(BASE + "/audit", params={"event_id": "failed-storage"}).json()["total"] == 0

    def unexpected(*args, **kwargs):
        raise RuntimeError("private diagnostic")

    monkeypatch.setattr(backend, "prepare_prediction", unexpected)
    response = client.post(BASE + "/predict", json=request, headers={"Origin": "http://localhost:5173"})
    assert response.status_code == 500 and response.json()["error"]["code"] == "SERVER_ERROR"
    assert "private diagnostic" not in response.text and "Traceback" not in response.text
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
