"""Seeded cutoff-safe scenario analysis for an existing advisory model."""

from dataclasses import dataclass

import numpy as np
import pandas as pd

from ml.evaluation import choose_threshold
from ml.features import RISK, InsufficientHistory, extract_features
from ml.inference import forecast_frame, quality_warnings
from ml.stress import degraded

DEFAULT_SEED = 42
DEFAULT_RATIOS = (5., 10., 40.)
MIN_VALID_SCENARIOS = 3
NONCRITICAL = ("c_object_type", "t_rcs_estimate", "c_rcs_estimate", "t_obs_used", "c_obs_used")
QUALITY_CODES = frozenset({
    "SPARSE_HISTORY", "STALE_RISK", "MISSING_RISK", "MISSING_CRITICAL_FEATURES",
    "ABNORMAL_MEASUREMENTS", "OUT_OF_DISTRIBUTION", "CALIBRATION_INSUFFICIENT",
})
REVIEW_WARNINGS = {
    "DECISION_UNSTABLE": "Agreement across valid observation scenarios is below the review threshold.",
    "STABILITY_INSUFFICIENT_SCENARIOS": "Fewer than three distinct eligible observation scenarios produced a prediction.",
    "STABILITY_LOW_DATA_QUALITY": "The original history has at least one significant data-quality warning.",
    "STABILITY_EXCESSIVE_UNCERTAINTY": "The original risk interval exceeds the Lab's review width.",
    "SCENARIO_NO_USABLE_CDM": "The intervention left no usable risk sample before the cutoff.",
}
SCENARIOS = {
    "latest_cdm_removed": "Remove the latest eligible CDM.",
    "random_cdm_removal_1": "Keep about 60% of eligible CDMs with seeded sampling.",
    "random_cdm_removal_2": "Repeat the subsampling with a separate reproducible random stream.",
    "noncritical_features_missing": "Mask object type, radar cross section estimates and observation counts.",
    "synthetic_risk_perturbation": "Add independent uniform log10 risk jitter within ±0.3 dex and cap at log10 risk zero.",
    "stale_history": "Exclude eligible CDMs within 24 hours of the cutoff.",
}


@dataclass
class Scenario:
    name: str
    status: str
    removed_cdms: int
    features: dict[str, float] | None = None


def scenario_features(rows: pd.DataFrame, horizon: int, risk_threshold: float,
                      seed: int = DEFAULT_SEED) -> tuple[dict[str, float], list[Scenario]]:
    original = extract_features(rows, horizon, risk_threshold)
    clean = original.rows.reset_index(drop=True)
    seen = [clean]
    scenarios = []
    for index, name in enumerate(SCENARIOS):
        rng = np.random.default_rng(np.random.SeedSequence([seed, index]))
        if name.startswith("random_cdm_removal"):
            perturbed = degraded(clean, "random_cdm_removal", horizon, rng)
            if len(clean) == 2:
                perturbed = clean.iloc[[int(rng.integers(2))]]
        elif name == "noncritical_features_missing":
            mask = {column: None if column == "c_object_type" else np.nan for column in NONCRITICAL
                    if clean[column].notna().any()}
            perturbed = clean.assign(**mask)
        elif name == "synthetic_risk_perturbation":
            risk = clean[RISK].where(clean[RISK].le(0))
            perturbed = clean.assign(risk=np.minimum(risk + rng.uniform(-.3, .3, len(clean)), 0.))
        else:
            perturbed = degraded(clean, name, horizon, rng)
        removed = len(clean) - len(perturbed)
        try:
            event = extract_features(perturbed, horizon, risk_threshold)
        except InsufficientHistory:
            scenarios.append(Scenario(name, "insufficient_history", removed))
            continue
        canonical = event.rows.reset_index(drop=True)
        if any(canonical.equals(previous) for previous in seen):
            status = "unchanged" if canonical.equals(clean) else "duplicate"
            scenarios.append(Scenario(name, status, removed))
            continue
        seen.append(canonical)
        scenarios.append(Scenario(name, "valid", removed, event.values))
    return original.values, scenarios


def stability_score(original: bool, decisions: list[bool]) -> float | None:
    if len(decisions) < MIN_VALID_SCENARIOS:
        return None
    return sum(decision == original for decision in decisions) / len(decisions)


def review_reasons(score: float | None, warnings: list[str], width: float, rules: dict) -> list[str]:
    reasons = []
    if score is None:
        reasons.append("STABILITY_INSUFFICIENT_SCENARIOS")
    elif score < rules["agreement_threshold"]:
        reasons.append("DECISION_UNSTABLE")
    if QUALITY_CODES.intersection(warnings):
        reasons.append("STABILITY_LOW_DATA_QUALITY")
    if width > rules["width_threshold_log10"]:
        reasons.append("STABILITY_EXCESSIVE_UNCERTAINTY")
    return reasons


def recommendation(flag: bool) -> str:
    return "MANOEUVRE" if flag else "NO_MANOEUVRE"


def assess(model: dict, event_id: str, rows: pd.DataFrame, rules: dict,
           seed: int = DEFAULT_SEED, ratios: tuple[float, ...] = DEFAULT_RATIOS) -> dict:
    horizon = model["horizon_hours"]
    initial, all_scenarios = scenario_features(rows, horizon, model["risk_threshold"], seed)
    features = [initial, *(scenario.features for scenario in all_scenarios if scenario.features is not None)]
    forecasts = forecast_frame(model, pd.DataFrame(features))
    threshold = model["decision_threshold"]
    probabilities = forecasts.score
    original_probability = float(probabilities[0])
    original = bool(original_probability >= threshold)

    def warnings_at(index: int) -> list[str]:
        return quality_warnings(model, features[index], probabilities[index],
                                forecasts.lower[index], forecasts.upper[index],
                                forecasts.estimates["direct"][index], forecasts.estimates["residual"][index])

    observation = []
    valid_decisions = []
    for scenario in all_scenarios:
        probability = decision = changed = None
        warnings = ["SCENARIO_NO_USABLE_CDM"] if scenario.status == "insufficient_history" else []
        if scenario.status == "valid":
            position = len(valid_decisions) + 1
            probability = float(probabilities[position])
            selected = probability >= threshold
            valid_decisions.append(selected)
            decision, changed = recommendation(selected), selected != original
            warnings = warnings_at(position)
        observation.append({
            "scenario_name": scenario.name, "description": SCENARIOS[scenario.name],
            "status": scenario.status, "removed_cdms": scenario.removed_cdms,
            "original_recommendation": recommendation(original), "scenario_recommendation": decision,
            "original_dangerous_event_probability": original_probability,
            "scenario_dangerous_event_probability": probability,
            "probability_change": None if probability is None else probability - original_probability,
            "decision_flip": changed, "data_quality_warnings": warnings,
        })

    original_warnings = warnings_at(0)
    agreement = stability_score(original, valid_decisions)
    reasons = review_reasons(agreement, original_warnings, float(forecasts.upper[0] - forecasts.lower[0]), rules)
    cost_sensitivity = []
    for ratio in dict.fromkeys(ratios):
        alternate = choose_threshold(model["validation_scores"], model["validation_labels"], ratio, 1.)
        alternate_action = original_probability >= alternate
        cost_sensitivity.append({
            "scenario_name": "validation_cost_ratio", "status": "valid",
            "miss_to_false_positive_cost_ratio": ratio, "decision_threshold": alternate,
            "original_recommendation": recommendation(original),
            "scenario_recommendation": recommendation(alternate_action),
            "original_dangerous_event_probability": original_probability,
            "scenario_dangerous_event_probability": original_probability,
            "probability_change": 0., "decision_flip": alternate_action != original,
            "data_quality_warnings": original_warnings,
        })
    return {
        "event_id": event_id, "horizon_hours": horizon, "model_version": model["version"],
        "seed": seed, "original_recommendation": recommendation(original),
        "original_dangerous_event_probability": original_probability,
        "observation_stability": agreement, "valid_scenarios": len(valid_decisions),
        "agreeing_scenarios": sum(decision == original for decision in valid_decisions),
        "minimum_valid_scenarios": MIN_VALID_SCENARIOS, "review_rules": rules,
        "human_review_required": bool(reasons), "review_reasons": reasons,
        "data_quality_warnings": original_warnings, "observation_scenarios": observation,
        "cost_policy_scenarios": cost_sensitivity,
    }
