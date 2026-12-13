"""Tests for Phase 0 shared evaluation_runs SQLite store and bootstrap CI helper."""

from pathlib import Path

import numpy as np
import pytest

from app.audit import DecisionAudit
from app.schemas import BootstrapMetric, EvaluationRunMetadata
from ml.evaluation import bootstrap_metric_ci


def test_bootstrap_metric_ci_is_deterministic_and_flags_low_positives() -> None:
    y = np.array([1] * 10 + [0] * 90, dtype=bool)
    preds = np.array([1] * 8 + [0] * 2 + [1] * 5 + [0] * 85, dtype=bool)

    def recall_fn(idx: np.ndarray) -> float | None:
        pos = y[idx]
        denom = int(pos.sum())
        return float((pos & preds[idx]).sum() / denom) if denom else None

    first = bootstrap_metric_ci(y, recall_fn, n_resamples=1000, seed=42)
    second = bootstrap_metric_ci(y, recall_fn, n_resamples=1000, seed=42)

    assert first == second
    assert first["status"] == "ok"
    assert first["sample_size"] == 100
    assert first["positive_count"] == 10
    assert first["low_positives_warning"] is True
    assert first["ci_95"] is not None
    assert 0.0 <= first["ci_95"][0] <= first["estimate"] <= first["ci_95"][1] <= 1.0

    validated = BootstrapMetric.model_validate(first)
    assert validated.low_positives_warning is True


def test_bootstrap_metric_ci_requires_1000_resamples_and_handles_not_enough_data() -> None:
    y_empty = np.array([], dtype=bool)
    empty_res = bootstrap_metric_ci(y_empty, lambda idx: 1.0)
    assert empty_res["status"] == "not_enough_data"
    assert empty_res["message"] == "Not enough data"
    assert empty_res["estimate"] is None
    assert empty_res["ci_95"] is None

    y_zero_pos = np.array([0, 0, 0, 0], dtype=bool)
    zero_res = bootstrap_metric_ci(y_zero_pos, lambda idx: 0.0)
    assert zero_res["status"] == "not_enough_data"
    assert zero_res["message"] == "Not enough data"

    with pytest.raises(ValueError, match="1000"):
        bootstrap_metric_ci(np.array([1, 0, 1]), lambda idx: 1.0, n_resamples=200)


def test_evaluation_runs_sqlite_roundtrip_preserves_wal_and_metadata(tmp_path: Path) -> None:
    db_path = tmp_path / "decisions.sqlite"
    audit = DecisionAudit(db_path)

    recorded = audit.record_evaluation_run(
        feature_key="phase0_smoke",
        split_name="test",
        model_version="og-phase4c-6bcce1e51daf-48h",
        dataset_sha256="abc123",
        sample_size=1792,
        positive_count=25,
        bootstrap_resamples=1000,
        bootstrap_seed=42,
        payload={"recall": 0.88, "note": "test payload"},
    )
    assert recorded["low_positives_warning"] is True

    latest = audit.latest_evaluation_run("phase0_smoke", split_name="test")
    assert latest is not None
    assert latest["run_id"] == recorded["run_id"]
    assert latest["payload"] == {"recall": 0.88, "note": "test payload"}
    assert len(audit.list_evaluation_runs("phase0_smoke")) == 1

    meta = EvaluationRunMetadata.model_validate(latest)
    assert meta.advisory_notice == "Recommendation only. An operator approves every action."
    assert len(meta.dataset_caveats) >= 2
