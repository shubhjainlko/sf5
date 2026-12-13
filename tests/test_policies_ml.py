"""Unit tests for policy-preset conversions, tier boundaries, calibration split isolation, and residual CDF."""

from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from ml.policies import (
    _fit_xgb_for_threshold,
    decide_policy_tier,
    evaluate_policy_on_test,
    load_policies,
    log10_to_pc,
    pc_to_log10,
    residual_cdf_exceedance,
    resolve_policy,
)


def test_threshold_conversion_log10_pc_roundtrip_and_validation() -> None:
    assert log10_to_pc(-6.0) == pytest.approx(1e-6)
    assert log10_to_pc(-4.0) == pytest.approx(1e-4)
    assert pc_to_log10(1e-6) == pytest.approx(-6.0)
    assert pc_to_log10(7e-5) == pytest.approx(-4.154901959985743)

    with pytest.raises(ValueError):
        pc_to_log10(0.0)
    with pytest.raises(ValueError):
        pc_to_log10(1.2)
    with pytest.raises(ValueError):
        log10_to_pc(0.5)


def test_tier_logic_boundaries_and_binary_watch_mapping() -> None:
    cutoff = 1.0 / (1.0 + 19.0)  # 0.05 exact

    # At exact red boundary -> MANOEUVRE / MANOEUVRE
    red = decide_policy_tier(p_high=cutoff, cost_ratio=19.0, watch_log10=-4.155, p_watch=0.2)
    assert red["decision"] == "MANOEUVRE"
    assert red["tier"] == "MANOEUVRE"
    assert red["confidence"] == pytest.approx(cutoff)

    # Below red, at exact watch boundary -> binary NO_MANOEUVRE, tier WATCH
    watch = decide_policy_tier(p_high=cutoff - 1e-4, cost_ratio=19.0, watch_log10=-4.155, p_watch=cutoff)
    assert watch["decision"] == "NO_MANOEUVRE"
    assert watch["tier"] == "WATCH"
    assert watch["confidence"] == pytest.approx(1.0 - (cutoff - 1e-4))

    # Below both -> NO_MANOEUVRE / NO_MANOEUVRE
    safe = decide_policy_tier(p_high=0.01, cost_ratio=19.0, watch_log10=-4.155, p_watch=0.02)
    assert safe["decision"] == "NO_MANOEUVRE"
    assert safe["tier"] == "NO_MANOEUVRE"


def test_policy_yaml_and_custom_resolution() -> None:
    policies = {p["id"]: p for p in load_policies()}
    assert set(policies) == {"kelvins_esa", "nasa_cara", "custom"}
    assert "NASA CARA-style" in policies["nasa_cara"]["source_note"]

    custom = resolve_policy("custom", red_log10=-5.2, watch_log10=-5.8)
    assert custom["red_log10"] == pytest.approx(-5.2)
    assert custom["watch_log10"] == pytest.approx(-5.8)

    with pytest.raises(ValueError, match="watch_log10"):
        resolve_policy("custom", red_log10=-6.0, watch_log10=-5.0)


def test_residual_cdf_exceedance_is_monotone_in_prediction() -> None:
    bins = {"global": np.linspace(-1.0, 1.0, 201)}
    low, high = residual_cdf_exceedance(np.array([-7.5, -5.0]), -6.0, bins)
    assert 0.0 < low < high < 1.0


def test_fit_xgb_for_threshold_uses_train_and_val_only_and_handles_low_positives() -> None:
    rng = np.random.default_rng(7)
    x_train = pd.DataFrame({"f1": rng.normal(size=80), "f2": rng.normal(size=80)})
    y_train = x_train["f1"].to_numpy() > 0.8
    x_val = pd.DataFrame({"f1": rng.normal(size=40), "f2": rng.normal(size=40)})
    y_val = x_val["f1"].to_numpy() > 0.8

    fitted = _fit_xgb_for_threshold(x_train, y_train, x_val, y_val)
    assert fitted["mode"] == "calibrated_classifier"
    assert fitted["classifier"] is not None
    assert fitted["calibrator"] is not None

    # Zero-positive validation falls back cleanly without failing
    y_val_zero = np.zeros(40, dtype=bool)
    fallback = _fit_xgb_for_threshold(x_train, y_train, x_val, y_val_zero)
    assert fallback["mode"] == "regression_based_estimate"
    assert fallback["classifier"] is None


def test_zero_test_positives_returns_insufficient_positives(tmp_path: Path) -> None:
    from app.service import OrbitGuard

    backend = OrbitGuard(Path("registry/models/orbitguard.joblib"), tmp_path / "audit.sqlite")
    bundle = backend.ready()
    nasa = resolve_policy("nasa_cara")
    result = evaluate_policy_on_test(
        bundle=bundle,
        policy=nasa,
        policy_artifact={"residual_bins": backend.policy_validation_residuals()},
        cost_ratio=20.0,
        model_version="test-ver",
        data_hash="test-hash",
    )
    assert result["n_events"] == 1792
    assert result["n_positive"] == 0
    assert result["low_statistical_power"] is True
    assert result["status"] == "insufficient_positives"
    assert result["model"]["recall"]["status"] == "not_enough_data"
    assert result["model"]["recall"]["message"] == "Not enough data"
