"""Select 3 curated held-out test conjunction events for the 3D Conjunction Replay demo.

Usage:
    .venv\\Scripts\\python.exe scripts\\pick_demo_events.py
"""

from __future__ import annotations

import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from ml.config import CUTOFF_DAYS, HIGH_RISK_LOG10_THRESHOLD  # noqa: E402
from ml.data_loader import (  # noqa: E402
    extract_event_targets,
    load_cdm_dataset_with_provenance,
    split_event_ids_four_way,
)
from ml.predict import ConjunctionPredictor  # noqa: E402
from ml.stability import evaluate_event_stability  # noqa: E402


def pick_demo_events(
    output_path: Path = ROOT_DIR / "frontend" / "src" / "replay" / "demo.config.json",
) -> dict[str, Any]:
    """Select Rising Threat, Harmless Pass, and Uncertain/Fragile held-out test events."""
    raw_df, dataset_source, _ = load_cdm_dataset_with_provenance()
    targets_df = extract_event_targets(raw_df, high_risk_threshold=HIGH_RISK_LOG10_THRESHOLD)
    targets_map = dict(
        zip(
            targets_df["event_id"].astype(str),
            targets_df["final_risk"].astype(float),
            strict=True,
        )
    )

    splits = split_event_ids_four_way(targets_df, seed=42)
    held_out_ids = {str(eid) for eid in splits.test_ids}
    held_out_df = raw_df[raw_df["event_id"].astype(str).isin(held_out_ids)].copy()

    predictor = ConjunctionPredictor.from_artifacts()
    predictions = predictor.predict_events(held_out_df, compute_drivers=False)
    thr = predictor.default_threshold

    grouped_rows = {
        str(eid): grp for eid, grp in held_out_df.groupby("event_id", sort=False)
    }

    def check_stability(event_id: str) -> tuple[str, int]:
        rep = evaluate_event_stability(predictor, grouped_rows[event_id])
        passed = sum(1 for c in rep.checks if not c.flipped)
        return rep.status, passed

    # 1. Rising threat: baseline latest CDM < -6.0 misses threat; final >= -6.0; OrbitGuard says MANOEUVRE cleanly.
    # Prefer visible climb inside [-15, -6] so RiskTimeline visualizes pre-48h curve cleanly.
    rising_candidates = sorted(
        (
            p
            for p in predictions
            if p.decision == "MANOEUVRE"
            and p.cdm_count_used >= 5
            and p.last_risk < HIGH_RISK_LOG10_THRESHOLD
            and (targets_map.get(p.event_id, -99.0) >= HIGH_RISK_LOG10_THRESHOLD)
        ),
        key=lambda p: (1 if p.last_risk > -15.0 else 0, p.manoeuvre_probability),
        reverse=True,
    )
    rising_pred = None
    rising_passed = 5
    for cand in rising_candidates[:40]:
        _, passed = check_stability(cand.event_id)
        if passed >= 4:
            rising_pred = cand
            rising_passed = passed
            break
    if rising_pred is None and rising_candidates:
        rising_pred = rising_candidates[0]
        _, rising_passed = check_stability(rising_pred.event_id)
    if rising_pred is None:
        # Fallback within held-out test set if synthetic spike criterion narrows
        rising_pred = max(predictions, key=lambda p: p.manoeuvre_probability)
        _, rising_passed = check_stability(rising_pred.event_id)

    # 2. Harmless pass: both Persistence Baseline & OrbitGuard say SAFE/NO_MANOEUVRE, FIRM 5/5, lots of CDMs
    harmless_candidates = sorted(
        (
            p
            for p in predictions
            if p.event_id != rising_pred.event_id
            and p.decision == "SAFE"
            and p.last_risk < -7.5
            and p.cdm_count_used >= 5
            and (targets_map.get(p.event_id, 0.0) < -8.0)
        ),
        key=lambda p: (p.manoeuvre_probability, -p.cdm_count_used),
    )
    harmless_pred = None
    harmless_passed = 5
    for cand in harmless_candidates[:40]:
        status, passed = check_stability(cand.event_id)
        if status == "FIRM" and passed == 5:
            harmless_pred = cand
            harmless_passed = passed
            break
    if harmless_pred is None and harmless_candidates:
        harmless_pred = harmless_candidates[0]
        _, harmless_passed = check_stability(harmless_pred.event_id)
    if harmless_pred is None:
        harmless_pred = min(predictions, key=lambda p: p.manoeuvre_probability)
        _, harmless_passed = check_stability(harmless_pred.event_id)

    # 3. Uncertain / fragile: exact 1/5 stability (or minimum passed <= 2), near threshold -> review_flag true
    near_threshold = sorted(
        (
            p
            for p in predictions
            if p.event_id not in {rising_pred.event_id, harmless_pred.event_id}
            and p.cdm_count_used >= 4
        ),
        key=lambda p: abs(p.manoeuvre_probability - thr),
    )
    fragile_pred = None
    fragile_passed = 5
    fragile_status = "FRAGILE"
    best_score = (99, 99.0)
    for cand in near_threshold[:120]:
        status, passed = check_stability(cand.event_id)
        # Prefer exact passed == 1, then passed == 2, closest to threshold
        priority = 0 if passed == 1 else (1 if passed == 2 else 2 + passed)
        dist = abs(cand.manoeuvre_probability - thr)
        score = (priority, dist)
        if passed <= 2 and score < best_score:
            best_score = score
            fragile_pred = cand
            fragile_passed = passed
            fragile_status = status
            if passed == 1:
                break
    if fragile_pred is None and near_threshold:
        fragile_pred = near_threshold[0]
        fragile_status, fragile_passed = check_stability(fragile_pred.event_id)
    if fragile_pred is None:
        fragile_pred = rising_pred

    config: dict[str, Any] = {
        "generated_at": datetime.now(UTC).isoformat(),
        "split": "held_out_test",
        "held_out_count": len(held_out_ids),
        "cutoff_days": CUTOFF_DAYS,
        "dataset_source": dataset_source,
        "is_synthetic": dataset_source.startswith("synthetic:"),
        "scenes": {
            "rising_threat": {
                "event_id": rising_pred.event_id,
                "label": "Rising Threat",
                "subtitle": "Baseline misses risk spike; OrbitGuard warns MANOEUVRE.",
                "cdm_count_pre48h": rising_pred.cdm_count_used,
                "last_risk_log10": round(rising_pred.last_risk, 3),
                "actual_final_risk_log10": round(targets_map.get(rising_pred.event_id, rising_pred.last_risk), 3),
                "p_high": round(rising_pred.manoeuvre_probability, 4),
                "stability_passed": rising_passed,
                "stability_total": 5,
            },
            "harmless_pass": {
                "event_id": harmless_pred.event_id,
                "label": "Harmless Pass",
                "subtitle": "Uncertainty shrinks cleanly; both conserve fuel.",
                "cdm_count_pre48h": harmless_pred.cdm_count_used,
                "last_risk_log10": round(harmless_pred.last_risk, 3),
                "actual_final_risk_log10": round(targets_map.get(harmless_pred.event_id, harmless_pred.last_risk), 3),
                "p_high": round(harmless_pred.manoeuvre_probability, 4),
                "stability_passed": harmless_passed,
                "stability_total": 5,
            },
            "uncertain_fragile": {
                "event_id": fragile_pred.event_id,
                "label": "Uncertain / Fragile",
                "subtitle": f"Stability {fragile_passed}/5 ({fragile_status}); escalated for human review.",
                "cdm_count_pre48h": fragile_pred.cdm_count_used,
                "last_risk_log10": round(fragile_pred.last_risk, 3),
                "actual_final_risk_log10": round(targets_map.get(fragile_pred.event_id, fragile_pred.last_risk), 3),
                "p_high": round(fragile_pred.manoeuvre_probability, 4),
                "stability_passed": fragile_passed,
                "stability_total": 5,
            },
        },
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
    return config


if __name__ == "__main__":
    result = pick_demo_events()
    print(json.dumps(result["scenes"], indent=2))
