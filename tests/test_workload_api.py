"""API and SQLite workload_runs persistence tests for Feature 2 (Workload Reduction)."""

from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app


def test_workload_endpoints_priority_rank_validation_and_cache(tmp_path: Path) -> None:
    db_path = tmp_path / "decisions.sqlite"
    app = create_app(database=db_path)

    with TestClient(app) as client:
        # 1. priority_rank exposed on GET /api/v1/events
        res_events = client.get("/api/v1/events?limit=5")
        assert res_events.status_code == 200
        items = res_events.json()["items"]
        assert len(items) == 5
        assert all(isinstance(item["priority_rank"], int) and item["priority_rank"] >= 1 for item in items)

        # 2. Workload summary creates workload_runs row, then caches on repeat
        res_sum1 = client.get("/api/v1/workload/summary?policy=kelvins_esa&targets=0.9,0.95,0.99")
        assert res_sum1.status_code == 200
        s1 = res_sum1.json()
        assert s1["cached"] is False
        assert s1["n_events"] == 1792
        assert s1["n_positive"] == 49
        assert s1["low_statistical_power"] is False
        assert len(s1["targets"]) == 3

        res_sum2 = client.get("/api/workload/summary?policy=kelvins_esa&targets=0.9,0.95,0.99")
        assert res_sum2.status_code == 200
        assert res_sum2.json()["cached"] is True
        assert res_sum2.json()["run_id"] == s1["run_id"]

        # 3. Gain curve starts at (0,0), ends at (1,1), monotonic
        res_gc = client.get("/api/v1/workload/gain-curve?policy=kelvins_esa")
        assert res_gc.status_code == 200
        pts = res_gc.json()["points"]
        assert pts[0]["review_fraction"] == 0.0 and pts[0]["ours_recall"] == 0.0
        assert pts[-1]["review_fraction"] == 1.0 and pts[-1]["ours_recall"] == 1.0
        assert all(b["ours_recall"] >= a["ours_recall"] for a, b in zip(pts, pts[1:]))

        # 4. Simulate endpoint rejects capacity outside (0, 1] with HTTP 422
        assert client.post("/api/v1/workload/simulate", json={"capacity_fraction": 0.0}).status_code == 422
        assert client.post("/api/v1/workload/simulate", json={"capacity_fraction": 1.2}).status_code == 422

        # Without minutes_per_event, hours_saved is null
        res_sim = client.post("/api/v1/workload/simulate", json={"policy_id": "kelvins_esa", "capacity_fraction": 0.1})
        assert res_sim.status_code == 200
        assert res_sim.json()["hours_saved"] is None
        assert res_sim.json()["events_reviewed"] == 179

        # With explicit minutes_per_event, hours_saved is computed
        res_sim_hrs = client.post(
            "/api/v1/workload/simulate",
            json={"policy_id": "kelvins_esa", "capacity_fraction": 0.1, "minutes_per_event": 15.0},
        )
        assert res_sim_hrs.status_code == 200
        assert res_sim_hrs.json()["hours_saved"] is not None
