"""Bounded, deterministic degradation experiments on the untouched held-out events."""

from collections import Counter

import numpy as np
import pandas as pd

from ml.data import SEED
from ml.evaluation import classification, interval_metrics, regression
from ml.features import CRITICAL, RISK, TIME, InsufficientHistory, extract_features
from ml.inference import forecast_frame, quality_warnings

SCENARIOS = {
    "random_cdm_removal": "Keep a random 60% of eligible messages, rounded up.",
    "latest_cdm_removed": "Discard the most recent eligible message.",
    "critical_features_missing": "Remove miss distance, speed and both radial position uncertainties.",
    "controlled_noise": "Add 0.15 dex risk noise and 5% multiplicative measurement noise.",
    "single_message": "Keep only the most recent eligible message.",
    "stale_history": "Remove messages in the first 24 hours before the prediction cutoff.",
}


def degraded(rows: pd.DataFrame, scenario: str, cutoff_hours: int,
             rng: np.random.Generator) -> pd.DataFrame:
    if scenario == "random_cdm_removal":
        positions = rng.choice(len(rows), int(np.ceil(.6 * len(rows))), replace=False)
        return rows.iloc[np.sort(positions)]
    if scenario == "latest_cdm_removed":
        return rows.iloc[:-1]
    if scenario == "critical_features_missing":
        return rows.assign(**{column: np.nan for column in CRITICAL})
    if scenario == "controlled_noise":
        result = rows.copy()
        result[RISK] = np.minimum(result[RISK] + rng.normal(0, .15, len(rows)), 0)
        for column in CRITICAL:
            result[column] = result[column] * np.exp(rng.normal(0, .05, len(rows)))
        return result
    if scenario == "single_message":
        return rows.iloc[-1:]
    if scenario == "stale_history":
        return rows.loc[rows[TIME].gt((cutoff_hours + 24) / 24)]
    raise ValueError(f"Unknown stress scenario {scenario}")


def measurements(model: dict, features: dict, outcomes: dict) -> dict:
    if not features:
        return {"events": 0}
    frame = pd.DataFrame.from_dict(features, orient="index", dtype=float)
    result = forecast_frame(model, frame)
    y = np.array([outcomes[key]["dangerous"] for key in frame.index])
    final = np.array([outcomes[key]["final_risk_log10"] for key in frame.index])
    warnings = []
    for index, event_id in enumerate(frame.index):
        warnings.append(quality_warnings(model, features[event_id], result.score[index],
                                         result.lower[index], result.upper[index],
                                         result.estimates["direct"][index],
                                         result.estimates["residual"][index]))
    return {
        "events": len(frame),
        "classification": classification(y, result.score, result.score >= model["decision_threshold"], result.score),
        "regression": regression(final, result.estimates[model["risk_model"]], model["risk_threshold"]),
        "interval": interval_metrics(final, result.lower, result.upper, model["coverage"]),
        "human_review_events": sum(bool(item) for item in warnings),
        "warning_counts": dict(Counter(code for item in warnings for code in item)),
    }


def stress_benchmark(model: dict, catalog: dict, outcomes: dict) -> dict:
    cutoff = model["horizon_hours"]
    rng = np.random.default_rng(SEED + cutoff)
    high = [key for key in catalog if outcomes[key]["dangerous"]]
    low = [key for key in catalog if not outcomes[key]["dangerous"]]
    sample = high + rng.choice(low, min(260, len(low)), replace=False).tolist()
    clean = {}
    histories = {}
    for key in sample:
        try:
            event = extract_features(catalog[key], cutoff, model["risk_threshold"])
        except InsufficientHistory:
            continue
        clean[key] = event.values
        histories[key] = event.rows
    cases = {}
    for scenario, description in SCENARIOS.items():
        perturbed = {}
        for key, rows in histories.items():
            try:
                history = degraded(rows, scenario, cutoff, rng)
                perturbed[key] = extract_features(history, cutoff, model["risk_threshold"]).values
            except InsufficientHistory:
                continue
        clean_matched = {key: clean[key] for key in perturbed}
        cases[scenario] = {"description": description, "unavailable_events": len(clean) - len(perturbed),
                           "clean_matched": measurements(model, clean_matched, outcomes),
                           "degraded": measurements(model, perturbed, outcomes)}
    return {
        "horizon_hours": cutoff,
        "sampling": "All held-out positives and up to 260 seeded sampled negatives, then horizon eligibility",
        "sampled_events_before_horizon_filter": len(sample),
        "clean": measurements(model, clean, outcomes),
        "scenarios": cases,
    }
