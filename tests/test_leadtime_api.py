"""API and SQLite leadtime_runs tests for Feature 4 (Earliest Trusted Decision Time)."""

from pathlib import Path

from fastapi.testclient import TestClient

from app.audit import DecisionAudit
from app.main import create_app


def test_leadtime_endpoints_cache_common_subset_and_dashboard_headline(tmp_path: Path) -> None:
    db_path = tmp_path / "decisions.sqlite"
    app = create_app(database=db_path)

    with TestClient(app) as client:
        # 1. Before any leadtime run exists in SQLite, dashboard leadtime_headline is None
        dash_before = client.get("/api/v1/dashboard")
        assert dash_before.status_code == 200
        assert dash_before.json()["leadtime_headline"] is None

        # 2. POST /api/v1/leadtime/run computes and stores in SQLite leadtime_runs
        run_resp = client.post("/api/v1/leadtime/run", json={"force": False})
        assert run_resp.status_code == 200
        run_body = run_resp.json()
        assert run_body["cached"] is False
        assert run_body["n_test_events"] == 1792
        assert run_body["n_common_events"] > 0
        assert len(run_body["all_available"]) == 5
        assert len(run_body["common_subset"]) == 5

        # Common subset must hold n_events and n_positive strictly constant across cutoffs
        common_ns = {row["n_events"] for row in run_body["common_subset"]}
        common_pos = {row["n_positive"] for row in run_body["common_subset"]}
        assert common_ns == {run_body["n_common_events"]}
        assert len(common_pos) == 1
        t6 = next(row for row in run_body["all_available"] if row["cutoff_days"] == 6)
        if t6["n_positive"] < 30:
            assert t6["low_statistical_power"] is True

        # 3. GET /api/leadtime/summary returns cached record with identical run_id
        sum_resp = client.get("/api/leadtime/summary")
        assert sum_resp.status_code == 200
        sum_body = sum_resp.json()
        assert sum_body["cached"] is True
        assert sum_body["run_id"] == run_body["run_id"]

        # 4. Dashboard headline now populates strictly from stored leadtime_runs record
        dash_after = client.get("/api/v1/dashboard")
        assert dash_after.status_code == 200
        assert isinstance(dash_after.json()["leadtime_headline"], str)
        assert "T-" in dash_after.json()["leadtime_headline"]

        # 5. Per-event leadtime endpoint & unknown event 404
        ev_resp = client.get("/api/v1/events/11953/leadtime")
        assert ev_resp.status_code == 200
        ev_body = ev_resp.json()
        assert ev_body["event_id"] == "11953"
        assert [pt["c"] for pt in ev_body["cutoffs"]] == [6, 5, 4, 3, 2]
        assert ev_body["flips"] >= 0
        assert ev_body["advisory_notice"] == "Recommendation only. An operator approves every action."

        miss = client.get("/api/events/99999999/leadtime")
        assert miss.status_code == 404


def test_leadtime_sqlite_cache_invalidates_on_model_version_change(tmp_path: Path) -> None:
    db_path = tmp_path / "decisions.sqlite"
    audit = DecisionAudit(db_path)
    audit.record_leadtime_run(
        model_version="v-old",
        data_hash="hash-1",
        payload={"cutoffs": [6, 5, 4, 3, 2]},
    )
    assert audit.get_cached_leadtime_run(model_version="v-old", data_hash="hash-1") is not None
    assert audit.get_cached_leadtime_run(model_version="v-new", data_hash="hash-1") is None
