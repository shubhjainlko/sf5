"""Verify and isolate the ESA Kelvins 48-hour competition evaluation cohort."""

import csv
import gzip
from hashlib import file_digest, sha256
from io import TextIOWrapper
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import BadZipFile, ZipFile

import numpy as np
import pandas as pd

from ml.data import ZENODO_MD5, digest
from ml.features import OBSERVATION_COLUMNS, RISK, TIME, extract_features

ROOT = Path(__file__).resolve().parents[1]
EXTERNAL = ROOT / "external_datasets"
LOCKED = EXTERNAL / "locked_kelvins_48h"
MANIFEST = ROOT / "docs" / "external_dataset_validation.json"
TRAIN = ROOT / "data" / "raw" / "train_data.zip"
METRICS = ROOT / "artifacts" / "metrics"
EVENT = "event_id"
MISSION = "mission_id"
TRUE_RISK = "true_risk"
FINAL_RISK = "final_risk_log10"
GEOMETRY = ("miss_distance", "relative_speed",
            *(f"relative_{quantity}_{axis}" for quantity in ("position", "velocity") for axis in "rtn"),
            *(f"{obj}_sigma_{axis}" for obj in "tc" for axis in "rtn"))
PHYSICS_EXTRAS = (*GEOMETRY, *(f"{obj}_{name}" for obj in "tc" for name in
                   ("cn_t", "time_lastob_end", "obs_available", "actual_od_span", "weighted_rms")))
PREPARED_COLUMNS = (EVENT, *dict.fromkeys((*OBSERVATION_COLUMNS, *PHYSICS_EXTRAS)))


def require(condition: bool, message: str) -> None:
    if not condition:
        raise ValueError(message)


def relative(path: Path) -> str:
    return path.relative_to(ROOT).as_posix()


def json_read(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def json_write(path: Path, value: dict) -> None:
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")


def input_inventory() -> tuple[dict, dict[str, Path]]:
    paths = sorted(path for path in EXTERNAL.rglob("*") if path.is_file() and LOCKED not in path.parents)
    files = {relative(path): {"bytes": path.stat().st_size, "sha256": digest(path)} for path in paths}
    zip_path = EXTERNAL / "Collision Avoidance Challenge - Dataset.zip"
    require(zip_path in paths, "The original Zenodo ZIP is missing.")
    md5 = digest(zip_path, "md5")
    require(md5 == ZENODO_MD5, "The Zenodo ZIP MD5 differs from the recorded repository checksum.")
    extracted = {}
    archive_members = {}
    with ZipFile(zip_path) as archive:
        for member in archive.infolist():
            if member.is_dir():
                continue
            candidates = [path for path in paths if path.as_posix().endswith("/" + member.filename)]
            require(len(candidates) == 1, f"Expected one extracted copy of archive member {member.filename}.")
            path = candidates[0]
            with archive.open(member) as stream:
                sha = file_digest(stream, "sha256").hexdigest()
            require(sha == files[relative(path)]["sha256"], f"Extracted member differs from the archive: {member.filename}.")
            extracted[path.name] = path
            archive_members[member.filename] = {"bytes": member.file_size, "sha256": sha,
                                                  "extracted_path": relative(path)}
    standalone = EXTERNAL / "test_data.csv"
    require(standalone in paths and files[relative(standalone)]["sha256"] ==
            files[relative(extracted["test_data.csv"])]["sha256"], "The standalone public test differs from Zenodo's copy.")
    inner_sha = files[relative(extracted["train_data.zip"])]["sha256"]
    require(inner_sha == digest(TRAIN) == json_read(METRICS / "dataset_audit.json")["sha256"],
            "The bundled training ZIP differs from the frozen training archive.")
    with ZipFile(TRAIN) as train_zip:
        info = train_zip.getinfo("train_data.csv")
        with train_zip.open(info) as stream:
            train_csv = {"bytes": info.file_size, "sha256": file_digest(stream, "sha256").hexdigest()}
    raw_path = extracted["raw_data_2015-2019.gz"]
    with gzip.open(raw_path, "rb") as stream:
        header = stream.readline()
        raw_header = next(csv.reader([header.decode("utf-8-sig").strip()]))
        raw_sha = sha256(header)
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            raw_sha.update(block)
    return {"files": files, "zenodo_archive_members": archive_members, "zenodo_md5": md5,
            "standalone_test_matches_archive": True, "training_zip_matches_frozen": True,
            "training_csv_member": train_csv, "raw_csv_columns": raw_header, "raw_csv_sha256": raw_sha.hexdigest()}, extracted


def stats(frame: pd.DataFrame) -> dict:
    return {"rows": len(frame), "column_count": len(frame.columns), "columns": list(frame.columns),
            "dtypes": {key: str(kind) for key, kind in frame.dtypes.items()}, "events": int(frame[EVENT].nunique()),
            "event_id_min": int(frame[EVENT].min()), "event_id_max": int(frame[EVENT].max())}


def fingerprints(frame: pd.DataFrame, columns: tuple[str, ...], digits: int) -> list[bytes]:
    matrix = frame.loc[:, list(columns)].to_numpy(dtype="<f8", copy=True)
    nonzero = np.isfinite(matrix) & (matrix != 0)
    values = matrix[nonzero]
    step = np.power(10., np.floor(np.log10(abs(values))) - digits + 1)
    matrix[nonzero] = np.rint(values / step) * step
    matrix[matrix == 0] = 0.
    matrix[np.isnan(matrix)] = np.nan
    return [sha256(row.tobytes()).digest() for row in matrix]


def resolve_raw_rows(sources: dict[str, pd.DataFrame], raw: pd.DataFrame) -> tuple[dict[str, pd.DataFrame], dict]:
    keys = (TIME, *GEOMETRY)
    row_matches = {name: pd.Series(-1, index=frame.index, dtype="int64") for name, frame in sources.items()}
    rounds = {}
    for digits in (11, 10, 9):
        raw_keys = pd.DataFrame({"fingerprint": fingerprints(raw, keys, digits), "raw_row": raw.index})
        unique_raw = raw_keys.drop_duplicates("fingerprint", keep=False).set_index("fingerprint")["raw_row"]
        counts = {}
        for name, frame in sources.items():
            map_rows = row_matches[name]
            unmatched = frame.loc[map_rows.lt(0)]
            matched = pd.Series(fingerprints(unmatched, keys, digits), index=unmatched.index).map(unique_raw).dropna().astype(int)
            map_rows.loc[matched.index] = matched
            counts[name] = len(matched)
        rounds[str(digits)] = counts
        if all(mapping.ge(0).all() for mapping in row_matches.values()):
            break

    resolved = {}
    for name, frame in sources.items():
        mapping = row_matches[name]
        require(mapping.ge(0).all(), f"Unresolved {name} row fingerprints: {int(mapping.lt(0).sum())}.")
        require(mapping.is_unique, f"Multiple {name} rows resolve to the same raw observation.")
        raw_rows = raw.loc[mapping.to_numpy()]
        require(np.allclose(frame[list(keys)].to_numpy(float), raw_rows[list(keys)].to_numpy(float),
                            rtol=1e-9, atol=1e-12, equal_nan=True), f"Physical values disagree in the {name} mapping.")
        require(np.array_equal(frame[MISSION], raw_rows[MISSION]), f"Mission mapping disagrees for {name}.")
        event_map = pd.DataFrame({"released_event": frame[EVENT].to_numpy(), "raw_event": raw_rows[EVENT].to_numpy(),
                                  "raw_row": mapping.to_numpy()})
        identities = event_map[["released_event", "raw_event"]].drop_duplicates()
        require(identities.released_event.is_unique and identities.raw_event.is_unique,
                f"The {name} raw event mapping is not one-to-one.")
        resolved[name] = event_map
    return resolved, rounds


def histories(frame: pd.DataFrame, keys: list[bytes]) -> pd.Series:
    fingerprints_by_event = pd.Series(keys).groupby(frame[EVENT].to_numpy())
    return fingerprints_by_event.agg(lambda values: sha256(b"".join(sorted(values))).digest())


def overlap_counts(train: pd.DataFrame, public: pd.DataFrame, mappings: dict[str, pd.DataFrame]) -> dict:
    phase1 = json_read(METRICS / "split_manifest.json")["partitions"]
    phase2 = json_read(METRICS / "phase2_split_manifest.json")["partitions"]
    phase4_folds = json_read(ROOT / "artifacts/research/phase4/folds.json")["folds"]
    phase4_events = {event for fold in phase4_folds for event in fold["scored_event_ids"]}
    require(phase4_events == set(phase2["train"]) | set(phase2["validation"]),
            "The recorded Phase 4 development folds disagree with the Phase 2 development partition union.")
    require(set(phase1["calibration"]) == set(phase2["calibration"]), "The frozen calibration partition assignments disagree.")
    cohorts = {"original_training": set(train[EVENT]), "phase1_test": set(phase1["test"]),
               "phase2_confirmation": set(phase2["outer"]), "phase4_development": phase4_events,
               "calibration": set(phase1["calibration"])}
    time_keys = (TIME, *GEOMETRY)
    public_time = fingerprints(public, time_keys, 10)
    time_fingerprints = set(public_time)
    geometry_fingerprints = set(fingerprints(public, GEOMETRY, 10))
    public_histories = set(histories(public, public_time))
    train_signatures = pd.DataFrame({EVENT: train[EVENT], TIME: train[TIME], "with_time": fingerprints(train, time_keys, 10),
                                     "geometry": fingerprints(train, GEOMETRY, 10), "raw_event": mappings["training"].raw_event})
    public_events = set(public[EVENT])
    raw_public_events = set(mappings["public_test"].raw_event)
    result = {}
    for name, events in cohorts.items():
        members = train_signatures.loc[train_signatures[EVENT].isin(events)]
        eligible = members.loc[members[TIME].ge(2)]
        train_histories = set(histories(eligible, eligible.with_time.tolist()))
        result[name] = {"events": len(events), "release_numeric_id_matches": len(events & public_events),
                        "matched_raw_event_ids": len(set(members.raw_event) & raw_public_events),
                        "geometry_time_fingerprint_matches": int(members.with_time.isin(time_fingerprints).sum()),
                        "time_independent_geometry_fingerprint_matches": int(members.geometry.isin(geometry_fingerprints).sum()),
                        "eligible_history_fingerprint_matches": len(train_histories & public_histories)}
    return result


def validate(manifest: dict) -> tuple[pd.DataFrame, pd.DataFrame]:
    manifest["inventory"], extracted = input_inventory()
    train = pd.read_csv(TRAIN, float_precision="round_trip")
    public = pd.read_csv(extracted["test_data.csv"], float_precision="round_trip")
    private = pd.read_csv(extracted["test_data_private.csv"], float_precision="round_trip")
    raw_path = extracted["raw_data_2015-2019.gz"]
    raw = pd.read_csv(raw_path, usecols=[EVENT, MISSION, TIME, RISK, *GEOMETRY], float_precision="round_trip")
    manifest["tables"] = {"training": stats(train), "public_test": stats(public), "private_labels": stats(private),
                          "raw_source": {"rows": len(raw), "events": int(raw[EVENT].nunique()),
                                         "column_count": len(manifest["inventory"]["raw_csv_columns"]),
                                         "columns": manifest["inventory"]["raw_csv_columns"]}}
    require(train.shape == (162634, 103) and train[EVENT].nunique() == 13154, "Unexpected frozen training dimensions.")
    require(public.shape == (24484, 103) and public[EVENT].nunique() == 2167, "Unexpected public test dimensions.")
    require(list(train) == list(public) and train.dtypes.equals(public.dtypes), "The public test schema differs from training.")
    require(list(private.rename(columns={TRUE_RISK: RISK})) == list(public), "Unexpected private label schema.")
    require(set(PREPARED_COLUMNS).issubset(public), "Declared inference fields are missing from the public test.")
    for name, frame in (("public test", public), ("private labels", private)):
        require(pd.api.types.is_integer_dtype(frame[EVENT]) and not frame[EVENT].isna().any(), f"Invalid {name} event IDs.")
    missing = public.isna().sum()
    manifest["cutoff_validation"] = {"cutoff_hours": 48, "inclusive": True, "valid_time_rows": int(np.isfinite(public[TIME]).sum()),
                                      "below_cutoff_rows": int(public[TIME].lt(2).sum()), "exactly_cutoff_rows": int(public[TIME].eq(2).sum()),
                                      "time_to_tca_days_range": [float(public[TIME].min()), float(public[TIME].max())],
                                      "invalid_observed_risk_rows": int((~np.isfinite(public[RISK]) | public[RISK].gt(0)).sum()),
                                      "duplicate_rows": int(public.duplicated().sum()),
                                      "duplicate_event_time_pairs": int(public.duplicated([EVENT, TIME]).sum()),
                                      "missing_cells_by_column": {column: {"count": int(count), "percent": round(100 * count / len(public), 6)}
                                                                  for column, count in missing.items()},
                                      "schema_matches_training": True,
                                      "rows_per_event_range": [int(public.groupby(EVENT).size().min()), int(public.groupby(EVENT).size().max())]}
    quality = manifest["cutoff_validation"]
    require(quality["valid_time_rows"] == len(public) and not any(quality[key] for key in
            ("below_cutoff_rows", "invalid_observed_risk_rows", "duplicate_rows", "duplicate_event_time_pairs")),
            "Public test includes ineligible timing, invalid risk or duplicate CDMs.")
    public_ids, label_ids = set(public[EVENT]), set(private[EVENT])
    label_checks = {"unmatched_test_events": len(public_ids - label_ids), "extra_label_ids": len(label_ids - public_ids),
                    "duplicate_label_ids": int(private[EVENT].duplicated().sum()),
                    "conflicting_label_ids": int(private.groupby(EVENT)[TRUE_RISK].nunique(dropna=False).gt(1).sum()),
                    "invalid_labels": int((~np.isfinite(private[TRUE_RISK]) | private[TRUE_RISK].gt(0)).sum()),
                    "labels_within_one_day_of_tca": int(private[TIME].lt(1).sum())}
    manifest["label_validation"] = label_checks
    require(not any(value for key, value in label_checks.items() if key != "labels_within_one_day_of_tca"),
            "The official labels are missing, invalid, duplicated, conflicting or unmatched.")
    require(np.isfinite(private[TIME]).all() and label_checks["labels_within_one_day_of_tca"] == len(private),
            "The private final-CDM timestamps differ from the competition test specification.")
    missions = public.groupby(EVENT)[MISSION].agg(["first", "nunique"])
    require(missions["nunique"].eq(1).all() and missions["first"].sort_index().equals(private.set_index(EVENT)[MISSION].sort_index()),
            "Public observation and private label missions differ.")

    mapping, rounds = resolve_raw_rows({"training": train, "public_test": public, "private_labels": private}, raw)
    public_map = mapping["public_test"].groupby("released_event").raw_event.first().sort_index()
    label_map = mapping["private_labels"].set_index("released_event").raw_event.sort_index()
    require(public_map.equals(label_map), "Public and private competition IDs map to different raw conjunctions.")
    raw_labels = raw.loc[mapping["private_labels"].raw_row]
    latest_raw_time = raw_labels[EVENT].map(raw.groupby(EVENT)[TIME].min())
    verified_risk = np.isclose(raw_labels[RISK].to_numpy(), private[TRUE_RISK].to_numpy(), rtol=0, atol=1e-12)
    require(raw_labels[TIME].eq(latest_raw_time).all() and verified_risk.all(),
            "Released labels disagree with the final recorded risk in the matched raw conjunctions.")
    label_checks.update(joined_events=len(private), checked_against_final_raw_cdm=int(verified_risk.sum()),
                        source_column=TRUE_RISK, prepared_column=FINAL_RISK,
                        meaning="Final recorded CDM risk", unit="log10 collision probability",
                        label_time_to_tca_days_range=[float(private[TIME].min()), float(private[TIME].max())])
    manifest["raw_fingerprint_mapping"] = {"matched_rows_by_significant_digits": rounds,
                                           "fields": [TIME, *GEOMETRY], "digest": "SHA-256 of normalized little-endian float64 values",
                                           "resolved_all_events": True, "public_private_mapping_agrees": True,
                                           "raw_train_test_union_events": len(set(mapping["training"].raw_event) | set(public_map))}
    overlaps = overlap_counts(train, public, mapping)
    manifest["overlap"] = overlaps
    require(all(row[key] == 0 for row in overlaps.values() for key in row
                if key not in ("events", "release_numeric_id_matches")),
            "Raw-event or identifier-independent observation overlap was detected. No evaluation files were prepared.")
    prepared = public.loc[:, list(PREPARED_COLUMNS)].sort_values([EVENT, TIME], ascending=[True, False]).reset_index(drop=True)
    labels = private[[EVENT, TRUE_RISK]].rename(columns={TRUE_RISK: FINAL_RISK}).sort_values(EVENT).reset_index(drop=True)
    for _, rows in prepared.groupby(EVENT, sort=False):
        require(len(extract_features(rows, 48).rows) == len(rows), "The shared feature boundary removed a prepared row.")
    quality["feature_extraction_verified_events"] = len(labels)
    return prepared, labels


def write_locked(prepared: pd.DataFrame, labels: pd.DataFrame) -> dict:
    require(not LOCKED.exists(), "The prepared evaluation directory already exists. Preserve the original lock.")
    targets = {"observations.csv.gz": prepared, "ground_truth/labels.csv.gz": labels}
    products = {}
    with TemporaryDirectory(prefix=".kelvins-", dir=EXTERNAL) as temporary:
        staged = Path(temporary) / LOCKED.name
        for name, frame in targets.items():
            path = staged / name
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("wb") as stream, gzip.GzipFile(filename="", mode="wb", fileobj=stream, mtime=0) as compressed:
                with TextIOWrapper(compressed, encoding="utf-8", newline="") as text:
                    frame.to_csv(text, index=False, lineterminator="\n")
            pd.testing.assert_frame_equal(frame, pd.read_csv(path, float_precision="round_trip"))
            products[name] = {"path": relative(LOCKED / name), "bytes": path.stat().st_size,
                              "sha256": digest(path), "rows": len(frame), "columns": list(frame.columns)}
        staged.rename(LOCKED)
    return products


def main() -> None:
    manifest = {"status": "validation_pending", "cohort": "esa_kelvins_official_test",
                "doi": "10.5281/zenodo.4463683", "license": "CC BY 4.0", "purpose": "Locked 48-hour evaluation only",
                "sources": ["https://doi.org/10.5281/zenodo.4463683", "https://live.kelvins.esa.int/collision-avoidance-challenge/data/"],
                "feature_module_sha256": digest(ROOT / "ml/features.py"), "prepared_files": {},
                "selection_or_scoring_run": False}
    require(not LOCKED.exists(), "An evaluation lock already exists. Its files and manifest were preserved.")
    try:
        prepared, labels = validate(manifest)
        manifest["prepared_files"] = write_locked(prepared, labels)
    except (AssertionError, ValueError, KeyError, OSError, BadZipFile) as error:
        manifest.update(status="validation_failed", failure=str(error))
        json_write(MANIFEST, manifest)
        raise
    manifest["status"] = "locked_evaluation_ready"
    json_write(MANIFEST, manifest)
    print(f"Verified and locked {len(prepared)} observations and {len(labels)} separate labels.")


if __name__ == "__main__":
    main()
