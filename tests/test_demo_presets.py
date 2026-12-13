"""Verification tests for the 3 guaranteed, deterministic demo presets."""

from pathlib import Path

import joblib
import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from ml.training import MODEL_SCHEMA_VERSION

ROOT = Path(__file__).resolve().parents[1]
MODEL = ROOT / "registry" / "models" / "orbitguard.joblib"


def _create_live_client(tmp_path: Path) -> TestClient:
    if not MODEL.is_file():
        pytest.skip("Trained OrbitGuard model artifact is required")
    return TestClient(create_app(MODEL, tmp_path / "demo_presets.sqlite", classifier_release=None))


def test_demo_presets_end_to_end_profiles_and_routes(tmp_path: Path) -> None:
    with _create_live_client(tmp_path) as client:
        events_res = client.get("/api/events")
        assert events_res.status_code == 200, events_res.text
        events_payload = events_res.json()
        presets = events_payload.get("demo_presets")
        assert isinstance(presets, dict)
        for key in ("low_risk", "rising_risk", "fragile"):
            assert isinstance(presets.get(key), str) and len(presets[key]) > 0

        low_id = presets["low_risk"]
        rising_id = presets["rising_risk"]
        fragile_id = presets["fragile"]

        # Every preset resolves cleanly on /api/events/{id}, /api/stability, and locked+revealed /api/replay/{id}
        for eid in (low_id, rising_id, fragile_id):
            ev_res = client.get(f"/api/events/{eid}")
            assert ev_res.status_code == 200, f"{eid}: {ev_res.text}"
            stab_get = client.get(f"/api/stability?event_id={eid}")
            assert stab_get.status_code == 200, f"{eid}: {stab_get.text}"
            stab_post = client.post("/api/stability", json={"event_id": eid, "cost_ratios": [10, 60]})
            assert stab_post.status_code == 200, f"{eid}: {stab_post.text}"
            replay_locked = client.get(f"/api/replay/{eid}")
            assert replay_locked.status_code == 200, f"{eid}: {replay_locked.text}"
            assert "final_risk_log10" not in replay_locked.json()
            assert "revealed_outcome" not in replay_locked.json()
            replay_revealed = client.get(f"/api/replay/{eid}?reveal=true")
            assert replay_revealed.status_code == 200, f"{eid}: {replay_revealed.text}"
            revealed_outcome = replay_revealed.json()["revealed_outcome"]
            assert len(revealed_outcome["post_cutoff_cdms"]) >= 2

        # 1. low_risk: NO_MANOEUVRE across R in [10, 100], FIRM, baseline NO_MANOEUVRE, >=5 pre-48h CDMs
        low_pred = client.get(f"/api/events/{low_id}").json()
        assert low_pred["eligible_cdm_count"] >= 5
        assert low_pred["dangerous_event_probability"] < 0.005
        assert low_pred["latest_observed_risk_log10"] < low_pred["physical_risk_threshold_log10"]
        assert low_pred["recommendation"] == "NO_MANOEUVRE"
        assert low_pred["review_flag"] is False
        assert low_pred["stability_label"] == "FIRM"
        assert client.get(f"/api/events/{low_id}?cost_ratio=10").json()["recommendation"] == "NO_MANOEUVRE"
        assert client.get(f"/api/events/{low_id}?cost_ratio=100").json()["recommendation"] == "NO_MANOEUVRE"

        # 2. rising_risk: Baseline misses threat (latest < -6.0), OrbitGuard MANOEUVRE (p >= 0.15, FIRM), final >= -6.0
        rising_pred = client.get(f"/api/events/{rising_id}").json()
        rising_outcome = client.get(f"/api/replay/{rising_id}/outcome").json()
        assert rising_pred["eligible_cdm_count"] >= 4
        assert rising_pred["latest_observed_risk_log10"] < rising_pred["physical_risk_threshold_log10"]
        assert rising_pred["dangerous_event_probability"] >= 0.15
        assert rising_pred["recommendation"] == "MANOEUVRE"
        assert rising_pred["review_flag"] is False
        assert rising_pred["stability_label"] == "FIRM"
        assert rising_outcome["final_risk_log10"] >= rising_pred["physical_risk_threshold_log10"]
        assert rising_outcome["dangerous"] is True

        # 3. fragile: >=4 pre-48h CDMs, p in [0.018, 0.075], review_flag True, flips between R=10 and R=60
        fragile_pred = client.get(f"/api/events/{fragile_id}").json()
        assert fragile_pred["eligible_cdm_count"] >= 4
        assert 0.018 <= fragile_pred["dangerous_event_probability"] <= 0.075
        assert fragile_pred["review_flag"] is True
        assert fragile_pred["stability_label"] in ("BORDERLINE", "FRAGILE")
        assert fragile_pred["confidence_demoted"] is True
        r10 = client.get(f"/api/events/{fragile_id}?cost_ratio=10").json()
        r60 = client.get(f"/api/events/{fragile_id}?cost_ratio=60").json()
        assert r10["recommendation"] == "NO_MANOEUVRE"
        assert r60["recommendation"] == "MANOEUVRE"


def test_demo_presets_injects_fallbacks_when_real_catalog_lacks_matches(tmp_path: Path) -> None:
    """Verify EVT-DEMO-* fallbacks synthesize clean HTTP 200 presets even on a sparse bundle."""
    if not MODEL.is_file():
        pytest.skip("Trained OrbitGuard model artifact is required")
    base = joblib.load(MODEL)
    tiny_eid = next(iter(base["catalog"]))
    tiny_bundle = {
        **base,
        "schema_version": MODEL_SCHEMA_VERSION,
        "catalog": {tiny_eid: base["catalog"][tiny_eid]},
        "outcomes": {tiny_eid: base["outcomes"][tiny_eid]},
    }
    tiny_path = tmp_path / "tiny.joblib"
    joblib.dump(tiny_bundle, tiny_path)

    with TestClient(create_app(tiny_path, tmp_path / "tiny.sqlite", classifier_release=None)) as client:
        presets = client.get("/api/events").raise_for_status().json()["demo_presets"]
        assert presets["sources"]
        for role in ("low_risk", "rising_risk", "fragile"):
            eid = presets[role]
            assert isinstance(eid, str) and len(eid) > 0
            assert client.get(f"/api/events/{eid}").status_code == 200
            assert client.get(f"/api/stability?event_id={eid}").status_code == 200
            assert client.get(f"/api/replay/{eid}").status_code == 200
            assert client.get(f"/api/replay/{eid}?reveal=true").status_code == 200
