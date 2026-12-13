"""Compatibility and rollback tests for the selectively deployed classifier."""

import json
from pathlib import Path

from fastapi.testclient import TestClient
import joblib
import numpy as np
import pandas as pd
import pytest

from app.main import DEFAULT_CLASSIFIER_RELEASE, create_app
from app.model_release import CLASSIFIER_NAME, sha256
from ml.features import extract_features
from ml.inference import forecast_frame, predict

ROOT = Path(__file__).resolve().parents[1]
MODEL_DIR = ROOT / "registry/models"
BASE = MODEL_DIR / "orbitguard.joblib"
DEPLOYMENT = json.loads(DEFAULT_CLASSIFIER_RELEASE.read_text(encoding="utf-8"))
PREFIX = "/api/v1"


@pytest.fixture(scope="module")
def live(tmp_path_factory):
    if not BASE.exists() or not (MODEL_DIR / DEPLOYMENT["files"]["candidate"]["path"]).is_file():
        pytest.skip("The local serving bundle and verified Phase 4D release files are required")
    from ml import features as features_mod

    if (
        sha256(Path(features_mod.__file__)) != DEPLOYMENT["feature_pipeline_sha256"]
        or sha256(BASE) != DEPLOYMENT["base_bundle_sha256"]
    ):
        pytest.skip("Frozen Phase 4D CatBoost release is superseded by the active Phase 1 XGBoost + LightGBM release")
    audit_db = tmp_path_factory.mktemp("phase4d") / "audit.sqlite"
    with TestClient(create_app(BASE, audit_db, classifier_release=DEFAULT_CLASSIFIER_RELEASE)) as client:
        assert client.get(PREFIX + "/models").raise_for_status().json()["classifier_release_status"] == "active"
        yield client, audit_db


def test_corrupt_release_manifest_falls_back_to_active_xgboost(tmp_path: Path) -> None:
    if not BASE.exists() or not DEFAULT_CLASSIFIER_RELEASE.is_file():
        pytest.skip("Active bundle and release template required")
    broken = tmp_path / "invalid-release.json"
    manifest = json.loads(DEFAULT_CLASSIFIER_RELEASE.read_text(encoding="utf-8"))
    manifest["files"]["candidate"]["sha256"] = "0" * 64
    broken.write_text(json.dumps(manifest), encoding="utf-8")
    with TestClient(create_app(BASE, tmp_path / "fallback.sqlite", classifier_release=broken)) as fallback:
        metadata = fallback.get(PREFIX + "/models").raise_for_status().json()
        assert metadata["classifier_release_status"] == "fallback"
        assert metadata["items"][0]["classifier"] == "xgboost"


def event_prediction(client, path: str, **kwargs):
    reply = client.get(PREFIX + path, **kwargs).raise_for_status().json()
    assert reply["advisory"]
    return reply


def test_frozen_probability_and_regression_parity(live):
    client, _ = live
    validation_path = ROOT / "docs/external_dataset_validation.json"
    prediction_dir = ROOT / "registry/research/phase4c"
    if not validation_path.is_file() or not (prediction_dir / "locked_predictions_manifest.json").is_file():
        pytest.skip("The public observation and blind prediction manifests are required for full parity")
    observation = json.loads(validation_path.read_text(encoding="utf-8"))["prepared_files"]["observations.csv.gz"]
    if not (ROOT / observation["path"]).is_file():
        pytest.skip("The public observation file is required for full parity")
    assert sha256(ROOT / observation["path"]) == observation["sha256"]
    blind = json.loads((prediction_dir / "locked_predictions_manifest.json").read_text(encoding="utf-8"))["files"]
    expected = {}
    for name in ("phase4", "deployed"):
        entry = blind[name]
        assert sha256(ROOT / entry["path"]) == entry["sha256"]
        expected[name] = pd.read_csv(ROOT / entry["path"], index_col="event_id", float_precision="round_trip")
    obs = pd.read_csv(ROOT / observation["path"], float_precision="round_trip")
    rows = {event: extract_features(group, 48).values for event, group in obs.groupby("event_id", sort=True)}
    matrix = pd.DataFrame.from_dict(rows, orient="index")
    model = client.app.state.orbitguard.model(48)
    result = forecast_frame(model, matrix)
    assert len(matrix) == 2167 and list(matrix.index) == list(expected["phase4"].index)
    np.testing.assert_allclose(result.score, expected["phase4"].dangerous_event_probability, atol=1e-12, rtol=0)
    np.testing.assert_array_equal(result.score >= model["decision_threshold"], expected["phase4"].advisory_manoeuvre)
    for values, key in ((result.estimates[model["risk_model"]], "predicted_final_risk_log10"),
                        (result.lower, "interval_lo_log10"), (result.upper, "interval_hi_log10")):
        np.testing.assert_allclose(values, expected["deployed"][key], atol=1e-12, rtol=0)


def test_active_endpoints_use_one_advisory_policy(live):
    client, _ = live
    path = "/events/349"
    prediction = event_prediction(client, path)
    assert prediction["model_name"] == CLASSIFIER_NAME
    assert prediction["model_version"] == DEPLOYMENT["model_version"]
    assert prediction["decision_threshold"] == 0.06099217107438958
    assert prediction["physical_risk_threshold_log10"] == -6
    expected = "MANOEUVRE" if prediction["dangerous_event_probability"] >= prediction["decision_threshold"] else "NO_MANOEUVRE"
    assert prediction["recommendation"] == expected
    assert prediction["review"]["mandatory_human_approval"]
    assert prediction["probability_calibration"] == "post_gate_sigmoid"
    assert prediction["recommendation_confidence"] == (prediction["dangerous_event_probability"] if expected == "MANOEUVRE"
                                                       else 1 - prediction["dangerous_event_probability"])

    replay = client.get(PREFIX + path + "/replay").raise_for_status().json()
    lab = client.get(PREFIX + path + "/stability").raise_for_status().json()
    forecast = client.get(PREFIX + path + "/forecast").raise_for_status().json()
    assert "final_risk_log10" not in replay and "final_risk_log10" not in replay["prediction"]
    assert lab["original_dangerous_event_probability"] == prediction["dangerous_event_probability"]
    assert lab["original_recommendation"] == expected and lab["model_version"] == prediction["model_version"]
    assert "Historical review rules" in lab["review_rules"]["source"]
    assert [item["horizon_hours"] for item in forecast["forecasts"]] == [48, 72, 96, 120]
    for item in (replay["prediction"], forecast["forecasts"][0]["prediction"]):
        for field in ("dangerous_event_probability", "recommendation", "model_version", "decision_threshold",
                      "predicted_final_risk_log10", "prediction_interval"):
            assert item[field] == prediction[field]

    decision = f"{PREFIX}/decisions/{prediction['audit_id']}"
    operator = client.post(decision + "/operator", json={"action": "approve"}).raise_for_status().json()
    assert operator["model_version"] == prediction["model_version"] and operator["decision_threshold"] == prediction["decision_threshold"]
    report = client.get(decision + "/assessment").raise_for_status()
    assert prediction["model_version"] in report.text and "Revealed historical outcome" not in report.text
    audit = client.get(PREFIX + "/audit", params={"event_id": "349"}).raise_for_status().json()["items"]
    assert next(row for row in audit if row["audit_id"] == prediction["audit_id"])["operator_action"] == "approve"


def test_csv_json_and_cutoff_parity(live):
    client, _ = live
    raw = (ROOT / "docs/example_cdm_fixture.csv").read_bytes()
    csv_path = PREFIX + "/forecast/csv?event_id=test-fixture-alpha"
    headers = {"Content-Type": "text/csv"}
    before = client.post(csv_path, content=raw, headers=headers).raise_for_status().json()["forecasts"]
    changed = raw + b"test-fixture-alpha,1.999,-0.01,1,0,0,0\n"
    after = client.post(csv_path, content=changed, headers=headers).raise_for_status().json()["forecasts"]
    assert len(before) == len(after) == 4
    for left, right in zip(before, after):
        assert left["status"] == right["status"] == "ready"
        assert {k: v for k, v in left["prediction"].items() if k != "audit_id"} == {
            k: v for k, v in right["prediction"].items() if k != "audit_id"}
    rows = pd.read_csv(ROOT / "docs/example_cdm_fixture.csv")
    rows = rows.loc[rows.event_id.eq("test-fixture-alpha")].drop(columns="event_id")
    data = {"event_id": "test-fixture-alpha", "observations": rows.to_dict(orient="records"), "include_explanation": False}
    js = client.post(PREFIX + "/predict", json=data).raise_for_status().json()
    assert js["model_name"] == CLASSIFIER_NAME
    assert {k: v for k, v in js.items() if k != "audit_id"} == {
        k: v for k, v in before[0]["prediction"].items() if k != "audit_id"}
    base = joblib.load(BASE)["models"]
    for item in before:
        horizon = item["horizon_hours"]
        original, _ = predict(base[horizon], "test-fixture-alpha", rows)
        current = item["prediction"]
        for key in ("predicted_final_risk_log10", "predicted_final_risk_probability", "prediction_interval"):
            assert current[key] == original[key]
        if horizon != 48:
            for key in ("model_version", "model_name", "dangerous_event_probability", "decision_threshold", "recommendation"):
                assert current[key] == original[key]


def test_catboost_shap_and_calibration_are_separate(live):
    client, _ = live
    prediction = event_prediction(client, "/events/349")
    explanation = prediction["explanation"]
    detail = explanation["catboost_persistence_gate"]
    assert explanation["method"] == "tree_shap_catboost" and explanation["scale"] == "uncalibrated_log_odds"
    assert explanation["global_importance"]["method"] == "catboost_prediction_values_change"
    total = sum(row["contribution"] for row in explanation["main_contributing_factors"])
    assert total == pytest.approx(detail["displayed_shap_sum"])
    assert explanation["reference_output"] + total + detail["remaining_shap_sum"] == pytest.approx(detail["catboost_raw_log_odds"])
    assert 1 / (1 + np.exp(-detail["catboost_raw_log_odds"])) == pytest.approx(detail["catboost_raw_probability"])
    assert detail["persistence_weight"] in (0.25, 0.75)
    before = detail["blended_probability_before_final_calibration"]
    assert before == pytest.approx((1 - detail["persistence_weight"]) * detail["catboost_calibrated_probability"]
                                   + detail["persistence_weight"] * detail["persistence_calibrated_probability"])
    assert before == pytest.approx(detail["catboost_calibrated_probability"] + detail["persistence_gate_delta"])
    assert before + detail["post_gate_calibration_delta"] == pytest.approx(prediction["dangerous_event_probability"])


def test_analytics_use_separate_frozen_cohorts(live):
    client, _ = live
    report = client.get(PREFIX + "/metrics").raise_for_status().json()
    locked = report["locked_classifier_evaluation"]
    assert (locked["events"], locked["false_negatives"], locked["false_positives"], locked["decision_cost"]) == (2167, 29, 80, 660)
    assert (locked["cost_reduction_vs_previous_percent"], locked["cost_reduction_vs_persistence_percent"],
            locked["dangerous_miss_reduction_vs_previous_percent"]) == (60.1, 13.5, 64.2)
    assert locked["paired_cost_difference_95_ci"]["persistence"] == [-207, -21]
    assert report["horizons"] == client.app.state.orbitguard.bundle["metrics"]["horizons"]
    simulation = client.post(PREFIX + "/decision/simulate", json={"horizon_hours": 48, "thresholds": [0.06]})
    assert simulation.raise_for_status().json()["validation_source"] == "Phase 4C second-seed development out-of-fold predictions"


def test_rollback_and_corrupt_release_fallback(live, tmp_path, monkeypatch):
    active, db = live
    initial = event_prediction(active, "/events/349", params={"include_explanation": False})
    backup = MODEL_DIR / DEPLOYMENT["rollback_bundle"]
    assert sha256(backup) == sha256(BASE) == DEPLOYMENT["base_bundle_sha256"]
    monkeypatch.setenv("ORBITGUARD_CLASSIFIER_RELEASE", "legacy")
    with TestClient(create_app(BASE, db)) as legacy:
        assert legacy.get(PREFIX + "/models").raise_for_status().json()["classifier_release_status"] == "legacy"
        reverted = event_prediction(legacy, "/events/349")
        assert reverted["model_name"] == "xgboost" and reverted["explanation"]["method"] == "tree_shap_xgboost"
        assert reverted["predicted_final_risk_log10"] == initial["predicted_final_risk_log10"]
        assert reverted["prediction_interval"] == initial["prediction_interval"]
        history = legacy.get(PREFIX + "/audit", params={"event_id": "349"}).raise_for_status().json()["items"]
        assert any(row["audit_id"] == initial["audit_id"] and row["model_version"] == initial["model_version"] for row in history)
    broken = tmp_path / "invalid-release.json"
    manifest = json.loads(DEFAULT_CLASSIFIER_RELEASE.read_text(encoding="utf-8"))
    manifest["files"]["candidate"]["sha256"] = "0" * 64
    broken.write_text(json.dumps(manifest), encoding="utf-8")
    with TestClient(create_app(BASE, tmp_path / "fallback.sqlite", classifier_release=broken)) as fallback:
        metadata = fallback.get(PREFIX + "/models").raise_for_status().json()
        assert metadata["classifier_release_status"] == "fallback" and metadata["items"][0]["classifier"] == "xgboost"
