"""API and SQLite cache tests for Feature 1 (Policy Presets)."""

from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app


def test_policies_endpoints_list_evaluate_cache_invalidation_and_event_decision(tmp_path: Path) -> None:
    db_path = tmp_path / "decisions.sqlite"
    app = create_app(database=db_path)

    with TestClient(app) as client:
        # 1. List policies
        res_list = client.get("/api/v1/policies")
        assert res_list.status_code == 200
        ids = [item["id"] for item in res_list.json()["policies"]]
        assert ids == ["kelvins_esa", "nasa_cara", "custom"]

        # Also verify /api/policies alias works
        res_alias = client.get("/api/policies")
        assert res_alias.status_code == 200

        # 2. Evaluate Kelvins ESA -> first call uncached, second call cached
        res_eval1 = client.post("/api/v1/policies/evaluate", json={"policy_id": "kelvins_esa", "split": "test", "cost_ratio": 20.0})
        assert res_eval1.status_code == 200
        body1 = res_eval1.json()
        assert body1["cached"] is False
        assert body1["n_events"] == 1792
        assert body1["n_positive"] == 49
        assert body1["low_statistical_power"] is False
        assert body1["status"] == "ok"
        assert len(body1["curve"]) >= 7

        res_eval2 = client.post("/api/v1/policies/evaluate", json={"policy_id": "kelvins_esa", "split": "test", "cost_ratio": 20.0})
        assert res_eval2.status_code == 200
        body2 = res_eval2.json()
        assert body2["cached"] is True
        assert body2["run_id"] == body1["run_id"]

        # 3. Cache invalidates when model_version changes
        app.state.orbitguard.bundle["models"][48]["version"] = "og-mutated-test-version"
        res_eval3 = client.post("/api/v1/policies/evaluate", json={"policy_id": "kelvins_esa", "split": "test", "cost_ratio": 20.0})
        assert res_eval3.status_code == 200
        body3 = res_eval3.json()
        assert body3["cached"] is False
        assert body3["run_id"] != body1["run_id"]
        assert body3["model_version"] == "og-mutated-test-version"

        # 4. Zero test positives under NASA CARA -> insufficient_positives & low_statistical_power
        res_nasa = client.post("/api/v1/policies/evaluate", json={"policy_id": "nasa_cara", "split": "test", "cost_ratio": 20.0})
        assert res_nasa.status_code == 200
        nasa_body = res_nasa.json()
        assert nasa_body["n_positive"] == 0
        assert nasa_body["low_statistical_power"] is True
        assert nasa_body["status"] == "insufficient_positives"

        # 5. Per-event policy decision endpoint (held-out event 11953)
        res_dec = client.get("/api/v1/events/11953/decision?policy=nasa_cara&cost_ratio=20")
        assert res_dec.status_code == 200
        dec_body = res_dec.json()
        assert dec_body["event_id"] == "11953"
        assert dec_body["policy_id"] == "nasa_cara"
        assert dec_body["decision"] in ("MANOEUVRE", "NO_MANOEUVRE")
        assert dec_body["tier"] in ("MANOEUVRE", "WATCH", "NO_MANOEUVRE")
        assert dec_body["advisory_notice"] == "Recommendation only. An operator approves every action."

        # Custom threshold uses regression-based estimate
        res_custom = client.get("/api/v1/events/11953/decision?policy=custom&cost_ratio=20&red_log10=-5.5")
        assert res_custom.status_code == 200
        assert res_custom.json()["estimation_mode"] == "regression_based_estimate"
