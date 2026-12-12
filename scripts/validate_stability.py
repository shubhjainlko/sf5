"""Development-only validation of the active 48h Stability Lab on ESA histories."""

import argparse
from collections import Counter
from pathlib import Path
from time import perf_counter
from unittest.mock import patch

import joblib
import numpy as np
import pandas as pd
from threadpoolctl import threadpool_limits

from app.model_release import load_classifier_release
from ml import features, stability
from ml.data import load_training, make_labels
from ml.evaluation import wilson
from ml.stability_eval import ScenarioBank, agreements, bank_outputs, review_flags
from ml.training import write_json

ROOT = Path(__file__).resolve().parents[1]
METRICS = ROOT / "artifacts/metrics"
SEED = 4207
BOOTSTRAPS = 1000


def intervals(values):
    return {name: np.quantile(sample, [.025, .975]).tolist() if sample else None for name, sample in values.items()}


def flag_summary(flags, errors, misses):
    flagged_count = int(flags.sum())
    missed_count = int(misses.sum())
    flagged_misses = int((flags & misses).sum())
    error_in_flags = int((errors & flags).sum())
    error_without_flags = int((errors & ~flags).sum())
    remaining = len(flags) - flagged_count
    return {"flagged_events": flagged_count, "workload": flagged_count / len(flags),
            "flagged_errors": error_in_flags, "unflagged_errors": error_without_flags,
            "flagged_error_rate": error_in_flags / flagged_count if flagged_count else None,
            "unflagged_error_rate": error_without_flags / remaining if remaining else None,
            "errors_flagged_fraction": error_in_flags / int(errors.sum()) if errors.any() else None,
            "dangerous_misses_flagged": flagged_misses, "dangerous_misses_unflagged": missed_count - flagged_misses,
            "dangerous_miss_detection_rate": flagged_misses / missed_count if missed_count else None,
            "dangerous_miss_detection_wilson_95_ci": wilson(flagged_misses, missed_count)}


def uncertainty(y, flips, valid, absolute_delta, errors, flags):
    rng = np.random.default_rng(SEED)
    positive, negative = np.flatnonzero(y), np.flatnonzero(~y)
    boot = {"scenario_flip_rate": [], "mean_absolute_probability_change": [], "event_with_any_flip_rate": []}
    boot.update({f"{name}_error_rate_difference": [] for name in flags})
    for _ in range(BOOTSTRAPS):
        draw = np.r_[rng.choice(positive, len(positive)), rng.choice(negative, len(negative))]
        count = valid[draw].sum()
        boot["scenario_flip_rate"].append(float(flips[draw].sum() / count))
        boot["mean_absolute_probability_change"].append(float(np.nansum(absolute_delta[draw]) / count))
        boot["event_with_any_flip_rate"].append(float(flips[draw].any(axis=1).mean()))
        for name, flag in flags.items():
            group = flag[draw]
            if group.any() and (~group).any():
                boot[f"{name}_error_rate_difference"].append(float(errors[draw][group].mean() - errors[draw][~group].mean()))
    return intervals(boot)


def inspect_constraints(rows, model, rules):
    attempts = []

    def capture(frame, *args):
        attempts.append(frame.copy())
        return features.extract_features(frame, *args)

    with patch.object(stability, "extract_features", side_effect=capture):
        stability.scenario_features(rows, 48, model["risk_threshold"])
    assert len(attempts) == 1 + len(stability.SCENARIOS)
    clean = features.eligible_rows(rows, 48).reset_index(drop=True)
    for name, altered in zip(stability.SCENARIOS, attempts[1:]):
        assert (altered.time_to_tca >= 2).all()
        assert altered.index.isin(clean.index).all()
        original = clean.loc[altered.index]
        if name == "synthetic_risk_perturbation":
            observed = altered.risk.dropna()
            assert observed.le(0).all() and np.isfinite(observed).all()
            assert np.all(np.abs(observed - original.risk.loc[observed.index]) <= .3 + 1e-12)
            pd.testing.assert_frame_equal(altered.drop(columns="risk"), original.drop(columns="risk"))
        elif name == "noncritical_features_missing":
            pd.testing.assert_frame_equal(altered.drop(columns=list(stability.NONCRITICAL)),
                                          original.drop(columns=list(stability.NONCRITICAL)))
        else:
            pd.testing.assert_frame_equal(altered, original)
    first = stability.assess(model, "development-fixture", rows, rules, ratios=())
    assert first == stability.assess(model, "development-fixture", rows, rules, ratios=())
    return first


def run() -> dict:
    started = perf_counter()
    p1 = pd.read_json(METRICS / "split_manifest.json", typ="series")["partitions"]
    p2 = pd.read_json(METRICS / "phase2_split_manifest.json", typ="series")["partitions"]
    develop = set(p2["train"]) | set(p2["validation"])
    excluded = set(p1["test"]) | set(p2["outer"]) | set(p1["calibration"])
    assert len(develop) == 6269 and not develop.intersection(excluded)
    archive = ROOT / "data/raw/train_data.zip"
    history = load_training(archive)
    history = history.loc[history.event_id.isin(develop), ["event_id", *features.OBSERVATION_COLUMNS]]
    labels = make_labels(history, -6.)
    assert set(labels.index) == develop and int(labels.dangerous.sum()) == 169
    base_path = ROOT / "artifacts/models/orbitguard.joblib"
    base = joblib.load(base_path)["models"][48]
    model, _, _ = load_classifier_release(ROOT / "artifacts/releases/phase4d.json", base_path, base)
    frozen_rules = pd.read_json(METRICS / "stability_phase2.json", typ="series")
    assert frozen_rules["frozen_v1_replay"]["48"]["model_version"] == base["version"]
    rules = frozen_rules["review_rules"]["48"]

    records, statuses, fixtures = [], [], []
    positions = np.full((len(develop), 1 + len(stability.SCENARIOS)), -1, dtype=int)
    fixture_events = set(labels.groupby("dangerous").head(12).index)
    for index, (event, rows) in enumerate(history.groupby("event_id", sort=True)):
        initial, scenarios = stability.scenario_features(rows, 48, -6.)
        positions[index, 0] = len(records)
        records.append(initial)
        counts = []
        for offset, scenario in enumerate(scenarios, 1):
            counts.append(scenario.status)
            if scenario.status == "valid":
                positions[index, offset] = len(records)
                records.append(scenario.features)
        statuses.append(counts)
        if event in fixture_events:
            fixtures.append((index, rows.copy()))
    raw_matrix = pd.DataFrame(records, dtype=float)
    outputs = bank_outputs(model, ScenarioBank(raw_matrix, positions))
    y = labels.dangerous.to_numpy(bool)
    p, altered = outputs["probability"], outputs["perturbed"]
    threshold = model["decision_threshold"]
    decision = p >= threshold
    valid = np.isfinite(altered)
    flips = valid & ((altered >= threshold) != decision[:, None])
    absolute_delta = np.abs(altered - p[:, None])
    score = agreements(outputs, threshold)
    flags = {"instability_only": np.isfinite(score) & (score < rules["agreement_threshold"]),
             "any_lab_review": review_flags(outputs, score, rules["agreement_threshold"], rules["width_threshold_log10"])}
    errors, misses = y != decision, y & ~decision
    alternate_changes = 0
    for index, rows in fixtures:
        first = inspect_constraints(rows, model, rules)
        np.testing.assert_allclose(first["original_dangerous_event_probability"], p[index], atol=1e-12, rtol=0)
        assert first["human_review_required"] == bool(flags["any_lab_review"][index])
        expected_agreement = None if np.isnan(score[index]) else score[index]
        assert first["observation_stability"] == expected_agreement
        assert first["valid_scenarios"] == int(valid[index].sum())
        alternate = stability.assess(model, "development-fixture", rows, rules, seed=31, ratios=())
        assert alternate["original_dangerous_event_probability"] == first["original_dangerous_event_probability"]
        alternate_changes += alternate["observation_stability"] != first["observation_stability"]
    one = pd.DataFrame({"time_to_tca": [2.], "risk": [-10.]})
    sparse = stability.assess(model, "single-cdm", one, rules, ratios=())
    assert sparse["observation_stability"] is None
    rejected = [entry for entry in sparse["observation_scenarios"] if entry["status"] == "insufficient_history"]
    assert rejected and all(entry["scenario_dangerous_event_probability"] is None for entry in rejected)

    by_scenario = {name: {"statuses": dict(Counter(row[index] for row in statuses)),
                         "flips": int(flips[:, index].sum()),
                         "mean_absolute_probability_change": float(np.nanmean(absolute_delta[:, index]))}
                   for index, name in enumerate(stability.SCENARIOS)}
    return {"result_type": "Development replay of the final fitted classifier; these outcomes were available for model fitting",
            "model_version": model["version"], "decision_threshold": threshold, "review_rules": rules,
            "events": len(y), "dangerous_events": int(y.sum()), "false_negatives": int(misses.sum()),
            "false_positives": int((~y & decision).sum()),
            "valid_scenarios": int(valid.sum()), "attempted_scenarios": int(valid.size), "scenario_flips": int(flips.sum()),
            "scenario_flip_rate": float(flips.sum() / valid.sum()), "events_with_any_flip": int(flips.any(axis=1).sum()),
            "events_with_stability_score": int(np.isfinite(score).sum()), "mean_scored_agreement": float(np.nanmean(score)),
            "mean_absolute_probability_change": float(np.nanmean(absolute_delta)),
            "absolute_probability_change_p95": float(np.nanquantile(absolute_delta, .95)),
            "by_scenario": by_scenario, "flags": {name: flag_summary(flag, errors, misses) for name, flag in flags.items()},
            "paired_event_bootstrap_95_ci": uncertainty(y, flips, valid, absolute_delta, errors, flags),
            "bootstrap_resamples": BOOTSTRAPS, "seed": stability.DEFAULT_SEED,
            "verified_deterministic_and_score_parity_fixtures": len(fixtures), "different_seed_stability_changes": alternate_changes,
            "sparse_fixture_unscoreable_scenarios": [entry["scenario_name"] for entry in rejected],
            "locked_competition_label_reads": 0, "wall_seconds": perf_counter() - started}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=METRICS / "stability_phase4f.json")
    with threadpool_limits(limits=4):
        results = run()
    write_json(parser.parse_args().output, results)
    print(f"Validated {results['events']} development events and {results['valid_scenarios']} usable scenarios.")
