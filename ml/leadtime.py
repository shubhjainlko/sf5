"""Earliest Trusted Decision Time: cutoff-aware features, stacked LightGBM+XGBoost, and matched-FPR evaluation."""

from __future__ import annotations

import json
from hashlib import sha256
from pathlib import Path
from typing import Any

import joblib
from lightgbm import LGBMRegressor
import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from xgboost import XGBClassifier

from ml.data import PROCESSED, RAW, ROOT, SEED, digest, load_training, make_labels, save_joblib
from ml.evaluation import (
    DEFAULT_BOOTSTRAP_RESAMPLES,
    DEFAULT_BOOTSTRAP_SEED,
    LOW_POSITIVES_THRESHOLD,
    bootstrap_metric_ci,
    conformal_radius,
)
from ml.features import DEFAULT_RISK_THRESHOLD, TIME, InsufficientHistory, extract_features
from ml.inference import CALIBRATION_EPSILON, logit

CUTOFFS = (6, 5, 4, 3, 2)
LEADTIME_ARTIFACT_PATH = ROOT / "registry" / "models" / "leadtime_model.joblib"
SPLIT_MANIFEST_PATH = ROOT / "registry" / "metrics" / "split_manifest.json"


def extract_features_at_cutoff(
    rows: pd.DataFrame,
    cutoff_days: float,
    risk_threshold: float = DEFAULT_RISK_THRESHOLD,
) -> tuple[dict[str, float], pd.DataFrame]:
    """Compute features strictly from CDMs with time_to_tca >= cutoff_days via ml.features.extract_features."""
    if cutoff_days < 2.0:
        raise ValueError("cutoff_days must be >= 2.0 to preserve the T-48h firewall")
    if TIME not in rows:
        raise InsufficientHistory("time_to_tca is required")
    days = pd.to_numeric(rows[TIME], errors="coerce")
    eligible = rows.loc[np.isfinite(days) & days.ge(float(cutoff_days))].copy()
    if eligible.empty:
        raise InsufficientHistory(f"No CDM with time_to_tca >= {cutoff_days}d")

    event = extract_features(eligible, 48, risk_threshold)
    vals = dict(event.values)
    # Recompute freshness relative to cutoff_days (not hardcoded 48h)
    elig_days = event.rows[TIME].to_numpy(dtype=float)
    valid_risk = np.isfinite(event.rows["risk"].to_numpy(dtype=float)) & (event.rows["risk"].to_numpy(dtype=float) <= 0.0)
    risk_days = elig_days[valid_risk]
    vals["cdm_risk_freshness_hours"] = float(max(0.0, (risk_days[-1] - cutoff_days) * 24.0))
    vals["cdm_latest_freshness_hours"] = float(max(0.0, (elig_days[-1] - cutoff_days) * 24.0))
    vals["cutoff_days"] = float(cutoff_days)
    return vals, event.rows


def compute_earliest_stable(sequence: list[tuple[int, str, bool]]) -> int | None:
    """Largest c such that decision at c equals every later available cutoff down to T-2."""
    avail = [(int(c), dec) for c, dec, is_avail in sorted(sequence, key=lambda x: -x[0]) if is_avail]
    if not avail:
        return None
    final_dec = avail[-1][1]
    earliest = avail[-1][0]
    for c, dec in reversed(avail):
        if dec == final_dec:
            earliest = c
        else:
            break
    return earliest


def compute_earliest_correct(sequence: list[tuple[int, str, bool]], true_decision: str) -> int | None:
    """Largest c such that decision is correct at c and at every later cutoff down to T-2."""
    avail = [(int(c), dec) for c, dec, is_avail in sorted(sequence, key=lambda x: -x[0]) if is_avail]
    if not avail or avail[-1][1] != true_decision:
        return None
    earliest = avail[-1][0]
    for c, dec in reversed(avail):
        if dec == true_decision:
            earliest = c
        else:
            break
    return earliest


def compute_flip_count(sequence: list[tuple[int, str, bool]]) -> int:
    """Count adjacent decision changes across available cutoffs ordered descending."""
    avail = [dec for _, dec, is_avail in sorted(sequence, key=lambda x: -x[0]) if is_avail]
    return sum(1 for a, b in zip(avail, avail[1:]) if a != b)


def match_fpr_threshold(scores: np.ndarray, y_true: np.ndarray, baseline_selected: np.ndarray) -> float:
    """Pick validation threshold matching baseline false-positive rate on negative validation events."""
    y_b = np.asarray(y_true, dtype=bool)
    neg_mask = ~y_b
    if not neg_mask.any():
        return 0.5
    neg_scores = np.sort(np.asarray(scores[neg_mask], dtype=float))
    base_fpr = float(np.asarray(baseline_selected[neg_mask], dtype=bool).mean())
    if base_fpr <= 0.0:
        return float(min(0.999999, neg_scores[-1] + 1e-6))
    if base_fpr >= 1.0:
        return float(max(0.0, neg_scores[0] - 1e-6))
    # Quantile at (1 - base_fpr) gives FPR <= base_fpr
    q = float(np.quantile(neg_scores, 1.0 - base_fpr))
    return float(np.clip(q, CALIBRATION_EPSILON, 1.0 - CALIBRATION_EPSILON))


def _build_stacked_tables(
    cdm: pd.DataFrame,
    labels: pd.DataFrame,
    partitions: dict[str, list[int]],
    checksum: str,
) -> dict[str, pd.DataFrame]:
    from ml import features as features_mod

    feat_sig = sha256(Path(features_mod.__file__).read_bytes()).hexdigest()[:12]
    cache = PROCESSED / f"leadtime_stacked_{checksum[:12]}_{feat_sig}.joblib"
    if cache.is_file():
        return joblib.load(cache)

    id_to_split = {int(eid): split for split, eids in partitions.items() for eid in eids}
    valid_events = set(id_to_split).intersection(labels.index)
    from ml.features import MEASUREMENTS, OBJECT_TYPE, OBSERVATION_COLUMNS, RISK

    allowed = [col for col in OBSERVATION_COLUMNS if col in cdm.columns]
    filtered = cdm.loc[cdm["event_id"].isin(valid_events) & cdm[TIME].ge(2.0), ["event_id", *allowed]].copy()
    # Pre-coerce numeric columns once so extract_features skips per-event pd.to_numeric calls.
    for col in [TIME, RISK, *MEASUREMENTS]:
        if col in filtered.columns and not pd.api.types.is_float_dtype(filtered[col]):
            filtered[col] = pd.to_numeric(filtered[col], errors="coerce").astype("float64")
    if OBJECT_TYPE in filtered.columns:
        filtered[OBJECT_TYPE] = filtered[OBJECT_TYPE].astype(object)

    rows_by_split: dict[str, list[dict[str, Any]]] = {k: [] for k in partitions}
    groups = list(filtered.groupby("event_id", sort=True))
    total = len(groups)
    print(f"[leadtime] Extracting stacked cutoff features for {total} events...", flush=True)
    for idx, (eid, group) in enumerate(groups, 1):
        split_name = id_to_split[int(eid)]
        lbl = labels.loc[int(eid)]
        final_risk = float(lbl["final_risk_log10"])
        dangerous = bool(lbl["dangerous"])
        times = group[TIME].to_numpy(dtype=float)
        for c in CUTOFFS:
            if not (times >= float(c)).any():
                continue
            try:
                feats, _ = extract_features_at_cutoff(group, float(c), DEFAULT_RISK_THRESHOLD)
            except InsufficientHistory:
                continue
            rows_by_split[split_name].append(
                {
                    "event_id": int(eid),
                    "cutoff_days": float(c),
                    "final_risk_log10": final_risk,
                    "dangerous": dangerous,
                    **feats,
                }
            )
        if idx % 2500 == 0 or idx == total:
            print(f"[leadtime]   processed {idx}/{total} events", flush=True)
    tables = {k: pd.DataFrame(v) for k, v in rows_by_split.items()}
    save_joblib(tables, cache)
    return tables


def train_leadtime_models(
    *,
    data_path: Path = RAW / "train_data.zip",
    manifest_path: Path = SPLIT_MANIFEST_PATH,
    output_path: Path = LEADTIME_ARTIFACT_PATH,
) -> dict[str, Any]:
    """Train stacked LightGBM regressor + calibrated XGBoost classifier with cutoff_days feature."""
    checksum = digest(data_path)
    cdm = load_training(data_path)
    labels = make_labels(cdm, DEFAULT_RISK_THRESHOLD)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    partitions = {k: [int(x) for x in v] for k, v in manifest["partitions"].items()}

    tables = _build_stacked_tables(cdm, labels, partitions, checksum)
    train_df = tables["train"]
    val_df = tables["validation"]
    cal_df = tables["calibration"]

    meta_cols = {"event_id", "final_risk_log10", "dangerous"}
    feature_cols = [col for col in train_df.columns if col not in meta_cols]

    x_train = train_df[feature_cols]
    y_train_bin = train_df["dangerous"].to_numpy(dtype=bool)
    y_train_cont = train_df["final_risk_log10"].to_numpy(dtype=float)

    pos_n = int(y_train_bin.sum())
    neg_n = len(y_train_bin) - pos_n
    cls_weight = min(20.0, float(np.sqrt(neg_n / max(1, pos_n))))
    weights_cls = np.where(y_train_bin, cls_weight, 1.0)

    clf = Pipeline(
        [
            ("impute", SimpleImputer(strategy="median", keep_empty_features=True)),
            (
                "model",
                XGBClassifier(
                    n_estimators=180,
                    max_depth=4,
                    learning_rate=0.055,
                    min_child_weight=4,
                    subsample=0.85,
                    colsample_bytree=0.8,
                    reg_lambda=4,
                    n_jobs=4,
                    tree_method="hist",
                    random_state=SEED,
                ),
            ),
        ]
    )
    clf.fit(x_train, y_train_bin, model__sample_weight=weights_cls)

    reg_weights = np.where(y_train_bin, 6.0, 1.0)
    reg = Pipeline(
        [
            ("impute", SimpleImputer(strategy="median", keep_empty_features=True)),
            (
                "model",
                LGBMRegressor(
                    n_estimators=180,
                    num_leaves=23,
                    learning_rate=0.05,
                    min_child_samples=20,
                    subsample=0.85,
                    colsample_bytree=0.8,
                    reg_lambda=3.0,
                    n_jobs=4,
                    random_state=SEED,
                    verbose=-1,
                ),
            ),
        ]
    )
    reg.fit(x_train, np.clip(y_train_cont, -12.0, 0.0), model__sample_weight=reg_weights)

    cal_raw = clf.predict_proba(cal_df[feature_cols])[:, 1]
    calibrator = LogisticRegression(C=1.0, random_state=SEED).fit(
        logit(cal_raw).reshape(-1, 1), cal_df["dangerous"].to_numpy(dtype=bool)
    )
    cal_reg = np.clip(reg.predict(cal_df[feature_cols]), -12.0, 0.0)
    radius = conformal_radius(np.clip(cal_df["final_risk_log10"].to_numpy(dtype=float), -12.0, 0.0), cal_reg, 0.90)

    # Validation matched-FPR threshold per cutoff
    val_raw = clf.predict_proba(val_df[feature_cols])[:, 1]
    val_scores = np.clip(calibrator.predict_proba(logit(val_raw).reshape(-1, 1))[:, 1], CALIBRATION_EPSILON, 1.0 - CALIBRATION_EPSILON)
    thresholds_by_cutoff: dict[int, float] = {}
    for c in CUTOFFS:
        mask = val_df["cutoff_days"].to_numpy(dtype=float) == float(c)
        base_sel = val_df.loc[mask, "risk_latest"].to_numpy(dtype=float) >= DEFAULT_RISK_THRESHOLD
        thresholds_by_cutoff[int(c)] = match_fpr_threshold(
            val_scores[mask],
            val_df.loc[mask, "dangerous"].to_numpy(dtype=bool),
            base_sel,
        )

    payload = {
        "schema_version": 1,
        "dataset_sha256": checksum,
        "features": feature_cols,
        "classifier": clf,
        "calibrator": calibrator,
        "regressor": reg,
        "conformal_radius": float(radius),
        "thresholds_by_cutoff": thresholds_by_cutoff,
        "cutoffs": list(CUTOFFS),
    }
    save_joblib(payload, output_path)
    return payload


def _score_leadtime_frame(artifact: dict[str, Any], frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    x = frame[artifact["features"]]
    raw = artifact["classifier"].predict_proba(x)[:, 1]
    p_high = np.clip(
        artifact["calibrator"].predict_proba(logit(raw).reshape(-1, 1))[:, 1],
        CALIBRATION_EPSILON,
        1.0 - CALIBRATION_EPSILON,
    )
    reg_hat = np.minimum(artifact["regressor"].predict(x), 0.0)
    radius = float(artifact["conformal_radius"])
    return p_high, reg_hat - radius, np.minimum(reg_hat + radius, 0.0)


def _cutoff_bootstrap_metrics(
    *,
    cutoff: int,
    y_true: np.ndarray,
    model_sel: np.ndarray,
    base_sel: np.ndarray,
    n_resamples: int = DEFAULT_BOOTSTRAP_RESAMPLES,
    seed: int = DEFAULT_BOOTSTRAP_SEED,
) -> dict[str, Any]:
    n = len(y_true)
    pos = int(y_true.sum())
    low_power = pos < LOW_POSITIVES_THRESHOLD
    y_b = np.asarray(y_true, dtype=bool)
    ms_b = np.asarray(model_sel, dtype=bool)
    bs_b = np.asarray(base_sel, dtype=bool)

    def _rec(sel: np.ndarray, idx_mat: np.ndarray | None):
        base_d = {
            "sample_size": n, "positive_count": pos, "low_positives_warning": low_power,
            "bootstrap_resamples": n_resamples, "bootstrap_seed": seed,
        }
        if n < 1 or pos < 1 or idx_mat is None:
            return {**base_d, "status": "not_enough_data", "message": "Not enough data", "estimate": None, "ci_95": None}
        est = float((y_b & sel).sum() / pos)
        yi = y_b[idx_mat]
        si = sel[idx_mat]
        den = yi.sum(axis=1)
        vals = np.where(den > 0, (yi & si).sum(axis=1) / np.maximum(den, 1), np.nan)
        fin = vals[np.isfinite(vals)]
        if len(fin) == 0:
            return {**base_d, "status": "not_enough_data", "message": "Not enough data", "estimate": None, "ci_95": None}
        lo, hi = np.quantile(fin, [0.025, 0.975])
        return {**base_d, "status": "ok", "message": None, "estimate": est, "ci_95": [float(lo), float(hi)]}

    idx_mat = np.random.default_rng(seed).integers(0, n, size=(n_resamples, n)) if (n > 0 and pos > 0) else None
    m_missed = int(np.count_nonzero(y_b & ~ms_b))
    m_unnec = int(np.count_nonzero(~y_b & ms_b))
    b_missed = int(np.count_nonzero(y_b & ~bs_b))
    b_unnec = int(np.count_nonzero(~y_b & bs_b))

    ours_rec = _rec(ms_b, idx_mat)
    base_rec = _rec(bs_b, idx_mat)
    pct_flagged = (ours_rec["estimate"] * 100.0) if ours_rec["estimate"] is not None else None
    headline = (
        f"{pct_flagged:.1f}% of dangerous events correctly flagged by T-{cutoff}d at matched false-alarm budget"
        if pct_flagged is not None
        else "Not enough data"
    )
    return {
        "cutoff_days": int(cutoff),
        "n_events": n,
        "n_positive": pos,
        "low_statistical_power": pos < LOW_POSITIVES_THRESHOLD,
        "ours_recall": ours_rec,
        "baseline_recall": base_rec,
        "ours_missed_threats": m_missed,
        "ours_unnecessary": m_unnec,
        "baseline_missed_threats": b_missed,
        "baseline_unnecessary": b_unnec,
        "headline": headline,
    }


def evaluate_leadtime_on_test(
    *,
    artifact: dict[str, Any],
    bundle: dict[str, Any],
    model_version: str,
    data_hash: str,
) -> dict[str, Any]:
    """Evaluate stacked leadtime models on held-out test catalog (all available & common subset)."""
    catalog = bundle["catalog"]
    outcomes = bundle["outcomes"]
    event_ids = sorted(catalog.keys())

    per_event_records: dict[str, dict[str, Any]] = {}
    rows_by_cutoff: dict[int, list[dict[str, Any]]] = {c: [] for c in CUTOFFS}

    for eid in event_ids:
        raw_rows = catalog[eid]
        true_dangerous = bool(outcomes[eid]["dangerous"])
        true_dec = "MANOEUVRE" if true_dangerous else "NO_MANOEUVRE"
        per_event_records[eid] = {"true_dangerous": true_dangerous, "true_dec": true_dec, "cutoffs": {}}
        for c in CUTOFFS:
            try:
                feats, _ = extract_features_at_cutoff(raw_rows, float(c), DEFAULT_RISK_THRESHOLD)
                rows_by_cutoff[c].append({"event_id": eid, "dangerous": true_dangerous, **feats})
                per_event_records[eid]["cutoffs"][c] = {"available": True}
            except InsufficientHistory:
                per_event_records[eid]["cutoffs"][c] = {"available": False}

    # Common subset = test events available at every cutoff c in CUTOFFS
    common_ids = {
        eid
        for eid, rec in per_event_records.items()
        if all(rec["cutoffs"][c]["available"] for c in CUTOFFS)
    }

    all_metrics: list[dict[str, Any]] = []
    common_metrics: list[dict[str, Any]] = []

    for c in CUTOFFS:
        df_c = pd.DataFrame(rows_by_cutoff[c])
        p_high, lo_arr, hi_arr = _score_leadtime_frame(artifact, df_c)
        thr = float(artifact["thresholds_by_cutoff"][int(c)])
        model_sel = p_high >= thr
        base_sel = df_c["risk_latest"].to_numpy(dtype=float) >= DEFAULT_RISK_THRESHOLD
        y_true = df_c["dangerous"].to_numpy(dtype=bool)

        for idx, eid in enumerate(df_c["event_id"].tolist()):
            per_event_records[eid]["cutoffs"][c].update(
                decision="MANOEUVRE" if model_sel[idx] else "NO_MANOEUVRE",
                p_high=float(p_high[idx]),
                interval=[float(lo_arr[idx]), float(hi_arr[idx])],
                threshold=thr,
            )

        all_metrics.append(_cutoff_bootstrap_metrics(cutoff=c, y_true=y_true, model_sel=model_sel, base_sel=base_sel))

        cmask = df_c["event_id"].isin(common_ids).to_numpy(dtype=bool)
        if cmask.any():
            common_metrics.append(
                _cutoff_bootstrap_metrics(
                    cutoff=c,
                    y_true=y_true[cmask],
                    model_sel=model_sel[cmask],
                    base_sel=base_sel[cmask],
                )
            )

    stable_dist = {str(c): 0 for c in CUTOFFS}
    correct_dist = {str(c): 0 for c in CUTOFFS}
    for rec in per_event_records.values():
        if not rec["true_dangerous"]:
            continue
        seq = [
            (c, rec["cutoffs"][c].get("decision", "NO_MANOEUVRE"), rec["cutoffs"][c]["available"])
            for c in CUTOFFS
        ]
        es = compute_earliest_stable(seq)
        ec = compute_earliest_correct(seq, rec["true_dec"])
        if es is not None:
            stable_dist[str(es)] += 1
        if ec is not None:
            correct_dist[str(ec)] += 1

    return {
        "model_version": model_version,
        "data_hash": data_hash,
        "cutoffs": list(CUTOFFS),
        "n_test_events": len(event_ids),
        "n_common_events": len(common_ids),
        "all_available": all_metrics,
        "common_subset": common_metrics,
        "earliest_stable_distribution": stable_dist,
        "earliest_correct_distribution": correct_dist,
        "honesty_note": "Earlier cutoffs have fewer available events (common subset holds event composition fixed).",
        "advisory_notice": "Recommendation only. An operator approves every action.",
    }


def predict_event_leadtime(
    *,
    event_id: str,
    rows: pd.DataFrame,
    artifact: dict[str, Any],
) -> dict[str, Any]:
    """Score one held-out event across all cutoffs c in {6,5,4,3,2}."""
    cutoff_items: list[dict[str, Any]] = []
    seq: list[tuple[int, str, bool]] = []

    for c in CUTOFFS:
        try:
            feats, _ = extract_features_at_cutoff(rows, float(c), DEFAULT_RISK_THRESHOLD)
            df = pd.DataFrame([feats], columns=artifact["features"], dtype=float)
            p_arr, lo_arr, hi_arr = _score_leadtime_frame(artifact, df)
            p_high = float(p_arr[0])
            thr = float(artifact["thresholds_by_cutoff"][int(c)])
            dec = "MANOEUVRE" if p_high >= thr else "NO_MANOEUVRE"
            cutoff_items.append(
                {
                    "c": int(c),
                    "available": True,
                    "decision": dec,
                    "p_high": p_high,
                    "interval": [float(lo_arr[0]), float(hi_arr[0])],
                    "threshold": thr,
                }
            )
            seq.append((int(c), dec, True))
        except InsufficientHistory:
            cutoff_items.append(
                {
                    "c": int(c),
                    "available": False,
                    "decision": None,
                    "p_high": None,
                    "interval": None,
                    "threshold": None,
                }
            )
            seq.append((int(c), "NO_MANOEUVRE", False))

    return {
        "event_id": event_id,
        "cutoffs": cutoff_items,
        "earliest_stable": compute_earliest_stable(seq),
        "flips": compute_flip_count(seq),
        "advisory_notice": "Recommendation only. An operator approves every action.",
    }
