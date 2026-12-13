"""Seeded cutoff-safe scenario analysis for an existing advisory model."""

from dataclasses import dataclass

import numpy as np
import pandas as pd

from ml.evaluation import choose_threshold
from ml.features import RISK, InsufficientHistory, extract_features
from ml.inference import forecast_frame, lgbm_exceedance_probability, quality_warnings
from ml.stress import degraded

DEFAULT_SEED = 42
DEFAULT_RATIOS = (5., 10., 40.)
MIN_VALID_SCENARIOS = 3
DEFAULT_REVIEW_CUTOFF = 0.80
BORDERLINE_CUTOFF = 0.60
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


def compute_confidence_band(
    p_high: float,
    threshold: float,
    action: str,
    review_flag: bool,
) -> tuple[str, bool]:
    """Map calibrated probability & decision threshold to HIGH/MEDIUM/LOW and demote on review_flag."""
    if action == "MANOEUVRE":
        if p_high >= max(0.25, 3.0 * threshold):
            base_band = "HIGH"
        elif p_high >= threshold:
            base_band = "MEDIUM"
        else:
            base_band = "LOW"
    else:
        if p_high < min(0.015, 0.4 * threshold):
            base_band = "HIGH"
        elif p_high < threshold:
            base_band = "MEDIUM"
        else:
            base_band = "LOW"

    if review_flag and base_band in ("HIGH", "MEDIUM"):
        demoted = "MEDIUM" if base_band == "HIGH" else "LOW"
        return demoted, True
    return base_band, False


def canonical_stability_label(
    stability_score_val: float | None,
    review_flag: bool,
    review_cutoff: float = DEFAULT_REVIEW_CUTOFF,
) -> str:
    """Single source of truth for FIRM / BORDERLINE / FRAGILE stability classification."""
    if stability_score_val is None or stability_score_val < BORDERLINE_CUTOFF:
        return "FRAGILE"
    if stability_score_val < review_cutoff or review_flag:
        return "BORDERLINE"
    return "FIRM"


def assess(model: dict, event_id: str, rows: pd.DataFrame, rules: dict,
           seed: int = DEFAULT_SEED, ratios: tuple[float, ...] = DEFAULT_RATIOS,
           cost_ratio: float | None = None) -> dict:
    horizon = model["horizon_hours"]
    initial, all_scenarios = scenario_features(rows, horizon, model["risk_threshold"], seed)
    features = [initial, *(scenario.features for scenario in all_scenarios if scenario.features is not None)]
    forecasts = forecast_frame(model, pd.DataFrame(features))
    threshold = float(1.0 / (1.0 + cost_ratio)) if cost_ratio is not None else float(model["decision_threshold"])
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

    # Honest Cross-Model Agreement Check (LightGBM floor-clipped regressor + validation residual CDF)
    lgbm_pred = float(forecasts.estimates[model["risk_model"]][0])
    lgbm_upper = float(forecasts.upper[0])
    lgbm_p_high = float(lgbm_exceedance_probability(model, np.array([lgbm_pred]), float(model["risk_threshold"]))[0])
    lgbm_selected = bool(lgbm_p_high >= threshold)
    lgbm_contradicts_ci = bool(original and lgbm_upper < float(model["risk_threshold"]))
    lgbm_disagrees = bool((lgbm_selected != original) or lgbm_contradicts_ci)
    valid_decisions.append((not original) if lgbm_disagrees else original)
    observation.append({
        "scenario_name": "cross_model_lgbm_agreement",
        "description": "Compare primary calibrated XGBoost action against LightGBM residual exceedance P(r >= -6) >= 1/(1+R).",
        "status": "valid",
        "removed_cdms": 0,
        "original_recommendation": recommendation(original),
        "scenario_recommendation": recommendation(lgbm_selected),
        "original_dangerous_event_probability": original_probability,
        "scenario_dangerous_event_probability": lgbm_p_high,
        "probability_change": lgbm_p_high - original_probability,
        "decision_flip": lgbm_disagrees,
        "data_quality_warnings": ["MODEL_DISAGREEMENT"] if lgbm_disagrees else [],
    })
    cross_model_agreement = {
        "agrees": not lgbm_disagrees,
        "xgb_action": recommendation(original),
        "lgbm_action": recommendation(lgbm_selected),
        "lgbm_p_high_risk": lgbm_p_high,
        "lgbm_predicted_log10": lgbm_pred,
        "lgbm_upper_90_log10": lgbm_upper,
        "threshold_used": threshold,
        "contradicts_upper_ci": lgbm_contradicts_ci,
        "note": (
            "XGBoost and floor-clipped LightGBM agree at the active Bayes threshold."
            if not lgbm_disagrees
            else "XGBoost MANOEUVRE contradicts LightGBM upper 90% CI (< -6.0)."
            if lgbm_contradicts_ci
            else f"XGBoost ({recommendation(original)}) disagrees with LightGBM exceedance ({recommendation(lgbm_selected)})."
        ),
    }

    original_warnings = warnings_at(0)
    if lgbm_disagrees and "MODEL_DISAGREEMENT" not in original_warnings:
        original_warnings.append("MODEL_DISAGREEMENT")

    effective_rules = {
        **rules,
        "agreement_threshold": min(float(rules.get("agreement_threshold", DEFAULT_REVIEW_CUTOFF)), DEFAULT_REVIEW_CUTOFF)
        if float(rules.get("agreement_threshold", DEFAULT_REVIEW_CUTOFF)) >= 1.0
        else float(rules.get("agreement_threshold", DEFAULT_REVIEW_CUTOFF)),
    }
    review_cutoff = float(effective_rules["agreement_threshold"])
    agreement = stability_score(original, valid_decisions)
    reasons = review_reasons(agreement, original_warnings, float(forecasts.upper[0] - forecasts.lower[0]), effective_rules)
    if lgbm_disagrees and "MODEL_DISAGREEMENT" not in reasons:
        reasons.append("MODEL_DISAGREEMENT")

    kept_count = int(sum(decision == original for decision in valid_decisions))
    total_scenarios = int(len(valid_decisions))
    insufficient_history = agreement is None
    review_flag = bool(reasons)
    stability_label = canonical_stability_label(agreement, review_flag, review_cutoff)
    confidence_band, confidence_demoted = compute_confidence_band(
        original_probability, threshold, recommendation(original), review_flag
    )
    if insufficient_history:
        summary_text = "Insufficient distinct pre-48h perturbations (<3 valid checks); escalated as FRAGILE."
    elif stability_label == "FIRM":
        summary_text = f"{kept_count}/{total_scenarios} checks held (including LightGBM cross-model agreement); decision is FIRM."
    elif stability_label == "BORDERLINE":
        summary_text = f"{kept_count}/{total_scenarios} checks held; human review flagged ({', '.join(reasons)})."
    else:
        summary_text = f"Only {kept_count}/{total_scenarios} checks held under stress tests; FRAGILE — human review required."

    cost_sensitivity = []
    for ratio in dict.fromkeys(ratios):
        alternate = float(1.0 / (1.0 + ratio)) if float(ratio) > 0 else float(threshold)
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
        "observation_stability": agreement, "valid_scenarios": total_scenarios,
        "agreeing_scenarios": kept_count,
        "kept_count": kept_count, "total_scenarios": total_scenarios,
        "stability_label": stability_label,
        "review_cutoff": review_cutoff,
        "insufficient_history": insufficient_history,
        "review_flag": review_flag,
        "confidence_band": confidence_band,
        "confidence_demoted": confidence_demoted,
        "summary_text": summary_text,
        "cross_model_agreement": cross_model_agreement,
        "minimum_valid_scenarios": MIN_VALID_SCENARIOS, "review_rules": effective_rules,
        "human_review_required": review_flag, "review_reasons": reasons,
        "data_quality_warnings": original_warnings,
        "observation_scenarios": observation,
        "scenarios": observation,
        "cost_policy_scenarios": cost_sensitivity,
    }
