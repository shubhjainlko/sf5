"""Rebuild the two optional Phase 1 bundles in an isolated staging directory."""

from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path
import platform
import subprocess
from time import perf_counter

import joblib
import numpy as np
import pandas as pd

import ml.data as data
import ml.leadtime as leadtime
import ml.selective as selective
from app.model_release import load_classifier_release
from ml import features

root = Path.cwd()
stage = root / ".pytest_cache/phase1-recovery"
stage.mkdir(parents=True, exist_ok=True)
if any((stage / name).exists() for name in ("selective_error_predictor.joblib", "leadtime_model.joblib")):
    raise FileExistsError("The staging directory already contains an auxiliary artifact.")
registry = root / "registry"
model_dir = registry / "models"
base_path = model_dir / "orbitguard.joblib"
archive = root / "data/raw/train_data.zip"
release_path = registry / "releases/phase4d.json"
split_path = registry / "metrics/split_manifest.json"
phase2_path = registry / "metrics/phase2_split_manifest.json"
release = json.loads(release_path.read_text(encoding="utf-8"))

protected = {
    base_path: release["base_bundle_sha256"],
    Path(features.__file__): release["feature_pipeline_sha256"],
    model_dir / release["rollback_bundle"]: release["base_bundle_sha256"],
    **{model_dir / entry["path"]: entry["sha256"] for entry in release["files"].values()},
}
for path, expected in protected.items():
    assert data.digest(path) == expected, path
for path in (release_path, split_path, phase2_path):
    protected[path] = data.digest(path)
bundle = joblib.load(base_path)
archive_hash = data.digest(archive)
assert archive_hash == bundle["audit"]["sha256"]
protected[archive] = archive_hash
manifest = json.loads(split_path.read_text(encoding="utf-8"))
partitions = {role: set(ids) for role, ids in manifest["partitions"].items()}
assert sum(map(len, partitions.values())) == len(set.union(*partitions.values()))
test_ids = partitions["test"]
assert {str(event) for event in test_ids} == bundle["catalog"].keys()
phase2 = {role: set(ids) for role, ids in json.loads(phase2_path.read_text(encoding="utf-8"))["partitions"].items()}
development_path = model_dir / release["files"]["development_policy"]["path"]
phase4_development = set(pd.read_csv(development_path, usecols=["event_id"]).event_id)
assert phase4_development == phase2["train"] | phase2["validation"]
assert phase2["calibration"] == partitions["calibration"]
upstream_classifier = phase4_development | phase2["calibration"]
assert upstream_classifier.isdisjoint(test_ids)
selective_ids = partitions["validation"] - upstream_classifier
assert selective_ids == partitions["validation"] & phase2["outer"]
assert selective_ids and selective_ids.isdisjoint(partitions["train"] | partitions["calibration"] | test_ids)
active, _, _ = load_classifier_release(release_path, base_path, bundle["models"][48])
assert active["version"] == release["model_version"]
bundle["models"][48] = active

development = {k: sorted(v) for k, v in partitions.items() if k != "test"}
development_ids = set().union(*map(set, development.values()))
assert development_ids.isdisjoint(test_ids)
dev_manifest = stage / "development_splits.json"
dev_manifest.write_text(json.dumps({"partitions": development}, indent=2) + "\n", encoding="utf-8")
selective_manifest = stage / "selective_splits.json"
selective_manifest.write_text(json.dumps({"partitions": {"validation": sorted(selective_ids), "test": sorted(test_ids)}}, indent=2) + "\n", encoding="utf-8")

start = perf_counter()
rows = data.load_training(archive)
development_rows = rows.loc[rows.event_id.isin(development_ids)].copy()
del rows
assert set(development_rows.event_id) == development_ids
validation_rows = development_rows.loc[development_rows.event_id.isin(selective_ids)]
assert set(validation_rows.event_id) == selective_ids
labels = data.make_labels(development_rows, features.DEFAULT_RISK_THRESHOLD)
assert set(labels.index) == development_ids
observations = development_rows.loc[development_rows[features.TIME].ge(2)].reindex(columns=["event_id", *features.OBSERVATION_COLUMNS])
feature_hash = protected[Path(features.__file__)]
caches = {}
cache_evidence = {}
for cutoff in (2, 3, 4, 5):
    path = data.PROCESSED / f"features_{archive_hash[:12]}_{feature_hash[:12]}_{cutoff*24}h_-6.joblib"
    frame = joblib.load(path)
    assert frame.index.is_unique and set(active["features"]).issubset(frame.columns)
    if cutoff != 2:
        assert frame.columns.equals(caches[2].columns)
    at_cutoff = observations.loc[observations[features.TIME].ge(cutoff)]
    latest = at_cutoff.groupby("event_id")[features.TIME].min()
    valid_risks = at_cutoff.loc[np.isfinite(at_cutoff[features.RISK]) & at_cutoff[features.RISK].le(0)]
    valid_latest = valid_risks.groupby("event_id")[features.TIME].min()
    cached = frame.loc[frame.index.intersection(development_ids)].copy()
    assert set(cached.index) == set(valid_latest.index)
    cached["cdm_risk_freshness_hours"] = (valid_latest.reindex(cached.index) - cutoff) * 24.0
    cached["cdm_latest_freshness_hours"] = (latest.reindex(cached.index) - cutoff) * 24.0
    sample = sorted(cached.index)[::max(1, len(cached)//24)][:25]
    histories = observations.loc[observations.event_id.isin(sample)]
    for event, rows_at_event in histories.groupby("event_id"):
        expected, _ = leadtime.extract_features_at_cutoff(rows_at_event, float(cutoff))
        np.testing.assert_allclose(cached.loc[event].to_numpy(float), [expected[col] for col in cached], rtol=1e-12, atol=1e-10, equal_nan=True)
    caches[cutoff] = cached
    protected[path] = data.digest(path)
    cache_evidence[str(cutoff)] = {"path": path.relative_to(root).as_posix(), "sha256": protected[path],
                                   "eligible_development_events": len(cached), "shared_extractor_parity_sample": len(sample)}
print(f"Input checks and four cache parity checks passed in {perf_counter()-start:.1f}s. Selective validation: {len(selective_ids)} events.",flush=True)

# Train the two authorized auxiliary bundles with the existing trainers and staged inputs.
data.PROCESSED = leadtime.PROCESSED = stage
stage_name = f"features_{archive_hash[:12]}_{feature_hash[:12]}_48h_-6.joblib"
data.save_joblib(caches[2].loc[sorted(selective_ids)], stage / stage_name)
selective.load_training = lambda path: validation_rows
selective_path = stage / "selective_error_predictor.joblib"
start = perf_counter()
selected = selective.build_and_cache_selective_predictor(
    bundle=bundle, data_path=archive, manifest_path=selective_manifest, output_path=selective_path)
selective_seconds = perf_counter() - start
assert selected["predictor"] is not None and selected["model_version"] == active["version"]
assert selected["validation_events"] == len(selective_ids)
selected["dataset_sha256"] = archive_hash
data.save_joblib(selected, selective_path)
print(f"Selective Decisions fitted in {selective_seconds:.1f}s. Validation errors: {selected['validation_errors']}.",flush=True)

start = perf_counter()
history6 = observations.loc[observations[features.TIME].ge(6)]
vectors = {}
for i,(event, group) in enumerate(history6.groupby("event_id",sort=True),1):
    try:
        vals, _ = leadtime.extract_features_at_cutoff(group, 6.0)
        vectors[int(event)] = vals
    except features.InsufficientHistory:
        continue
    if i % 2000 == 0:
        print(f"Lead Time: {i} T-6d histories processed.",flush=True)
six = pd.DataFrame.from_dict(vectors, orient="index", dtype=float).reindex(columns=caches[2].columns)
caches[6] = six
print(f"Lead Time: {len(six)} T-6d feature rows extracted in {perf_counter()-start:.1f}s.",flush=True)

# Preserve the original event / descending-cutoff row ordering and exact fitted feature order.
sources = []
for cutoff in leadtime.CUTOFFS:
    frame = caches[cutoff].copy()
    frame.insert(0,"dangerous",labels["dangerous"].reindex(frame.index).to_numpy(bool))
    frame.insert(0,"final_risk_log10",labels["final_risk_log10"].reindex(frame.index).to_numpy(float))
    frame.insert(0,"cutoff_days",float(cutoff))
    frame.insert(0,"event_id",frame.index.to_numpy(int))
    sources.append(frame)
stacked = pd.concat(sources,ignore_index=True).sort_values(["event_id","cutoff_days"],ascending=[True,False],kind="stable")
tables = {role: stacked.loc[stacked.event_id.isin(ids)].reset_index(drop=True)
          for role,ids in development.items()}
assert all(set(frame.event_id) == set(development[key]) for key,frame in tables.items())
assert all(set(frame.event_id).isdisjoint(test_ids) for frame in tables.values())
data.save_joblib(tables, stage/f"leadtime_stacked_{archive_hash[:12]}.joblib")
leadtime.load_training = lambda path: development_rows
leadtime_path = stage / "leadtime_model.joblib"
lead_start = perf_counter()
lead = leadtime.train_leadtime_models(
    data_path=archive, manifest_path=dev_manifest, output_path=leadtime_path)
lead_fit_seconds = perf_counter()-lead_start
assert lead["dataset_sha256"] == archive_hash and tuple(lead["cutoffs"]) == leadtime.CUTOFFS
print(f"Lead Time fitted in {lead_fit_seconds:.1f}s.",flush=True)

for path, sha in protected.items():
    assert data.digest(path) == sha, path
inputs = {
    "source_revision": subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip(),
    "source_sha256": {name:data.digest(root/name) for name in ("ml/data.py","ml/features.py","ml/selective.py","ml/leadtime.py","app/model_release.py")},
    "staging_recipe_sha256": data.digest(Path(__file__)),
    "phase4d_active_version": active["version"],
    "phase4d_frozen_threshold": active["decision_threshold"],
    "phase4d_base_bundle_versions": {str(h):m["version"] for h,m in bundle["models"].items()},
    "protected_sha256": {path.relative_to(root).as_posix(): value for path,value in protected.items()},
    "python": platform.python_version(),
    "packages": {name:version(name) for name in ("catboost","joblib","lightgbm","numpy","pandas","scikit-learn","xgboost")},
    "split": {"counts": {role:len(ids) for role,ids in partitions.items()},
              "selective_validation_event_count": len(selective_ids),
              "selective_validation_ids_sha256": sha256(json.dumps(sorted(selective_ids)).encode()).hexdigest(),
              "selective_excluded_phase4d_validation_events": len(partitions["validation"]-selective_ids),
              "lead_time_stacked_rows": {role:len(frame) for role,frame in tables.items()}},
    "cache_reuse": cache_evidence,
    "training_seconds": {"selective": selective_seconds, "lead_time_fit": lead_fit_seconds, "lead_time_features_and_fit": perf_counter()-start},
    "outputs_sha256": {path.name:data.digest(path) for path in (selective_path,leadtime_path)}
}
(stage/"training_provenance.json").write_text(json.dumps(inputs,indent=2)+"\n",encoding="utf-8")
print(json.dumps(inputs["outputs_sha256"]),flush=True)
