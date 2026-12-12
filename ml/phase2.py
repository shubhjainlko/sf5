"""Development-only model selection and one independent event-level confirmation."""

from hashlib import sha256
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score
from sklearn.model_selection import train_test_split
from threadpoolctl import threadpool_limits

from ml.data import RAW, ROOT, digest, load_training, make_labels, prepare_features, save_joblib
from ml.evaluation import choose_threshold, classification, conformal_radius, decisions, interval_metrics, regression
from ml.features import DEFAULT_RISK_THRESHOLD, OBSERVATION_COLUMNS, TIME
from ml.inference import calibrated_scores, forecast_frame, logit, risk_estimates
from ml.stability_eval import agreements, bank_outputs, make_bank, review_analysis, select_review_rules
from ml.training import COVERAGE, calibrate, classifiers, regressor, write_json

SEED = 1729
THRESHOLD = DEFAULT_RISK_THRESHOLD
METRICS = ROOT / "artifacts" / "metrics"
V1 = ROOT / "artifacts" / "models" / "orbitguard.joblib"
REVIEW_PROJECTION = "Agreement selected on Phase 2 development validation; width percentile projected on Phase 1 validation covariates"
RANGES = {"floor_near": (-np.inf, -20), "intermediate": (-20, -8), "elevated_observed": (-8, np.inf)}


def partitions_v2(labels: pd.DataFrame, original: dict) -> dict:
    dev = np.array(sorted(set(original["train"]) | set(original["validation"])))
    available, outer = train_test_split(dev, test_size=.25, stratify=labels.loc[dev, "dangerous"],
                                       random_state=SEED)
    train, validation = train_test_split(available, test_size=.25, stratify=labels.loc[available, "dangerous"],
                                         random_state=SEED + 1)
    result = {"train": np.sort(train), "validation": np.sort(validation),
              "calibration": np.array(original["calibration"]), "outer": np.sort(outer)}
    all_events = np.concatenate(list(result.values()))
    assert len(all_events) == len(np.unique(all_events)) and not set(all_events).intersection(original["test"])
    return result


def risk_metrics(y: np.ndarray, estimate: np.ndarray) -> dict:
    result = regression(y, estimate, THRESHOLD)
    low = y < THRESHOLD
    result["low_risk_mae_log10"] = float(np.mean(np.abs(estimate[low] - y[low]))) if low.any() else None
    result["bias_log10"] = float(np.mean(estimate - y))
    tail = ~low
    result["high_risk_bias_log10"] = float(np.mean(estimate[tail] - y[tail])) if tail.any() else None
    result["by_final_risk"] = {}
    for name, lo, hi in (("floor_to_minus20", -np.inf, -20), ("minus20_to_minus8", -20, -8),
                         ("minus8_to_minus6", -8, THRESHOLD), ("dangerous", THRESHOLD, np.inf)):
        mask = (y >= lo) & (y < hi)
        if mask.any():
            difference = estimate[mask] - y[mask]
            result["by_final_risk"][name] = {
                "events": int(mask.sum()), "mae_log10": float(np.mean(np.abs(difference))),
                "rmse_log10": float(np.sqrt(np.mean(difference ** 2))), "bias_log10": float(difference.mean()),
            }
    return result


def regression_parts(model: dict, x: pd.DataFrame) -> dict:
    estimates = risk_estimates(model, x)
    baseline = estimates["latest_cdm"]
    estimates["tail_weighted_residual"] = np.minimum(baseline + model["weighted"].predict(x), 0.)
    estimates["absolute_loss_residual"] = np.minimum(baseline + model["robust"].predict(x), 0.)
    return estimates


def candidate_estimate(estimates: dict, recipe: dict) -> np.ndarray:
    candidate = estimates[recipe["expert"]]
    if recipe["blend"] is None:
        return candidate
    latest = estimates["latest_cdm"]
    weight = recipe["blend"]
    if recipe["gate"] is not None:
        # Use persistence around and above the gate, with a gradual two-dex transition below it.
        weight = weight * np.clip((recipe["gate"] - latest) / 2., 0., 1.)
    return latest + weight * (candidate - latest)


def fit_reference(frames: dict, targets: dict, y: dict) -> tuple[dict, dict]:
    x = frames
    weights = np.where(y["train"], min(20., np.sqrt((~y["train"]).sum() / y["train"].sum())), 1.)
    scores, models = {}, classifiers()
    for name, estimator in models.items():
        estimator.fit(x["train"], y["train"], model__sample_weight=weights)
        scores[name] = float(average_precision_score(y["validation"], estimator.predict_proba(x["validation"])[:, 1]))
    chosen = max(scores, key=scores.get)
    classifier = models[chosen]
    calibrator = calibrate(logit(classifier.predict_proba(x["calibration"])[:, 1]), y["calibration"])
    if calibrator is None:
        raise ValueError("Independent calibration has too few examples to fit a sigmoid")
    weights = np.where(y["train"], 6., 1.)
    delta = targets["train"] - x["train"]["risk_latest"].to_numpy()
    model = {
        "classifier": classifier, "classifier_name": chosen, "calibrator": calibrator,
        "direct": regressor().fit(x["train"], targets["train"], model__sample_weight=weights),
        "residual": regressor().fit(x["train"], delta, model__sample_weight=weights),
        "horizon_hours": 48, "risk_threshold": THRESHOLD, "coverage": COVERAGE,
        "features": list(x["train"].columns),
    }
    validation_estimates = risk_estimates(model, x["validation"])
    reg_comparison = {name: regression(targets["validation"], validation_estimates[name], THRESHOLD)
                      for name in ("direct", "residual")}
    model["risk_model"] = min(reg_comparison, key=lambda name: reg_comparison[name]["mae_log10"]
                              + reg_comparison[name]["high_risk_mae_log10"])
    calibration_estimate = risk_estimates(model, x["calibration"])[model["risk_model"]]
    model["conformal_radius"] = conformal_radius(targets["calibration"], calibration_estimate, COVERAGE)
    score, _ = calibrated_scores(model, x["validation"])
    model["decision_threshold"] = choose_threshold(score, y["validation"])
    model["quality_bounds"] = {}
    for name in ("risk_latest", "cdm_count", "cdm_risk_freshness_hours", "cdm_span_hours",
                 "miss_distance_latest", "relative_speed_latest", "t_sigma_r_latest", "c_sigma_r_latest"):
        bounds = x["train"][name].quantile([.005, .995]).to_numpy()
        if np.isfinite(bounds).all() and bounds[0] < bounds[1]:
            model["quality_bounds"][name] = bounds.tolist()
    return model, scores


def select_risk(model: dict, frames: dict, targets: dict, y: dict) -> tuple[dict, list[dict]]:
    train = frames["train"]
    latest = train["risk_latest"].to_numpy()
    delta = targets["train"] - latest
    weight = np.where(y["train"], 15., np.where(latest >= -8., 4., 1.))
    model["weighted"] = regressor().fit(train, delta, model__sample_weight=weight)
    robust = regressor()
    robust.named_steps["model"].set_params(objective="reg:absoluteerror")
    model["robust"] = robust.fit(train, delta, model__sample_weight=weight)
    estimates = regression_parts(model, frames["validation"])
    recipes = [{"expert": name, "blend": None, "gate": None} for name in estimates]
    for name in ("residual", "tail_weighted_residual", "absolute_loss_residual"):
        recipes.extend({"expert": name, "blend": blend, "gate": gate}
                       for blend in (.35, .7, 1.) for gate in (None, -7., -8., -10.)
                       if blend != 1. or gate is not None)
    results = [{"recipe": recipe, **risk_metrics(targets["validation"], candidate_estimate(estimates, recipe))}
               for recipe in recipes]
    reference = next(item for item in results if item["recipe"] ==
                     {"expert": model["risk_model"], "blend": None, "gate": None})
    feasible = [item for item in results if item["mae_log10"] <= reference["mae_log10"]
                and item["high_risk_mae_log10"] <= reference["high_risk_mae_log10"]]
    chosen = min(feasible, key=lambda item: item["mae_log10"] + item["high_risk_mae_log10"])
    return chosen["recipe"], results


def risk_groups(latest: np.ndarray) -> np.ndarray:
    return np.searchsorted([-20., -8.], latest, side="right")


def interval_inputs(model: dict, x: pd.DataFrame, estimates: dict, selected: np.ndarray) -> dict:
    latest = estimates["latest_cdm"]
    scale = 1. + np.maximum(np.abs(estimates["direct"] - estimates["residual"]), np.abs(selected - latest))
    tails = np.sort(np.column_stack([q.predict(x) for q in model["quantiles"]]), axis=1)
    return {"groups": risk_groups(latest), "scale": scale, "tails": np.minimum(tails, 0.), "estimate": selected}


def interval_specs(y: np.ndarray, inputs: dict) -> dict:
    estimate = inputs["estimate"]
    global_radius = conformal_radius(y, estimate, COVERAGE)
    radii = []
    for index in range(len(RANGES)):
        mask = inputs["groups"] == index
        radii.append(conformal_radius(y[mask], estimate[mask], COVERAGE) if mask.sum() >= 40 else global_radius)
    tails = inputs["tails"]
    outside = np.maximum(tails[:, 0] - y, y - tails[:, 1]).clip(min=0.)
    return {
        "global": global_radius,
        "observed_risk_stratified": radii,
        "locally_scaled": conformal_radius(y / inputs["scale"], estimate / inputs["scale"], COVERAGE),
        "conformalized_quantile_regression": conformal_radius(outside, np.zeros(len(outside)), COVERAGE),
    }


def interval_bounds(method: str, spec, inputs: dict) -> tuple[np.ndarray, np.ndarray]:
    if method == "conformalized_quantile_regression":
        endpoints = inputs["tails"]
        return endpoints[:, 0] - spec, np.minimum(endpoints[:, 1] + spec, 0.)
    radius = spec
    if method == "observed_risk_stratified":
        radius = np.asarray(spec)[inputs["groups"]]
    if method == "locally_scaled":
        radius = spec * inputs["scale"]
    selected = inputs["estimate"]
    return selected - radius, np.minimum(selected + radius, 0.)


def detailed_interval(target: np.ndarray, low: np.ndarray, high: np.ndarray, latest: np.ndarray) -> dict:
    result = interval_metrics(target, low, high, COVERAGE)
    group = risk_groups(latest)
    masks = {"final_dangerous": target >= THRESHOLD, "final_low": target < THRESHOLD}
    masks.update({name: group == i for i, name in enumerate(RANGES)})
    result["groups"] = {name: interval_metrics(target[mask], low[mask], high[mask], COVERAGE)
                        for name, mask in masks.items() if mask.any()}
    return result


def select_interval(model: dict, frames: dict, targets: dict, recipe: dict) -> tuple[str, dict, dict]:
    model["quantiles"] = []
    for level in (.05, .95):
        quantile = regressor()
        quantile.named_steps["model"].set_params(objective="reg:quantileerror", quantile_alpha=level, n_estimators=140)
        quantile.fit(frames["train"], targets["train"])
        model["quantiles"].append(quantile)
    pilot, choice = train_test_split(np.arange(len(targets["validation"])), test_size=.5,
                                    stratify=targets["validation"] >= THRESHOLD, random_state=SEED + 2)
    pilot_x, choice_x = frames["validation"].iloc[pilot], frames["validation"].iloc[choice]
    pilot_estimates = regression_parts(model, pilot_x)
    pilot_inputs = interval_inputs(model, pilot_x, pilot_estimates, candidate_estimate(pilot_estimates, recipe))
    pilot_specs = interval_specs(targets["validation"][pilot], pilot_inputs)
    choice_estimates = regression_parts(model, choice_x)
    validation = interval_inputs(model, choice_x, choice_estimates, candidate_estimate(choice_estimates, recipe))
    results = {name: detailed_interval(targets["validation"][choice], *interval_bounds(name, spec, validation),
                                       choice_estimates["latest_cdm"]) for name, spec in pilot_specs.items()}
    acceptable = [name for name, value in results.items() if value["empirical_coverage"] >= .88
                  and value["groups"]["final_dangerous"]["empirical_coverage"] >= .85
                  and value["groups"]["final_low"]["empirical_coverage"] >= .88]
    selected = min(acceptable, key=lambda name: results[name]["mean_width_log10"]) if acceptable else "global"
    calibrated_estimates = regression_parts(model, frames["calibration"])
    calibration = interval_inputs(model, frames["calibration"], calibrated_estimates,
                                  candidate_estimate(calibrated_estimates, recipe))
    specs = interval_specs(targets["calibration"], calibration)
    return selected, specs, results


def policy_rescues(features: pd.DataFrame, outputs: dict, reference_threshold: float) -> dict:
    latest = features["risk_latest"].to_numpy()
    elevated = latest >= THRESHOLD
    agreement = agreements(outputs, reference_threshold)
    near = latest >= THRESHOLD - 1.
    uncertain = outputs["significant_quality"] | ~np.isfinite(agreement) | (agreement < .8)
    uncertain |= (latest - outputs["width"] / 2 < THRESHOLD) & (latest + outputs["width"] / 2 >= THRESHOLD)
    return {
        "probability_only": np.zeros(len(features), dtype=bool),
        "persistence_override": elevated,
        "guarded_persistence": near & uncertain & (outputs["probability"] >= .05),
    }


def policy_curve(score: np.ndarray, rescue: np.ndarray, y: np.ndarray) -> list[dict]:
    order = np.flatnonzero(~rescue)
    order = order[np.argsort(-score[order], kind="stable")]
    sorted_scores = score[order]
    ends = np.flatnonzero(np.r_[sorted_scores[:-1] != sorted_scores[1:], True]) if len(order) else []
    tp = int(np.count_nonzero(rescue & y))
    fp = int(np.count_nonzero(rescue & ~y))
    tp = np.r_[tp, tp + np.cumsum(y[order])[ends]]
    fp = np.r_[fp, fp + np.cumsum(~y[order])[ends]]
    fn = int(y.sum()) - tp
    return [{"threshold": float(threshold), "true_positives": int(t), "false_positives": int(f),
             "false_negatives": int(n), "recall": float(t / y.sum()) if y.any() else None,
             "precision": float(t / (t + f)) if t + f else 1.,
             "relative_cost": int(20 * n + f)}
            for threshold, t, f, n in zip(np.r_[1., sorted_scores[ends]], tp, fp, fn)]


def select_policy(features: pd.DataFrame, outputs: dict, y: np.ndarray, threshold: float) -> tuple[dict, dict]:
    rescues = policy_rescues(features, outputs, threshold)
    baseline = decisions(y, features["risk_latest"].to_numpy() >= THRESHOLD)
    curves = {name: policy_curve(outputs["probability"], rescue, y) for name, rescue in rescues.items()}
    feasible = [{"policy": name, **point} for name, points in curves.items() for point in points
                if point["false_negatives"] <= baseline["false_negatives"]]
    winner = min(feasible, key=lambda row: (row["relative_cost"], row["false_negatives"], row["false_positives"]))
    return winner, {"label": "validation_only", "baseline": baseline, "curves": curves}


def mission_robustness(cdm: pd.DataFrame, features: pd.DataFrame, labels: pd.DataFrame,
                       selection_ids: np.ndarray) -> dict:
    if "mission_id" not in cdm:
        return {"status": "unavailable", "reason": "Mission metadata is absent."}
    mission = (cdm.loc[cdm.event_id.isin(selection_ids), ["event_id", "mission_id"]]
               .groupby("event_id").mission_id.agg(["first", "nunique"]).reindex(selection_ids))
    consistent = mission["nunique"].eq(1) & mission["first"].notna()
    assignments = mission.loc[consistent, "first"]
    output = {"status": "evaluated", "minimum_events": 100, "minimum_dangerous_events": 10,
              "inconsistent_or_missing_events": int((~consistent).sum()), "missions": {}}
    for group, subset in assignments.groupby(assignments):
        held = subset.index
        actual = labels.loc[held, "dangerous"].to_numpy()
        key = str(int(group)) if float(group).is_integer() else str(group)
        if len(held) < 100 or actual.sum() < 10:
            output["missions"][key] = {"status": "insufficient_support", "events": len(held),
                                       "dangerous_events": int(actual.sum())}
            continue
        rest = assignments.index.difference(held)
        if labels.loc[rest, "dangerous"].sum() < 20:
            output["missions"][key] = {"status": "insufficient_training_support", "events": len(held),
                                       "dangerous_events": int(actual.sum())}
            continue
        train, val = train_test_split(rest.to_numpy(), test_size=.25, stratify=labels.loc[rest, "dangerous"],
                                      random_state=SEED)
        y_train = labels.loc[train, "dangerous"].to_numpy()
        estimator = classifiers()["xgboost"]
        estimator.fit(features.loc[train], y_train,
                      model__sample_weight=np.where(y_train, np.sqrt((~y_train).sum() / y_train.sum()), 1.))
        validation = estimator.predict_proba(features.loc[val])[:, 1].clip(1e-9, 1 - 1e-9)
        threshold = choose_threshold(validation, labels.loc[val, "dangerous"].to_numpy())
        score = estimator.predict_proba(features.loc[held])[:, 1].clip(1e-9, 1 - 1e-9)
        latest = features.loc[held, "risk_latest"].to_numpy()
        output["missions"][key] = {"status": "evaluated", "threshold_uncalibrated": threshold,
                                   "baseline": classification(actual, latest, latest >= THRESHOLD),
                                   "classifier": classification(actual, score, score >= threshold)}
    return output


def run() -> None:
    source = RAW / "train_data.zip"
    cdm = load_training(source)
    source_digest = digest(source)
    original = json.loads((METRICS / "split_manifest.json").read_text(encoding="utf-8"))["partitions"]
    labels = make_labels(cdm, THRESHOLD)
    all_features = prepare_features(cdm, labels, 48, THRESHOLD, source_digest)
    partitions = partitions_v2(labels, original)
    train = all_features.loc[partitions["train"]]
    schema = train.columns[(train.nunique() > 1) | (train.columns == "risk_latest")].to_list()
    fit_ids = {key: index for key, index in partitions.items() if key != "outer"}
    frames = {key: all_features.loc[index, schema] for key, index in fit_ids.items()}
    targets = {key: labels.loc[index, "final_risk_log10"].to_numpy() for key, index in fit_ids.items()}
    y = {key: target >= THRESHOLD for key, target in targets.items()}
    print("Phase 2: fitting the reference and bounded regression candidates", flush=True)
    model, ap = fit_reference(frames, targets, y)
    regression_recipe, regression_candidates = select_risk(model, frames, targets, y)
    interval_method, specs, interval_candidates = select_interval(model, frames, targets, regression_recipe)
    columns = ["event_id", *OBSERVATION_COLUMNS]
    histories = dict(tuple(cdm.loc[cdm.event_id.isin(np.r_[partitions["validation"], partitions["outer"]])
                                  & cdm[TIME].ge(2), columns].groupby("event_id", sort=False)))
    print("Phase 2: selecting the advisory policy and Lab review rules on development validation", flush=True)
    val_bank = make_bank([histories[i] for i in partitions["validation"]], 48, THRESHOLD)
    val_outputs = bank_outputs(model, val_bank)
    policy, curves = select_policy(frames["validation"], val_outputs, y["validation"], model["decision_threshold"])
    review = select_review_rules(val_outputs, y["validation"], model["decision_threshold"])
    write_json(METRICS / "phase2_validation_curves.json", curves)
    write_json(METRICS / "phase2_split_manifest.json", {
        "seed": SEED, "source_sha256": source_digest, "phase1_test_events_excluded": len(original["test"]),
        "partitions": {key: value.tolist() for key, value in partitions.items()},
    })
    version = sha256((source_digest + str(SEED)).encode() + Path(__file__).read_bytes()).hexdigest()[:12]
    candidate = {"version": f"og-phase2-{version}", "model": model, "risk_recipe": regression_recipe,
                 "interval_method": interval_method, "interval_spec": specs[interval_method], "policy": policy}
    save_joblib(candidate, ROOT / "artifacts" / "models" / "phase2_candidate.joblib")
    print("Phase 2: candidates locked; opening the reserved development holdout once", flush=True)
    outer = partitions["outer"]
    outer_x = all_features.loc[outer, schema]
    target = labels.loc[outer, "final_risk_log10"].to_numpy()
    y_outer = target >= THRESHOLD
    result = forecast_frame(model, outer_x)
    bank = make_bank([histories[i] for i in outer], 48, THRESHOLD)
    outputs = bank_outputs(model, bank)
    rescued = policy_rescues(outer_x, outputs, model["decision_threshold"])[policy["policy"]]
    latest = outer_x["risk_latest"].to_numpy()
    baseline = classification(y_outer, latest, latest >= THRESHOLD)
    refit = classification(y_outer, result.score, result.score >= model["decision_threshold"], result.score)
    experiment = classification(y_outer, result.score, (result.score >= policy["threshold"]) | rescued, result.score)
    reg = regression_parts(model, outer_x)
    updated_estimate = candidate_estimate(reg, regression_recipe)
    inputs = interval_inputs(model, outer_x, reg, updated_estimate)
    old_risk = risk_metrics(target, result.estimates[model["risk_model"]])
    new_risk = risk_metrics(target, updated_estimate)
    old_interval = detailed_interval(target, result.lower, result.upper, latest)
    new_interval = detailed_interval(target, *interval_bounds(interval_method, specs[interval_method], inputs), latest)
    gates = {
        "misses_no_higher_than_persistence_or_reference": experiment["false_negatives"] <=
        min(refit["false_negatives"], baseline["false_negatives"]),
        "cost_no_higher_than_persistence_or_reference": experiment["relative_cost"] <=
        min(refit["relative_cost"], baseline["relative_cost"]),
        "regression_no_worse_than_reference_on_overall_and_tail": (
            new_risk["mae_log10"] <= old_risk["mae_log10"]
            and new_risk["high_risk_mae_log10"] <= old_risk["high_risk_mae_log10"]),
        "interval_narrower_and_coverage_preserved": (
            new_interval["mean_width_log10"] < old_interval["mean_width_log10"]
            and new_interval["empirical_coverage"] >= max(.88, old_interval["empirical_coverage"] - .02)
            and new_interval["groups"]["final_dangerous"]["empirical_coverage"] >= .85),
    }
    scientific = {
        "version": candidate["version"], "horizon_hours": 48, "chronological": False,
        "protocol": "Fresh refits with a reserved stratified holdout drawn from Phase 1 development data",
        "partition_counts": {key: {"events": len(ids), "dangerous": int(labels.loc[ids, "dangerous"].sum())}
                             for key, ids in partitions.items()},
        "selection_validation": {"classifier_ap": ap, "classifier": model["classifier_name"],
                                 "regression_recipe": regression_recipe, "regression_candidates": regression_candidates,
                                 "interval_selected": interval_method, "interval_candidates": interval_candidates,
                                 "policy_selected": policy, "review_tuning": review},
        "outer_holdout": {"baseline": baseline, "refit_v1": refit, "phase2_candidate": experiment,
                          "regression_baseline": risk_metrics(target, latest), "regression_refit_v1": old_risk,
                          "regression_candidate": new_risk, "interval_refit_v1": old_interval,
                          "interval_candidate": new_interval,
                          "interval_methods": {name: detailed_interval(target, *interval_bounds(name, spec, inputs), latest)
                                               for name, spec in specs.items()}},
        "confirmation_guards": gates,
    }
    write_json(METRICS / "phase2_benchmark.json", scientific)
    print("Phase 2: measuring mission shift on development events and evaluating frozen V1 Lab replay", flush=True)
    scientific["mission_robustness"] = mission_robustness(cdm, all_features.loc[:, schema], labels,
                                                         np.r_[partitions["train"], partitions["validation"]])
    write_json(METRICS / "phase2_benchmark.json", scientific)
    holdout_review = {"review_rules": review, "reference_threshold": model["decision_threshold"],
                      "reference_model": model["classifier_name"],
                      "analysis": review_analysis(outputs, y_outer, target, model["decision_threshold"], review)}
    frozen = joblib.load(V1)
    summaries, rules_by_horizon = {}, {}
    for horizon, active_model in frozen["models"].items():
        val_features = prepare_features(cdm, labels, horizon, THRESHOLD, source_digest)
        ids = val_features.index.intersection(original["validation"])
        bounds = forecast_frame(active_model, val_features.loc[ids])
        rule = {"agreement_threshold": review["agreement_threshold"],
                "width_threshold_log10": float(np.quantile(bounds.upper - bounds.lower, review["width_quantile"])),
                "source": REVIEW_PROJECTION}
        rules_by_horizon[str(horizon)] = rule
        usable = [key for key, rows in frozen["catalog"].items()
                  if ((rows[TIME] >= horizon / 24) & rows.risk.notna() & rows.risk.le(0)).any()]
        active = make_bank([frozen["catalog"][key] for key in usable], horizon, THRESHOLD)
        actual = np.array([frozen["outcomes"][key]["final_risk_log10"] for key in usable])
        summaries[str(horizon)] = {
            "model_version": active_model["version"], "review_rules": rule,
            **review_analysis(bank_outputs(active_model, active), actual >= THRESHOLD, actual,
                              active_model["decision_threshold"], rule),
        }
        print(f"Phase 2: completed {horizon} h Stability Lab replay ({len(usable)} events)", flush=True)
    write_json(METRICS / "stability_phase2.json", {
        "protocol": "Development holdout confirmation and retrospective frozen V1 replay. No review rule was tuned on either evaluation set.",
        "development_holdout": holdout_review, "frozen_v1_replay": summaries, "review_rules": rules_by_horizon,
    })
    print(f"Phase 2 confirmation guards: {gates}", flush=True)


if __name__ == "__main__":
    with threadpool_limits(limits=4):
        run()
