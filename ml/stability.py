"""Decision Stability Lab: 5 pitch-aligned perturbation & cross-model consistency checks."""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd

from ml.config import CUTOFF_DAYS
from ml.data_loader import truncate_at_cutoff
from ml.predict import ConjunctionPredictor, EventPrediction, decide_action


@dataclass(frozen=True)
class StabilityCheck:
    """Outcome of a single perturbation stress test on an event's decision."""

    name: str
    perturbed_probability: float
    perturbed_decision: str
    flipped: bool
    detail: str
    delta_probability: float = 0.0


@dataclass(frozen=True)
class StabilityReport:
    """Overall Decision Stability Lab verdict for a conjunction event."""

    status: str  # "FIRM" | "BORDERLINE" | "FRAGILE"
    score: float
    flipped_any: bool
    checks: list[StabilityCheck]
    summary: str


def _drop_cdms_check(
    predictor: ConjunctionPredictor,
    ordered: pd.DataFrame,
    drop_n: int,
    label: str,
    base_decision: str,
    base_prob: float,
    threshold_override: float | None,
    cost_ratio: float | None,
) -> StabilityCheck:
    """Drop the latest `drop_n` pre-48h CDMs and evaluate whether XGBoost decision flips."""
    required = drop_n + 1
    if len(ordered) < required:
        return StabilityCheck(
            name=label,
            perturbed_probability=base_prob,
            perturbed_decision=base_decision,
            flipped=False,
            detail=f"Only {len(ordered)} pre-48h CDM(s) available; drop-{drop_n} skipped.",
            delta_probability=0.0,
        )

    dropped_df = ordered.iloc[:-drop_n].copy()
    drop_pred = predictor.predict_events(
        dropped_df,
        threshold_override=threshold_override,
        cost_ratio=cost_ratio,
        compute_drivers=False,
    )[0]
    flipped = drop_pred.decision != base_decision
    oldest_dropped_tca = float(ordered.iloc[-drop_n]["time_to_tca"])
    delta_prob = round(drop_pred.manoeuvre_probability - base_prob, 4)
    return StabilityCheck(
        name=label,
        perturbed_probability=drop_pred.manoeuvre_probability,
        perturbed_decision=drop_pred.decision,
        flipped=flipped,
        detail=(
            f"Dropped {drop_n} CDM(s) since T-{oldest_dropped_tca:.2f}d; "
            f"probability shifted {base_prob:.2%} -> {drop_pred.manoeuvre_probability:.2%}."
        ),
        delta_probability=delta_prob,
    )


def evaluate_event_stability(
    predictor: ConjunctionPredictor,
    event_df: pd.DataFrame,
    threshold_override: float | None = None,
    cost_ratio: float | None = None,
) -> StabilityReport:
    """Run all 5 Decision Stability Lab scenarios from the OrbitGuard pitch spec.

    Scenarios:
      1. Drop Latest Pre-48h CDM
      2. Drop Latest Two CDMs (Stale)
      3. High-Risk Threshold -5.5 (calibrated exceedance probability vs Bayes cutoff)
      4. High-Risk Threshold -6.5 (calibrated exceedance probability vs Bayes cutoff)
      5. LightGBM Regressor Alone (calibrated LightGBM probability vs Bayes cutoff)
    """
    pre_df, _ = truncate_at_cutoff(event_df, cutoff_days=CUTOFF_DAYS)
    if pre_df.empty:
        raise ValueError("Cannot evaluate stability without pre-cutoff CDMs (time_to_tca >= 2.0).")

    ordered = pre_df.sort_values("time_to_tca", ascending=False).reset_index(drop=True)
    base_pred = predictor.predict_events(
        ordered,
        threshold_override=threshold_override,
        cost_ratio=cost_ratio,
        compute_drivers=False,
    )[0]
    base_decision = base_pred.decision
    base_prob = base_pred.manoeuvre_probability
    active_threshold = base_pred.decision_threshold
    pred_log10 = base_pred.predicted_final_log10_risk

    # 1 & 2: CDM dropout stress tests
    drop_1 = _drop_cdms_check(
        predictor,
        ordered,
        drop_n=1,
        label="1. Drop Latest Pre-48h CDM",
        base_decision=base_decision,
        base_prob=base_prob,
        threshold_override=threshold_override,
        cost_ratio=cost_ratio,
    )
    drop_2 = _drop_cdms_check(
        predictor,
        ordered,
        drop_n=2,
        label="2. Drop Latest Two CDMs (Stale)",
        base_decision=base_decision,
        base_prob=base_prob,
        threshold_override=threshold_override,
        cost_ratio=cost_ratio,
    )

    # 3 & 4: Calibrated threshold perturbations (-5.5 stricter, -6.5 looser) vs Base
    p55 = base_pred.prob_threshold_55
    strict_dec = decide_action(p55, active_threshold)
    strict_check = StabilityCheck(
        name="3. High-Risk Threshold -5.5",
        perturbed_probability=p55,
        perturbed_decision=strict_dec,
        flipped=strict_dec != base_decision,
        detail=(
            f"Calibrated P(risk >= -5.5) = {p55:.2%} vs {active_threshold:.2%} cutoff "
            f"-> {strict_dec}."
        ),
        delta_probability=round(p55 - base_prob, 4),
    )

    p65 = base_pred.prob_threshold_65
    loose_dec = decide_action(p65, active_threshold)
    loose_check = StabilityCheck(
        name="4. High-Risk Threshold -6.5",
        perturbed_probability=p65,
        perturbed_decision=loose_dec,
        flipped=loose_dec != base_decision,
        detail=(
            f"Calibrated P(risk >= -6.5) = {p65:.2%} vs {active_threshold:.2%} cutoff "
            f"-> {loose_dec}."
        ),
        delta_probability=round(p65 - base_prob, 4),
    )

    # 5: Calibrated LightGBM regressor alone vs XGBoost calibrated Bayes call
    plgb = base_pred.lgbm_probability
    lgb_dec = decide_action(plgb, active_threshold)
    disagreement_check = StabilityCheck(
        name="5. LightGBM Regressor Alone",
        perturbed_probability=plgb,
        perturbed_decision=lgb_dec,
        flipped=lgb_dec != base_decision,
        detail=(
            f"LightGBM forecast ({pred_log10:.2f} -> P={plgb:.2%} -> {lgb_dec}) "
            f"vs Base ({base_prob:.2%})."
        ),
        delta_probability=round(plgb - base_prob, 4),
    )

    checks = [drop_1, drop_2, strict_check, loose_check, disagreement_check]
    cdm_flips = int(drop_1.flipped) + int(drop_2.flipped)
    secondary_flips = (
        int(strict_check.flipped)
        + int(loose_check.flipped)
        + int(disagreement_check.flipped)
    )
    total_flips = cdm_flips + secondary_flips
    flipped_any = total_flips > 0

    if cdm_flips > 0 or total_flips >= 2:
        status = "FRAGILE"
    elif total_flips == 1:
        status = "BORDERLINE"
    else:
        status = "FIRM"

    score = max(0.0, round(1.0 - (cdm_flips * 0.25) - (secondary_flips * 0.15), 2))
    if status == "FIRM":
        summary = (
            "All 5 scenarios held: CDM dropouts, -5.5/-6.5 thresholds, and "
            "LightGBM/XGBoost agree."
        )
    elif status == "BORDERLINE":
        summary = (
            "Stable under CDM dropout, with 1 sensitivity flag across threshold or "
            "model checks."
        )
    else:
        summary = f"Fragile call: {total_flips} of 5 Stability Lab checks flipped or disagreed."

    return StabilityReport(
        status=status,
        score=score,
        flipped_any=flipped_any,
        checks=checks,
        summary=summary,
    )


@dataclass(frozen=True)
class BatchDropProbabilities:
    """Batched drop-1 and drop-2 pre-48h probabilities cached for rapid O(1) stability lookup."""

    drop1_probs: dict[str, float]
    drop2_probs: dict[str, float]


def precompute_drop_probabilities(
    predictor: ConjunctionPredictor,
    raw_df: pd.DataFrame,
) -> BatchDropProbabilities:
    """Run vectorized drop-1 and drop-2 CDM sweeps once so /api/events stays O(N)."""
    pre_df, _ = truncate_at_cutoff(raw_df, cutoff_days=CUTOFF_DAYS)
    if pre_df.empty:
        return BatchDropProbabilities(drop1_probs={}, drop2_probs={})

    sorted_pre = pre_df.sort_values(
        ["event_id", "time_to_tca"],
        ascending=[True, False],
        kind="mergesort",
    ).reset_index(drop=True)
    pos_in_group = sorted_pre.groupby("event_id", sort=False).cumcount()
    group_sizes = sorted_pre.groupby("event_id", sort=False)["event_id"].transform("size")
    remain_from_end = group_sizes - 1 - pos_in_group

    drop1_df = sorted_pre.loc[remain_from_end >= 1].reset_index(drop=True)
    drop2_df = sorted_pre.loc[remain_from_end >= 2].reset_index(drop=True)

    drop1_probs: dict[str, float] = {}
    if not drop1_df.empty:
        for pred in predictor.predict_events(drop1_df, compute_drivers=False):
            drop1_probs[pred.event_id] = pred.manoeuvre_probability

    drop2_probs: dict[str, float] = {}
    if not drop2_df.empty:
        for pred in predictor.predict_events(drop2_df, compute_drivers=False):
            drop2_probs[pred.event_id] = pred.manoeuvre_probability

    return BatchDropProbabilities(drop1_probs=drop1_probs, drop2_probs=drop2_probs)


def evaluate_cached_stability(
    pred: EventPrediction,
    drop_cache: BatchDropProbabilities,
    threshold: float,
) -> tuple[str, float, int]:
    """Compute 5-scenario stability (status, score, passed_count) from cached probabilities."""
    base_decision = decide_action(pred.manoeuvre_probability, threshold)

    drop1_prob = drop_cache.drop1_probs.get(pred.event_id)
    drop1_flipped = (
        False
        if drop1_prob is None
        else (decide_action(drop1_prob, threshold) != base_decision)
    )

    drop2_prob = drop_cache.drop2_probs.get(pred.event_id)
    drop2_flipped = (
        False
        if drop2_prob is None
        else (decide_action(drop2_prob, threshold) != base_decision)
    )

    strict_flipped = decide_action(pred.prob_threshold_55, threshold) != base_decision
    loose_flipped = decide_action(pred.prob_threshold_65, threshold) != base_decision
    disagreement_flipped = decide_action(pred.lgbm_probability, threshold) != base_decision

    cdm_flips = int(drop1_flipped) + int(drop2_flipped)
    secondary_flips = int(strict_flipped) + int(loose_flipped) + int(disagreement_flipped)
    total_flips = cdm_flips + secondary_flips

    if cdm_flips > 0 or total_flips >= 2:
        status = "FRAGILE"
    elif total_flips == 1:
        status = "BORDERLINE"
    else:
        status = "FIRM"

    score = max(0.0, round(1.0 - (cdm_flips * 0.25) - (secondary_flips * 0.15), 2))
    passed_count = 5 - total_flips
    return status, score, passed_count
