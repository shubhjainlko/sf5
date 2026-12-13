"""Unit tests for ml/selective.py: perfect trust, random AURC, validation-only fit, and escalation reasons."""

import numpy as np
import pandas as pd
import pytest

from ml.selective import (
    SIGNAL_COLUMNS,
    compute_aurc,
    compute_uncertainty_signals,
    fit_error_predictor_on_validation,
    fit_operating_point_on_validation,
    risk_coverage_curve,
)


def test_perfect_trust_gives_zero_error_at_partial_coverage() -> None:
    # 10 events: 8 high-trust zero-error, 2 low-trust errors
    trust = np.array([0.99, 0.95, 0.90, 0.85, 0.80, 0.75, 0.70, 0.65, 0.10, 0.05])
    errors = np.array([0, 0, 0, 0, 0, 0, 0, 0, 1, 1], dtype=bool)
    missed = np.array([0, 0, 0, 0, 0, 0, 0, 0, 1, 0], dtype=bool)

    curve = risk_coverage_curve(trust_scores=trust, errors=errors, missed_threats=missed)
    pt_80 = next(pt for pt in curve if pt["coverage"] == 0.8)
    pt_100 = next(pt for pt in curve if pt["coverage"] == 1.0)
    assert pt_80["error_rate"] == 0.0
    assert pt_80["missed_threat_rate"] == 0.0
    assert pt_100["error_rate"] == pytest.approx(0.2)


def test_random_score_aurc_equals_overall_error_rate() -> None:
    rng = np.random.default_rng(123)
    n = 2000
    errors = (rng.uniform(0, 1, size=n) < 0.25).astype(bool)
    missed = errors & (rng.uniform(0, 1, size=n) < 0.4)
    random_trust = rng.uniform(0, 1, size=n)

    curve = risk_coverage_curve(trust_scores=random_trust, errors=errors, missed_threats=missed)
    aurc = compute_aurc(curve)
    overall_err = float(errors.mean())
    assert aurc is not None
    assert abs(aurc - overall_err) < 0.03


def test_operating_point_fitted_on_validation_rejects_test_overlap() -> None:
    rng = np.random.default_rng(7)
    frame = pd.DataFrame({col: rng.uniform(0, 1, size=30) for col in SIGNAL_COLUMNS})
    errors = np.array([0] * 24 + [1] * 6, dtype=bool)

    with pytest.raises(ValueError, match="leakage"):
        fit_error_predictor_on_validation(
            signal_frame=frame,
            errors=errors,
            validation_ids={"1", "2"},
            test_ids={"2", "3"},
        )

    op = fit_operating_point_on_validation(
        val_trust=np.linspace(0.1, 0.99, 50),
        val_errors=np.array([1] * 10 + [0] * 40, dtype=bool),
        val_missed=np.array([1] * 5 + [0] * 45, dtype=bool),
        max_escalation_rate=0.20,
    )
    assert op["validation_coverage"] >= 0.80
    assert op["validation_escalation_rate"] <= 0.20 + 1e-9


def test_escalate_reasons_are_nonempty_and_plain_english() -> None:
    signals, reasons = compute_uncertainty_signals(
        p_high=0.055,
        decision_threshold=0.0476,
        risk_threshold_log10=-6.0,
        lower_log10=-7.0,
        upper_log10=-5.2,
        direct_log10=-5.5,
        residual_log10=-6.5,
        selected_reg_log10=-6.5,
        stability_score=0.5,
        cdm_count=2,
        sigma_values=[12000.0, 400.0],
    )
    assert signals["interval_straddles"] == 1.0
    assert signals["model_disagreement"] == 1.0
    assert len(reasons) >= 4
    texts = {r["text"] for r in reasons}
    assert "Prediction interval crosses the threshold" in texts
    assert "Models disagree" in texts
    assert "Fragile under stress tests" in texts
    assert "Few CDMs received" in texts
