"""API and SQLite selective_runs / decision_audit tests for Feature 3 (Selective Decisions)."""

from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app


def test_selective_curve_operating_point_and_audit_persistence(tmp_path: Path) -> None:
    db_path = tmp_path / "decisions.sqlite"
    app = create_app(database=db_path)

    with TestClient(app) as client:
        # 1. GET /api/v1/selective/curve caches in SQLite selective_runs
        c1 = client.get("/api/v1/selective/curve?policy=kelvins_esa")
        assert c1.status_code == 200
        body1 = c1.json()
        assert body1["cached"] is False
        assert body1["n_events"] == 1792
        assert len(body1["ours_curve"]) == 10
        assert len(body1["baseline_curve"]) == 10

        c2 = client.get("/api/selective/curve?policy=kelvins_esa")
        assert c2.status_code == 200
        assert c2.json()["cached"] is True
        assert c2.json()["run_id"] == body1["run_id"]

        # 2. POST /api/v1/selective/operating-point fits on validation & reports test
        op = client.post(
            "/api/v1/selective/operating-point",
            json={"policy_id": "kelvins_esa", "max_escalation_rate": 0.20},
        )
        assert op.status_code == 200
        op_body = op.json()
        assert 0.0 <= op_body["trust_cutoff"] <= 1.0
        assert op_body["validation_escalation_rate"] <= 0.20 + 1e-6

        # 3. GET /api/v1/events/{id}/decision returns outcome, binary_decision, trust, reasons
        dec = client.get("/api/v1/events/11953/decision?policy=kelvins_esa&cost_ratio=20")
        assert dec.status_code == 200
        d = dec.json()
        assert d["outcome"] in ("MANOEUVRE", "NO_MANOEUVRE", "ESCALATE")
        assert d["binary_decision"] in ("MANOEUVRE", "NO_MANOEUVRE")
        assert 0.0 <= d["trust"] <= 1.0
        if d["outcome"] == "ESCALATE":
            assert len(d["reasons"]) >= 1

        # 4. Calling /api/v1/events/{id} persists trust, outcome, reasons into decision_audit & GET /audit
        pred = client.get("/api/v1/events/11953?horizon_hours=48")
        assert pred.status_code == 200
        hist = client.get("/api/v1/audit?event_id=11953&limit=5")
        assert hist.status_code == 200
        item = hist.json()["items"][0]
        assert item["trust"] is not None
        assert item["outcome"] in ("MANOEUVRE", "NO_MANOEUVRE", "ESCALATE")
