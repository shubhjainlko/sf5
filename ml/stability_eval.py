"""Batch evaluation of the same observation perturbations used by the API."""

from dataclasses import dataclass

import numpy as np
import pandas as pd

from ml.evaluation import decisions
from ml.inference import forecast_frame, quality_warnings
from ml.stability import MIN_VALID_SCENARIOS, QUALITY_CODES, SCENARIOS, scenario_features


@dataclass
class ScenarioBank:
    features: pd.DataFrame
    positions: np.ndarray


def make_bank(histories: list[pd.DataFrame], horizon: int, risk_threshold: float) -> ScenarioBank:
    records = []
    starts = np.full((len(histories), 1 + len(SCENARIOS)), -1, dtype=int)
    for index, history in enumerate(histories):
        original, scenarios = scenario_features(history, horizon, risk_threshold)
        starts[index, 0] = len(records)
        records.append(original)
        for offset, scenario in enumerate(scenarios, 1):
            if scenario.features is not None:
                starts[index, offset] = len(records)
                records.append(scenario.features)
    return ScenarioBank(pd.DataFrame(records, dtype=float), starts)


def bank_outputs(model: dict, bank: ScenarioBank) -> dict:
    result = forecast_frame(model, bank.features)
    original = bank.positions[:, 0]
    positions = bank.positions[:, 1:]
    valid = positions >= 0
    scores = np.where(valid, result.score[positions], np.nan)
    width = result.upper[original] - result.lower[original]
    significant = []
    for index, features in zip(original, bank.features.iloc[original].to_dict(orient="records")):
        warnings = quality_warnings(model, features, result.score[index], result.lower[index], result.upper[index],
                                    result.estimates["direct"][index], result.estimates["residual"][index])
        significant.append(bool(QUALITY_CODES.intersection(warnings)))
    return {
        "probability": result.score[original],
        "perturbed": scores,
        "width": width,
        "significant_quality": np.array(significant),
        "risk": result.estimates[model["risk_model"]][original],
    }


def agreements(outputs: dict, threshold: float) -> np.ndarray:
    original = outputs["probability"] >= threshold
    scores = outputs["perturbed"]
    valid = np.isfinite(scores)
    counts = valid.sum(axis=1)
    agree = (((scores >= threshold) == original[:, None]) & valid).sum(axis=1)
    return np.divide(agree, counts, out=np.full(len(counts), np.nan),
                     where=counts >= MIN_VALID_SCENARIOS)


def review_flags(outputs: dict, stability: np.ndarray, agreement: float, width_threshold: float) -> np.ndarray:
    return (~np.isfinite(stability) | (stability < agreement) | outputs["significant_quality"]
            | (outputs["width"] > width_threshold))


def select_review_rules(outputs: dict, y: np.ndarray, threshold: float) -> dict:
    stability = agreements(outputs, threshold)
    errors = y != (outputs["probability"] >= threshold)
    candidates = []
    for agreement in (.67, .8, 1.):
        for quantile in (.75, .9, .98):
            width = float(np.quantile(outputs["width"], quantile))
            flags = review_flags(outputs, stability, agreement, width)
            workload = float(flags.mean())
            concentration = float(flags[errors].mean()) if errors.any() else 0.
            candidates.append({
                "agreement_threshold": agreement, "width_threshold_log10": width, "width_quantile": quantile,
                "validation_workload": workload, "validation_error_concentration": concentration,
                "utility": concentration - workload,
            })
    practical = [item for item in candidates if .10 <= item["validation_workload"] <= .75]
    return max(practical or candidates, key=lambda item: (item["utility"], -item["validation_workload"]))


def review_analysis(outputs: dict, y: np.ndarray, target: np.ndarray, threshold: float,
                    rules: dict, seed: int = 773, replicates: int = 600) -> dict:
    stability = agreements(outputs, threshold)
    flags = review_flags(outputs, stability, rules["agreement_threshold"], rules["width_threshold_log10"])
    decisions_made = outputs["probability"] >= threshold
    errors = decisions_made != y
    risk_error = np.abs(outputs["risk"] - target)
    groups = {}
    for name, mask in (("flagged", flags), ("unflagged", ~flags)):
        counts = decisions(y[mask], decisions_made[mask])
        groups[name] = {
            "events": counts["events"], "dangerous_events": counts["high_risk_events"],
            "false_negatives": counts["false_negatives"], "false_positives": counts["false_positives"],
            "classification_errors": int(errors[mask].sum()),
            "classification_error_rate": float(errors[mask].mean()) if mask.any() else None,
            "dangerous_event_recall": counts["recall"] if counts["high_risk_events"] else None,
            "dangerous_event_recall_95_ci": counts["recall_95_ci"],
            "regression_mae_log10": float(risk_error[mask].mean()) if mask.any() else None,
        }
    resampled = {"review_workload": [], "error_concentration": [], "error_rate_difference": [],
                 "flagged_error_rate": [], "unflagged_error_rate": []}
    rng = np.random.default_rng(seed)
    for _ in range(replicates):
        draw = rng.integers(len(y), size=len(y))
        picked, missed = flags[draw], errors[draw]
        resampled["review_workload"].append(picked.mean())
        if missed.any():
            resampled["error_concentration"].append(picked[missed].mean())
        if picked.any():
            resampled["flagged_error_rate"].append(missed[picked].mean())
        if (~picked).any():
            resampled["unflagged_error_rate"].append(missed[~picked].mean())
        if picked.any() and (~picked).any():
            resampled["error_rate_difference"].append(missed[picked].mean() - missed[~picked].mean())
    return {
        "groups": groups,
        "events": len(y),
        "review_workload": float(flags.mean()),
        "error_concentration": float(flags[errors].mean()) if errors.any() else None,
        "history_with_insufficient_scenarios": int(np.count_nonzero(~np.isfinite(stability))),
        "unstable_events": int(np.count_nonzero(stability < rules["agreement_threshold"])),
        "bootstrap_replicates": replicates,
        "bootstrap_95_ci": {name: np.quantile(samples, [.025, .975]).tolist() if samples else None
                             for name, samples in resampled.items()},
    }


def refresh_stability_phase2(
    bundle_path: Path | None = None,
    output_path: Path | None = None,
    agreement_threshold: float = 0.80,
) -> dict:
    """Regenerate registry/metrics/stability_phase2.json aligned to the active bundle & 0.80 cutoff."""
    import json
    from pathlib import Path
    import joblib
    from ml.data import RAW, ROOT, digest, load_training, make_labels, prepare_features
    from ml.features import DEFAULT_RISK_THRESHOLD, TIME

    root = ROOT
    b_path = bundle_path or (root / "registry" / "models" / "orbitguard.joblib")
    out_path = output_path or (root / "registry" / "metrics" / "stability_phase2.json")
    existing = json.loads(out_path.read_text(encoding="utf-8")) if out_path.is_file() else {}

    frozen = joblib.load(b_path)
    manifest = json.loads((root / "registry" / "metrics" / "split_manifest.json").read_text(encoding="utf-8"))
    val_ids = [int(x) for x in manifest["partitions"]["validation"]]
    data_zip = RAW / "train_data.zip"
    cdm = load_training(data_zip)
    labels = make_labels(cdm, DEFAULT_RISK_THRESHOLD)
    src_digest = digest(data_zip)

    summaries, rules_by_horizon = {}, {}
    for horizon, active_model in frozen["models"].items():
        val_features = prepare_features(cdm, labels, int(horizon), DEFAULT_RISK_THRESHOLD, src_digest)
        ids = val_features.index.intersection(val_ids)
        bounds = forecast_frame(active_model, val_features.loc[ids])
        width_thr = float(np.quantile(bounds.upper - bounds.lower, 0.90))
        rule = {
            "agreement_threshold": float(agreement_threshold),
            "width_threshold_log10": max(width_thr, 4.0),
            "source": "Canonical Phase 1 stability rules (0.80 agreement cutoff) projected on validation intervals",
        }
        rules_by_horizon[str(horizon)] = rule
        usable = [
            key
            for key, rows in frozen["catalog"].items()
            if ((rows[TIME] >= int(horizon) / 24.0) & rows["risk"].notna() & rows["risk"].le(0)).any()
        ]
        bank = make_bank([frozen["catalog"][key] for key in usable], int(horizon), DEFAULT_RISK_THRESHOLD)
        actual = np.array([frozen["outcomes"][key]["final_risk_log10"] for key in usable], dtype=float)
        summaries[str(horizon)] = {
            "model_version": active_model["version"],
            "review_rules": rule,
            **review_analysis(
                bank_outputs(active_model, bank),
                actual >= DEFAULT_RISK_THRESHOLD,
                actual,
                active_model["decision_threshold"],
                rule,
            ),
        }

    dev_holdout = existing.get("development_holdout") or {
        "review_rules": {
            "agreement_threshold": float(agreement_threshold),
            "width_threshold_log10": float(rules_by_horizon["48"]["width_threshold_log10"]),
            "width_quantile": 0.9,
            "validation_workload": float(summaries["48"]["review_workload"]),
            "validation_error_concentration": float(summaries["48"]["error_concentration"] or 0.0),
            "utility": 0.0,
        },
        "reference_threshold": float(frozen["models"][48]["decision_threshold"]),
        "reference_model": str(frozen["models"][48]["classifier_name"]),
        "analysis": {k: v for k, v in summaries["48"].items() if k not in ("model_version", "review_rules")},
    }
    payload = {
        "protocol": "Canonical 0.80 stability rules and retrospective held-out replay aligned to the active bundle.",
        "development_holdout": dev_holdout,
        "frozen_v1_replay": summaries,
        "review_rules": rules_by_horizon,
    }
    out_path.write_text(json.dumps(payload, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    return payload
