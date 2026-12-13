"""Model lifecycle, held-out event views and auditable inference."""

from functools import lru_cache
from hashlib import sha256
from io import BytesIO
import json
import logging
from pathlib import Path
import sqlite3
from threading import Lock

import joblib
import numpy as np
import pandas as pd

from app.audit import AuditDecisionConflict, DecisionAudit
from app.demo_presets import post_cutoff_cdms_for_event, resolve_demo_presets
from app.errors import ServiceError
from app.model_release import load_classifier_release
from app.provenance import observation_provenance
from app.schemas import StabilityMetrics, StabilitySummary
from ml.data import RAW, ROOT, digest, load_training, make_labels
from ml.evaluation import choose_threshold, decisions
from ml.features import (
    DEFAULT_RISK_THRESHOLD, HORIZONS, RISK, TIME, InsufficientHistory,
    assess_telemetry_quality, eligible_rows, extract_features, probability,
)
from ml.inference import Explainer, forecast_frame, predict, risk_estimates
from ml.leadtime import (
    CUTOFFS,
    LEADTIME_ARTIFACT_PATH,
    evaluate_leadtime_on_test,
    predict_event_leadtime,
)
from ml.policies import (
    POLICY_MODELS_DIR,
    _sorted_residuals_by_cdm_bin,
    dataset_hash,
    evaluate_policy_on_test,
    load_policies,
    predict_policy_for_event,
    resolve_policy,
)
from ml.stability import (
    DEFAULT_RATIOS,
    DEFAULT_REVIEW_CUTOFF,
    DEFAULT_SEED,
    QUALITY_CODES,
    assess,
    canonical_stability_label,
    compute_confidence_band,
)
from ml.selective import (
    SELECTIVE_ARTIFACT_PATH,
    compute_uncertainty_signals,
    evaluate_selective_on_test,
    fit_operating_point_on_validation,
    predict_trust_from_signals,
    risk_coverage_curve,
)
from ml.workload import (
    DEFAULT_TARGETS,
    bootstrap_workload,
    extract_test_scores_for_policy,
    gain_curve,
    simulate_capacity,
)

LOGGER = logging.getLogger(__name__)
UNCERTAINTY_CODES = frozenset({"WIDE_PREDICTION_INTERVAL", "INTERVAL_CROSSES_RISK_THRESHOLD"})


def finite(value: float) -> float | None:
    return float(value) if pd.notna(value) and np.isfinite(value) else None


class OrbitGuard:
    def __init__(self, artifact: Path, database: Path, stability_metrics: Path | None = None,
                 classifier_release: Path | None = None):
        self.artifact_path = artifact
        self.bundle = None
        self.audit = None
        self.explainers = {}
        self.index = {}
        self.demo_presets: dict[str, str] | None = None
        self.demo_preset_sources: dict[str, str] = {}
        self.demo_catalog: dict[str, pd.DataFrame] = {}
        self.demo_outcomes: dict[str, dict] = {}
        self.demo_post_cutoff: dict[str, list[dict]] = {}
        self.demo_index: dict[str, dict] = {}
        self._workload_scores_cache = {}
        self._policy_residuals = None
        self._policy_residuals_lock = Lock()
        self.leadtime_artifact = None
        self.selective_predictor = None
        self.selective_fingerprint = "heuristic-v1"
        self.default_trust_cutoff = 0.50
        self.policy_models_dir = artifact.parent / POLICY_MODELS_DIR.name
        self.stability_metrics = None
        self.locked_classifier_metrics = None
        self.classifier_release_status = "legacy" if classifier_release is None else "fallback"
        if stability_metrics is not None and stability_metrics.is_file():
            try:
                self.stability_metrics = StabilityMetrics.model_validate_json(
                    stability_metrics.read_text(encoding="utf-8")).model_dump()
            except (OSError, ValueError):
                LOGGER.exception("Failed loading stability benchmark")
        if artifact.is_file():
            try:
                bundle = joblib.load(artifact)
                if bundle["schema_version"] != 1 or 48 not in bundle["models"]:
                    raise ValueError("The artifact schema or default horizon is incompatible")
                if bundle["catalog"].keys() != bundle["outcomes"].keys():
                    raise ValueError("Replay histories and outcomes contain different event IDs")
                release_explainer = None
                if classifier_release is not None:
                    try:
                        model, release_explainer, self.locked_classifier_metrics = load_classifier_release(
                            classifier_release, artifact, bundle["models"][48])
                        bundle["models"][48] = model
                        self.classifier_release_status = "active"
                        LOGGER.info("Activated classifier release %s", model["version"])
                    except Exception:
                        LOGGER.exception("Classifier release validation failed; serving the verified base bundle")
                self.bundle = bundle
                self.explainers = {horizon: release_explainer if horizon == 48 and release_explainer else Explainer(model)
                                   for horizon, model in bundle["models"].items()}
                self.index = {horizon: self.event_index(horizon) for horizon in self.available_horizons}
                if 48 in self.index:
                    resolved = resolve_demo_presets(self)
                    self.demo_presets = resolved["presets"]
                    self.demo_preset_sources = resolved["sources"]
                    self.demo_catalog = resolved["demo_catalog"]
                    self.demo_outcomes = resolved["demo_outcomes"]
                    self.demo_post_cutoff = resolved["demo_post_cutoff"]
                    self.demo_index = resolved["demo_index"]
            except Exception:
                self.bundle = None
                self.explainers = {}
                self.index = {}
                self.demo_presets = None
                self.demo_preset_sources = {}
                self.demo_catalog = {}
                self.demo_outcomes = {}
                self.demo_post_cutoff = {}
                self.demo_index = {}
                self.locked_classifier_metrics = None
                LOGGER.exception("Failed loading OrbitGuard artifact")
        else:
            LOGGER.warning("Serving bundle is missing at %s", artifact)
        if self.bundle is not None:
            self._load_optional_models(artifact.parent)
        try:
            self.audit = DecisionAudit(database)
        except (OSError, sqlite3.Error):
            LOGGER.exception("Decision audit database is unavailable")

    def _load_optional_models(self, directory: Path) -> None:
        """Activate trusted local optional bundles against the serving model and archive."""
        archive_digest = self.ready().get("audit", {}).get("sha256")
        leadtime_path = directory / LEADTIME_ARTIFACT_PATH.name
        if leadtime_path.is_file():
            try:
                artifact = joblib.load(leadtime_path)
                if (artifact["schema_version"] != 1 or not archive_digest
                        or artifact["dataset_sha256"] != archive_digest
                        or tuple(artifact["cutoffs"]) != CUTOFFS
                        or set(artifact["thresholds_by_cutoff"]) != set(CUTOFFS)):
                    raise ValueError("Lead-time bundle differs from the serving dataset or cutoff schema")
                self.leadtime_artifact = artifact
            except Exception:
                LOGGER.exception("Failed loading lead-time artifact")
        selective_path = directory / SELECTIVE_ARTIFACT_PATH.name
        if selective_path.is_file():
            try:
                raw = selective_path.read_bytes()
                artifact = joblib.load(BytesIO(raw))
                if (artifact["schema_version"] != 1 or artifact["model_version"] != self.model(48)["version"]
                        or artifact["predictor"] is None
                        or artifact.get("dataset_sha256", archive_digest) != archive_digest):
                    raise ValueError("Selective predictor differs from the active 48h model or dataset")
                point = fit_operating_point_on_validation(
                    val_trust=artifact["oof_trust"], val_errors=artifact["oof_errors"],
                    val_missed=artifact["oof_missed"], max_escalation_rate=0.20,
                )
                self.default_trust_cutoff = float(point["trust_cutoff"])
                self.selective_predictor = artifact
                self.selective_fingerprint = sha256(raw).hexdigest()
            except Exception:
                LOGGER.exception("Failed loading selective error predictor")

    @property
    def available_horizons(self) -> list[int]:
        return sorted(self.bundle["models"]) if self.bundle else []

    def ready(self) -> dict:
        if self.bundle is None:
            raise ServiceError(503, "MODEL_UNAVAILABLE", "Trained model and replay artifacts are unavailable.")
        return self.bundle

    def provenance_summary(self) -> dict:
        if self.bundle is None:
            return {
                "dataset_label": "Unavailable",
                "is_synthetic": False,
                "events_total": 0,
                "eligible_events_total": 0,
            }
        audit_meta = self.bundle.get("audit") or {}
        records = int(audit_meta.get("records") or 0)
        events = int(audit_meta.get("events_total") or audit_meta.get("events") or len(self.bundle.get("catalog", {})))
        is_authentic = (records, events) == (162634, 13154)
        label = str(audit_meta.get("dataset_label") or ("ESA Kelvins Zenodo 4463683" if is_authentic else "Synthetic Kelvins Fixture"))
        is_syn = bool(audit_meta.get("is_synthetic", not is_authentic))
        elig_total = audit_meta.get("eligible_events_total")
        if elig_total is None:
            elig_total = sum(
                1
                for eid, out in (self.bundle.get("outcomes") or {}).items()
                if float(out.get("final_time_to_tca_hours", 48.0)) < 24.0
                and eid in self.bundle.get("catalog", {})
                and float(self.bundle["catalog"][eid][TIME].max()) >= 2.0
            )
        return {
            "dataset_label": label,
            "is_synthetic": is_syn,
            "events_total": int(events),
            "eligible_events_total": int(elig_total),
        }

    def model(self, horizon: int) -> dict:
        if horizon not in HORIZONS:
            raise ServiceError(422, "INVALID_HORIZON", "Supported horizons are 48, 72, 96 and 120 hours.")
        model = self.ready()["models"].get(horizon)
        if model is None:
            raise ServiceError(503, "HORIZON_UNAVAILABLE", f"No trained artifact for the {horizon}-hour horizon.")
        return model

    def rows(self, event_id: str) -> pd.DataFrame:
        bundle = self.ready()
        rows = bundle["catalog"].get(event_id)
        if rows is None:
            rows = self.demo_catalog.get(event_id)
        if rows is None:
            raise ServiceError(404, "EVENT_NOT_FOUND", "The held-out replay event was not found.")
        return rows

    def event_index(self, horizon: int) -> dict[str, dict]:
        model = self.model(horizon)
        threshold = model["risk_threshold"]
        catalog = self.ready()["catalog"]
        index: dict[str, dict] = {}
        feature_rows: list[dict[str, float]] = []
        valid_ids: list[str] = []
        for event_id, rows in catalog.items():
            days = rows[TIME].to_numpy(dtype=float)
            risks = rows[RISK].to_numpy(dtype=float)
            eligible = days >= horizon / 24
            valid = np.flatnonzero(eligible & np.isfinite(risks) & (risks <= 0))
            if len(valid):
                latest = valid[-1]
                index[event_id] = {
                    "event_id": event_id,
                    "eligible_cdm_count": int(eligible.sum()),
                    "latest_observed_risk_log10": float(risks[latest]),
                    "latest_observed_risk_probability": probability(risks[latest]),
                    "latest_observation_time_to_tca_hours": float(days[latest] * 24),
                    "latest_risk_elevated": bool(risks[latest] >= threshold),
                    "priority_rank": None,
                    "priority_score": None,
                }
                if horizon == 48:
                    try:
                        feature_rows.append(extract_features(rows, horizon, threshold).values)
                        valid_ids.append(event_id)
                    except InsufficientHistory:
                        pass
        if horizon == 48 and valid_ids:
            frame = pd.DataFrame(feature_rows, index=valid_ids, columns=model["features"], dtype=float)
            if model["risk_threshold"] == DEFAULT_RISK_THRESHOLD and len(valid_ids) == len(catalog):
                self.bundle["_catalog_features_48"] = frame
            forecast = forecast_frame(model, frame)
            scores = forecast.score
            for event_id, estimate in zip(valid_ids, forecast.estimates[model["risk_model"]]):
                index[event_id]["predicted_final_risk_log10"] = float(estimate)
            ranked = sorted(
                zip(valid_ids, scores),
                key=lambda item: (-float(item[1]), item[0]),
            )
            for rank_idx, (eid, score_val) in enumerate(ranked, start=1):
                index[eid]["priority_rank"] = rank_idx
                index[eid]["priority_score"] = float(score_val)
        return index

    def events(self, horizon: int, q: str, risk: str, offset: int, limit: int,
               advisory: str | None = None, decision_threshold: float | None = None) -> dict:
        model = self.model(horizon)
        if advisory is not None and horizon != 48:
            raise ServiceError(422, "INVALID_HORIZON", "Catalog advisory filtering is available at 48 hours.")
        threshold = model["decision_threshold"] if decision_threshold is None else decision_threshold
        catalog = self.index[horizon].values()
        catalogue_count = None
        if horizon == 48:
            catalogue_count = sum(item["priority_score"] is not None and item["priority_score"] >= threshold
                                  for item in catalog)
        query_folded = q.casefold()
        items = [item for item in catalog if query_folded in item["event_id"].casefold()
                 and (risk == "all" or item["latest_risk_elevated"] == (risk == "elevated"))]
        if query_folded:
            for item in self.demo_index.values():
                if (
                    query_folded in item["event_id"].casefold()
                    and (risk == "all" or item["latest_risk_elevated"] == (risk == "elevated"))
                ):
                    items.append(item)
        if advisory is not None:
            items = [item for item in items if item["priority_score"] is not None
                     and (item["priority_score"] >= threshold) == (advisory == "manoeuvre")]
        presets_payload = (
            {**self.demo_presets, "sources": self.demo_preset_sources}
            if self.demo_presets is not None
            else None
        )
        return {"horizon_hours": horizon, "total": len(items), "offset": offset, "limit": limit,
                "demo_presets": presets_payload, "items": items[offset:offset + limit],
                "advisory_manoeuvre_count": catalogue_count}

    def history(self, event_id: str, horizon: int) -> dict:
        self.model(horizon)
        raw_rows = self.rows(event_id)
        if event_id not in self.index[horizon] and event_id not in self.demo_catalog:
            raise ServiceError(422, "INSUFFICIENT_HISTORY", "No usable risk observation before this cutoff.")
        rows = eligible_rows(raw_rows, horizon)
        if rows.empty or not (rows[RISK].notna() & rows[RISK].le(0)).any():
            raise ServiceError(422, "INSUFFICIENT_HISTORY", "No usable risk observation before this cutoff.")
        items = []
        for row in rows.itertuples(index=False):
            value = finite(row.risk)
            items.append({"time_to_tca_hours": row.time_to_tca * 24, "risk_log10": value,
                          "risk_probability": probability(value) if value is not None else None,
                          "miss_distance_m": finite(row.miss_distance), "relative_speed_mps": finite(row.relative_speed)})
        return {"event_id": event_id, "horizon_hours": horizon,
                "cutoff_time_to_tca_hours": horizon, "items": items}

    def compute(self, event_id: str, horizon: int, rows: pd.DataFrame, explain: bool) -> dict:
        model = self.model(horizon)
        try:
            result, _ = predict(model, event_id, rows, self.explainers[horizon] if explain else None)
        except InsufficientHistory as error:
            raise ServiceError(422, "INSUFFICIENT_HISTORY", str(error)) from error
        return result

    def stability(self, event_id: str, horizon: int, seed: int = DEFAULT_SEED,
                  ratios: tuple[float, ...] = DEFAULT_RATIOS, rows: pd.DataFrame | None = None,
                  cost_ratio: float | None = None) -> dict:
        model = self.model(horizon)
        metrics = self.stability_metrics or {}
        replay = metrics.get("frozen_v1_replay", {}).get(str(horizon), {})
        rules = metrics.get("review_rules", {}).get(str(horizon)) if replay.get("model_version") == model["version"] else None
        if rules is None and replay.get("model_version") == model.get("regression_model_version"):
            prior = metrics.get("review_rules", {}).get(str(horizon))
            if prior is not None:
                rules = {**prior, "source": "Historical review rules carried forward with the retained 48h interval. "
                                            "Phase 4 classifier review performance is unmeasured."}
        if rules is None:
            rules = {"agreement_threshold": DEFAULT_REVIEW_CUTOFF, "width_threshold_log10": 4.,
                     "source": "Canonical Phase 1 stability rules (0.80 agreement cutoff)"}
        try:
            report = assess(
                model,
                event_id,
                self.rows(event_id) if rows is None else rows,
                rules,
                seed,
                ratios,
                cost_ratio=cost_ratio,
            )
            if "scenarios" not in report:
                report["scenarios"] = report["observation_scenarios"]
            return report
        except InsufficientHistory as error:
            raise ServiceError(422, "INSUFFICIENT_HISTORY", str(error)) from error

    @lru_cache(maxsize=128)
    def catalog_prediction(self, event_id: str, horizon: int, explain: bool) -> dict:
        return self.compute(event_id, horizon, self.rows(event_id), explain)

    @lru_cache(maxsize=128)
    def catalog_stability(self, event_id: str, horizon: int) -> dict:
        return self.stability(event_id, horizon)

    def audit_store(self) -> DecisionAudit:
        if self.audit is None:
            raise ServiceError(503, "AUDIT_UNAVAILABLE", "The decision audit database is unavailable.")
        return self.audit

    def record(self, prediction: dict, source: str, rows: pd.DataFrame) -> dict:
        audit = self.audit_store()
        try:
            audit_id = audit.record(prediction, source, observation_provenance(rows, prediction["horizon_hours"]))
        except sqlite3.Error as error:
            LOGGER.exception("Failed to record advisory decision")
            raise ServiceError(503, "AUDIT_UNAVAILABLE", "The decision could not be recorded.") from error
        return {**prediction, "audit_id": audit_id}

    def prepare_prediction(self, event_id: str, horizon: int, explain: bool, rows: pd.DataFrame | None,
                           cost_ratio: float | None = None) -> dict:
        self.model(horizon)
        raw_rows = self.rows(event_id) if rows is None else rows
        if rows is not None:
            prediction = self.compute(event_id, horizon, rows, explain)
            report = self.stability(event_id, horizon, ratios=(), rows=rows, cost_ratio=cost_ratio)
        else:
            prediction = dict(self.catalog_prediction(event_id, horizon, explain))
            if cost_ratio is not None:
                report = self.stability(event_id, horizon, ratios=(), rows=raw_rows, cost_ratio=cost_ratio)
            else:
                report = self.catalog_stability(event_id, horizon)
        if cost_ratio is not None:
            threshold = float(1.0 / (1.0 + cost_ratio))
            score = float(prediction["dangerous_event_probability"])
            manoeuvre = score >= threshold
            prediction = {
                **prediction,
                "decision_threshold": threshold,
                "miss_cost": float(cost_ratio),
                "unnecessary_cost": 1.0,
                "recommendation": "MANOEUVRE" if manoeuvre else "NO_MANOEUVRE",
                "recommendation_confidence": (
                    (score if manoeuvre else 1.0 - score)
                    if prediction.get("recommendation_confidence") is not None
                    else None
                ),
            }
        summary = StabilitySummary.model_validate(report).model_dump()
        warnings = list(prediction["data_quality_warnings"])
        if report.get("cross_model_agreement") and not report["cross_model_agreement"].get("agrees", True):
            if "MODEL_DISAGREEMENT" not in warnings:
                warnings.append("MODEL_DISAGREEMENT")
        flags = list(dict.fromkeys([*warnings, *summary["review_reasons"]]))
        uncertainty = [code for code in warnings if code in UNCERTAINTY_CODES]
        review_flag = bool(summary["review_flag"] or summary["human_review_required"])
        stab_label = summary.get("stability_label") or canonical_stability_label(
            summary["observation_stability"],
            review_flag,
            float(summary.get("review_cutoff", DEFAULT_REVIEW_CUTOFF)),
        )
        conf_band, conf_demoted = compute_confidence_band(
            float(prediction["dangerous_event_probability"]),
            float(prediction["decision_threshold"]),
            str(prediction["recommendation"]),
            review_flag,
        )
        summary["stability_label"] = stab_label
        summary["review_flag"] = review_flag
        summary["confidence_band"] = conf_band
        summary["confidence_demoted"] = conf_demoted

        extracted = extract_features(raw_rows, horizon, float(prediction["physical_risk_threshold_log10"]))
        telemetry_quality = assess_telemetry_quality(extracted.values, review_flag=review_flag)

        review = {
            "mandatory_human_approval": True,
            "priority_review": review_flag,
            "stability_lab_review_required": review_flag,
            "uncertainty_warning": bool(uncertainty),
            "uncertainty_warning_codes": uncertainty,
            "data_quality_warnings": [code for code in warnings if code in QUALITY_CODES],
            "reasons": flags,
            "recommendation": prediction["recommendation"],
            "dangerous_event_probability": prediction["dangerous_event_probability"],
            "observation_stability": summary["observation_stability"],
            "recommendation_confidence": prediction["recommendation_confidence"],
        }
        trust, outcome, esc_reasons = self._assess_selective(
            rows=raw_rows,
            horizon=horizon,
            p_high=float(prediction["dangerous_event_probability"]),
            decision_threshold=float(prediction["decision_threshold"]),
            risk_threshold=float(prediction["physical_risk_threshold_log10"]),
            prediction=prediction,
            stability_score=summary["observation_stability"],
        )
        return {**prediction, "stability": summary, "data_quality_warnings": flags,
                "human_review_required": bool(flags), "review": review,
                "review_flag": review_flag,
                "stability_label": stab_label,
                "confidence_band": conf_band,
                "confidence_demoted": conf_demoted,
                "telemetry_quality": telemetry_quality,
                "trust": trust, "selective_outcome": outcome, "outcome": outcome, "reasons": esc_reasons}

    def prediction(self, event_id: str, horizon: int, explain: bool = True,
                   rows: pd.DataFrame | None = None, cost_ratio: float | None = None) -> dict:
        prediction = self.prepare_prediction(event_id, horizon, explain, rows, cost_ratio=cost_ratio)
        source = "held_out_replay" if rows is None else "submitted_cdms"
        return self.record(prediction, source, self.rows(event_id) if rows is None else rows)

    def operator_decision(self, audit_id: int, action: str | None = None,
                          decision: str | None = None, reason: str | None = None) -> dict:
        audit = self.audit_store()
        try:
            if action is None:
                record = audit.operator_record(audit_id)
            else:
                record = audit.adjudicate(audit_id, action, decision, reason)
        except AuditDecisionConflict as error:
            raise ServiceError(409, "OPERATOR_DECISION_EXISTS", str(error)) from error
        except ValueError as error:
            raise ServiceError(422, "INVALID_OPERATOR_DECISION", str(error)) from error
        except sqlite3.Error as error:
            LOGGER.exception("Failed to access operator decision")
            raise ServiceError(503, "AUDIT_UNAVAILABLE", "The operator decision could not be accessed.") from error
        if record is None:
            raise ServiceError(404, "AUDIT_RECORD_NOT_FOUND", "The requested audit or operator record does not exist.")
        return record

    def forecast(self, event_id: str) -> dict:
        return self._forecast(event_id, self.rows(event_id), catalog=True)

    def custom_forecast(self, event_id: str, rows: pd.DataFrame, explain: bool = False,
                        raw_file_sha256: str | None = None) -> dict:
        self.ready()
        return self._forecast(event_id, rows, catalog=False, explain=explain, raw_file_sha256=raw_file_sha256)

    def _forecast(self, event_id: str, rows: pd.DataFrame, *, catalog: bool, explain: bool = False,
                  raw_file_sha256: str | None = None) -> dict:
        available = self.available_horizons
        horizons = available if catalog else HORIZONS
        forecasts, ready = [], []
        for horizon in horizons:
            eligible = eligible_rows(rows, horizon)
            risks = eligible.loc[eligible[RISK].le(0), RISK]
            latest = float(risks.iloc[-1]) if not risks.empty else None
            status = "model_unavailable" if horizon not in available else "insufficient_history"
            item = {"horizon_hours": horizon, "status": status, "prediction": None,
                    "eligible_cdm_count": len(eligible), "latest_observed_risk_log10": latest,
                    "persistence_final_risk_log10": latest}
            if latest is not None and horizon in available:
                prediction = self.prepare_prediction(event_id, horizon, explain, None if catalog else eligible)
                provenance = observation_provenance(eligible, horizon, raw_file_sha256)
                item.update(status="ready", prediction=prediction)
                ready.append((prediction, provenance))
            forecasts.append(item)
        if ready:
            audit = self.audit_store()
            source = "held_out_replay" if catalog else "uploaded_csv" if raw_file_sha256 else "submitted_cdms"
            try:
                audit_ids = iter(audit.record_many(ready, source))
            except sqlite3.Error as error:
                LOGGER.exception("Failed to record multi-horizon advisory decisions")
                raise ServiceError(503, "AUDIT_UNAVAILABLE", "The decisions could not be recorded.") from error
            for item in forecasts:
                if item["prediction"] is not None:
                    item["prediction"]["audit_id"] = next(audit_ids)
        return {"event_id": event_id, "forecasts": forecasts}

    def audit_history(self, event_id: str | None, offset: int, limit: int) -> dict:
        audit = self.audit_store()
        try:
            return audit.history(event_id, offset, limit)
        except sqlite3.Error as error:
            LOGGER.exception("Failed to read decision audit history")
            raise ServiceError(503, "AUDIT_UNAVAILABLE", "The decision audit history could not be read.") from error

    def assessment(self, audit_id: int, include_outcome: bool) -> tuple[dict, dict | None]:
        audit = self.audit_store()
        try:
            record = audit.assessment(audit_id)
        except sqlite3.Error as error:
            LOGGER.exception("Failed to read assessment snapshot")
            raise ServiceError(503, "AUDIT_UNAVAILABLE", "The assessment could not be read.") from error
        if record is None:
            raise ServiceError(404, "AUDIT_RECORD_NOT_FOUND", "The requested audit record does not exist.")
        if not include_outcome:
            return record, None
        if record["source"] != "held_out_replay" or not record["outcome_revealed"]:
            raise ServiceError(409, "OUTCOME_NOT_REVEALED", "Reveal the held-out outcome for this advisory first.")
        return record, self.outcome(record["event_id"])

    def outcome(self, event_id: str, audit_id: int | None = None) -> dict:
        self.rows(event_id)
        outcomes = self.ready()["outcomes"]
        label = outcomes.get(event_id) or self.demo_outcomes.get(event_id)
        if label is None:
            raise ServiceError(404, "EVENT_NOT_FOUND", "The held-out replay outcome was not found.")
        if audit_id is not None:
            audit = self.audit_store()
            try:
                matched = audit.reveal_outcome(audit_id, event_id)
            except sqlite3.Error as error:
                LOGGER.exception("Failed to record assessment reveal")
                raise ServiceError(503, "AUDIT_UNAVAILABLE", "The outcome reveal could not be recorded.") from error
            if not matched:
                raise ServiceError(404, "AUDIT_RECORD_NOT_FOUND", "The advisory does not match this held-out event.")
        return {**label, "final_risk_probability": probability(label["final_risk_log10"]),
                "physical_risk_threshold_log10": self.model(48)["risk_threshold"], "target": "final_recorded_cdm_risk",
                "post_cutoff_cdms": post_cutoff_cdms_for_event(event_id, self.demo_post_cutoff)}

    def simulation(self, horizon: int, miss: float, unnecessary: float,
                   thresholds: list[float] | None) -> dict:
        model = self.model(horizon)
        scores, y = model["validation_scores"], model["validation_labels"]
        best = choose_threshold(scores, y, miss, unnecessary)
        bayes = unnecessary / (miss + unnecessary)
        values = sorted(set(thresholds if thresholds is not None else [.01, .025, .05, .1, .2, .5, bayes, best]))
        return {
            "partition": "validation",
            "horizon_hours": horizon,
            "model_version": model["version"],
            "probability_calibration": model["calibration_method"],
            "physical_risk_threshold_log10": model["risk_threshold"],
            "miss_cost": miss, "unnecessary_cost": unnecessary,
            "probability_cost_threshold": bayes,
            "validation_optimal": {"threshold": best, **decisions(y, scores >= best, miss, unnecessary)},
            "points": [{"threshold": value, **decisions(y, scores >= value, miss, unnecessary)} for value in values],
            "validation_source": model.get("validation_source"),
        }

    def _policy_artifact(self, policy: dict, *, include_watch: bool = False) -> dict | None:
        path = self.policy_models_dir / f"clf_{policy['id']}.joblib"
        model = self.model(48)
        if path.is_file():
            try:
                artifact = joblib.load(path)
                if (artifact.get("model_version") in {model["version"], model.get("regression_model_version")}
                        and artifact.get("dataset_sha256") == self.ready()["audit"]["sha256"]
                        and (policy["allow_custom_threshold"] or (
                            artifact.get("red_log10") == policy["red_log10"]
                            and artifact.get("watch_log10") == policy["watch_log10"]))):
                    return artifact
            except Exception:
                LOGGER.exception("Failed loading verified policy artifact %s", path)
        if (policy["red_log10"] == model["risk_threshold"]
                and (not include_watch or policy["watch_log10"] is None)):
            return None
        return {"residual_bins": self.policy_validation_residuals()}

    def policy_validation_residuals(self) -> dict:
        """Reconstruct the policy CDF using the frozen validation partition and regressor."""
        with self._policy_residuals_lock:
            if self._policy_residuals is not None:
                return self._policy_residuals
            model = self.model(48)
            bundle = self.ready()
            archive = RAW / "train_data.zip"
            manifest = ROOT / "registry/metrics/split_manifest.json"
            try:
                if digest(archive) != bundle["audit"]["sha256"]:
                    raise ValueError("Archive checksum differs from the serving model")
                parts = json.loads(manifest.read_text(encoding="utf-8"))["partitions"]
                validation_ids = set(parts["validation"])
                if (set(map(str, parts["test"])) != bundle["catalog"].keys()
                        or validation_ids.intersection(parts["train"] + parts["calibration"] + parts["test"])
                        or len(validation_ids) != bundle["metrics"]["horizons"]["48"]["partition_counts"]["validation"]["events"]):
                    raise ValueError("Split manifest differs from the serving model")
                rows = load_training(archive)
                rows = rows.loc[rows.event_id.isin(validation_ids)]
                labels = make_labels(rows, model["risk_threshold"])
                features = {
                    event_id: extract_features(history, 48, model["risk_threshold"]).values
                    for event_id, history in rows.groupby("event_id")
                }
                frame = pd.DataFrame.from_dict(features, orient="index").reindex(columns=model["features"])
                estimate = risk_estimates(model, frame)[model["risk_model"]]
                residual = labels.loc[frame.index, "final_risk_log10"].to_numpy() - estimate
                self._policy_residuals = _sorted_residuals_by_cdm_bin(residual, frame["cdm_count"].to_numpy())
            except (OSError, ValueError, KeyError) as error:
                LOGGER.exception("Verified policy validation evidence is unavailable")
                raise ServiceError(503, "METRICS_UNAVAILABLE", "Policy validation evidence is unavailable.") from error
            return self._policy_residuals

    def policies_list(self) -> dict:
        return {
            "policies": load_policies(),
            "active_model_version": self.model(48)["version"] if self.bundle else "unavailable",
        }

    def evaluate_policy(
        self,
        *,
        policy_id: str,
        split: str,
        cost_ratio: float,
        red_log10: float | None = None,
        watch_log10: float | None = None,
    ) -> dict:
        if split != "test":
            raise ServiceError(422, "INVALID_SPLIT", "Only held-out test split evaluation is supported.")
        try:
            policy = resolve_policy(policy_id, red_log10=red_log10, watch_log10=watch_log10)
        except ValueError as error:
            raise ServiceError(422, "INVALID_POLICY", str(error)) from error
        model = self.model(48)
        model_version = str(model["version"])
        data_sha = str(self.ready().get("audit", {}).get("sha256") or dataset_hash())
        audit = self.audit_store()
        cached = audit.get_cached_policy_evaluation(
            policy_id=policy["id"],
            model_version=model_version,
            data_hash=data_sha,
            split_name=split,
            cost_ratio=cost_ratio,
            red_log10=policy["red_log10"],
            watch_log10=policy["watch_log10"],
        )
        if cached is not None:
            return cached

        result = evaluate_policy_on_test(
            bundle=self.ready(),
            policy=policy,
            policy_artifact=self._policy_artifact(policy),
            cost_ratio=cost_ratio,
            model_version=model_version,
            data_hash=data_sha,
        )
        return audit.record_policy_evaluation(
            policy_id=policy["id"],
            model_version=model_version,
            data_hash=data_sha,
            split_name=split,
            cost_ratio=cost_ratio,
            red_log10=policy["red_log10"],
            watch_log10=policy["watch_log10"],
            n_events=result["n_events"],
            n_positive=result["n_positive"],
            metrics=result,
        )

    def event_policy_decision(
        self,
        *,
        event_id: str,
        policy_id: str,
        cost_ratio: float,
        red_log10: float | None = None,
        watch_log10: float | None = None,
    ) -> dict:
        try:
            policy = resolve_policy(policy_id, red_log10=red_log10, watch_log10=watch_log10)
        except ValueError as error:
            raise ServiceError(422, "INVALID_POLICY", str(error)) from error
        model = self.model(48)
        rows = self.rows(event_id)
        try:
            res = predict_policy_for_event(
                event_id=event_id,
                rows=rows,
                base_48=model,
                policy=policy,
                policy_artifact=self._policy_artifact(policy, include_watch=True),
                cost_ratio=cost_ratio,
            )
            base_pred = self.catalog_prediction(event_id, 48, False)
            stab = self.catalog_stability(event_id, 48)
            trust, outcome, esc_reasons = self._assess_selective(
                rows=rows,
                horizon=48,
                p_high=float(res["p_high"]),
                decision_threshold=float(res["threshold_used"]),
                risk_threshold=float(res["red_log10"]),
                prediction=base_pred,
                stability_score=stab.get("observation_stability"),
                binary_override=res["decision"],
            )
            return {
                **res,
                "binary_decision": res["decision"],
                "outcome": outcome,
                "trust": trust,
                "reasons": esc_reasons,
            }
        except InsufficientHistory as error:
            raise ServiceError(422, "INSUFFICIENT_HISTORY", str(error)) from error

    def _assess_selective(
        self,
        *,
        rows: pd.DataFrame,
        horizon: int,
        p_high: float,
        decision_threshold: float,
        risk_threshold: float,
        prediction: dict,
        stability_score: float | None,
        binary_override: str | None = None,
    ) -> tuple[float, str, list[dict[str, str]]]:
        extracted = extract_features(rows, horizon, DEFAULT_RISK_THRESHOLD)
        vals = extracted.values
        interval = prediction["prediction_interval"]
        sigmas = [
            vals.get(k, np.nan)
            for k in (
                "t_sigma_r_latest",
                "t_sigma_t_latest",
                "t_sigma_n_latest",
                "c_sigma_r_latest",
                "c_sigma_t_latest",
                "c_sigma_n_latest",
            )
        ]
        signals, reasons = compute_uncertainty_signals(
            p_high=p_high,
            decision_threshold=decision_threshold,
            risk_threshold_log10=risk_threshold,
            lower_log10=float(interval["lower_log10"]),
            upper_log10=float(interval["upper_log10"]),
            direct_log10=float(prediction["predicted_final_risk_log10"]),
            residual_log10=float(prediction["predicted_final_risk_log10"]),
            selected_reg_log10=float(prediction["predicted_final_risk_log10"]),
            stability_score=stability_score,
            cdm_count=int(vals["cdm_count"]),
            sigma_values=sigmas,
        )
        trust = predict_trust_from_signals(self.selective_predictor, signals)
        binary_dec = binary_override or str(prediction["recommendation"])
        if trust < self.default_trust_cutoff:
            outcome = "ESCALATE"
            if not reasons:
                reasons.append({"code": "LOW_TRUST_SCORE", "text": "Overall decision trust below validation cutoff"})
        else:
            outcome = binary_dec
        return trust, outcome, reasons

    def selective_curve(self, *, policy_id: str = "kelvins_esa") -> dict:
        try:
            policy = resolve_policy(policy_id)
        except ValueError as error:
            raise ServiceError(422, "INVALID_POLICY", str(error)) from error
        model = self.model(48)
        model_version = str(model["version"])
        data_sha = str(self.ready().get("audit", {}).get("sha256") or dataset_hash())
        audit = self.audit_store()
        cached = audit.get_cached_selective_run(
            policy_id=policy["id"], model_version=model_version, data_hash=data_sha
        )
        if cached is not None and cached.get("predictor_fingerprint") == self.selective_fingerprint:
            return cached

        res = evaluate_selective_on_test(
            bundle=self.ready(),
            predictor_artifact=self.selective_predictor or {},
            policy=policy,
            policy_artifact=self._policy_artifact(policy),
            cost_ratio=policy["cost_ratio_default"],
        )
        honesty_note = (
            "OrbitGuard trust achieves lower AURC than persistence proxy on this held-out split."
            if res["improvement_observed"]
            else "No improvement observed on this split vs persistence proxy."
        )
        if self.selective_predictor is None:
            honesty_note = f"Trust scores use the heuristic because the fitted predictor is unavailable. {honesty_note}"
        payload = {
            "policy_id": policy["id"],
            "model_version": model_version,
            "n_events": res["n_events"],
            "n_positive": res["n_positive"],
            "low_statistical_power": res["low_statistical_power"],
            "status": res["status"],
            "ours_aurc": res["ours_aurc"],
            "baseline_aurc": res["baseline_aurc"],
            "improvement_observed": res["improvement_observed"],
            "honesty_note": honesty_note,
            "predictor_fingerprint": self.selective_fingerprint,
            "ours_curve": res["ours_curve"],
            "baseline_curve": res["baseline_curve"],
            "advisory_notice": "Recommendation only. An operator approves every action.",
        }
        return audit.record_selective_run(
            policy_id=policy["id"], model_version=model_version, data_hash=data_sha, payload=payload
        )

    def selective_operating_point(
        self,
        *,
        policy_id: str = "kelvins_esa",
        target_missed_rate: float | None = None,
        max_escalation_rate: float | None = None,
    ) -> dict:
        if self.selective_predictor is None:
            raise ServiceError(503, "METRICS_UNAVAILABLE", "Selective error predictor artifact is unavailable.")
        try:
            policy = resolve_policy(policy_id)
        except ValueError as error:
            raise ServiceError(422, "INVALID_POLICY", str(error)) from error

        op = fit_operating_point_on_validation(
            val_trust=self.selective_predictor["oof_trust"],
            val_errors=self.selective_predictor["oof_errors"],
            val_missed=self.selective_predictor["oof_missed"],
            target_missed_rate=target_missed_rate,
            max_escalation_rate=max_escalation_rate,
        )
        res = evaluate_selective_on_test(
            bundle=self.ready(),
            predictor_artifact=self.selective_predictor,
            policy=policy,
            policy_artifact=self._policy_artifact(policy),
            cost_ratio=policy["cost_ratio_default"],
        )
        t_o = res["trust_ours"]
        e_o = res["errors_ours"]
        m_o = res["missed_ours"]
        auto_mask = t_o >= op["trust_cutoff"]
        if not auto_mask.any():
            best_idx = int(np.argmax(t_o))
            auto_mask[best_idx] = True
        test_cov = float(auto_mask.mean())
        return {
            "policy_id": policy["id"],
            "model_version": str(self.model(48)["version"]),
            **op,
            "test_coverage": test_cov,
            "test_escalation_rate": float(1.0 - test_cov),
            "test_error_rate": float(e_o[auto_mask].mean()),
            "test_missed_threat_rate": float(m_o[auto_mask].mean()),
            "advisory_notice": "Recommendation only. An operator approves every action.",
        }

    def workload_summary(self, *, policy_id: str = "kelvins_esa", targets: list[float] | None = None) -> dict:
        try:
            policy = resolve_policy(policy_id)
        except ValueError as error:
            raise ServiceError(422, "INVALID_POLICY", str(error)) from error
        resolved_targets = [float(t) for t in (targets or DEFAULT_TARGETS)]
        if any(not (0.0 < t <= 1.0) for t in resolved_targets):
            raise ServiceError(422, "INVALID_TARGET", "All target recall values must lie in (0, 1].")
        targets_key = ",".join(f"{t:.4f}" for t in resolved_targets)
        model = self.model(48)
        model_version = str(model["version"])
        data_sha = str(self.ready().get("audit", {}).get("sha256") or dataset_hash())
        audit = self.audit_store()
        cached = audit.get_cached_workload_run(
            policy_id=policy["id"],
            model_version=model_version,
            data_hash=data_sha,
            targets_key=targets_key,
        )
        if cached is not None:
            return cached

        event_ids, scores_ours, scores_baseline, y_true = self._workload_scores(policy["id"])
        boot = bootstrap_workload(scores_ours, scores_baseline, y_true, resolved_targets, event_ids=event_ids)
        payload = {
            "policy_id": policy["id"],
            "model_version": model_version,
            "data_hash": data_sha,
            "n_events": boot["n_events"],
            "n_positive": boot["n_positive"],
            "low_statistical_power": boot["low_statistical_power"],
            "status": boot["status"],
            "targets": boot["targets"],
            "advisory_notice": "Recommendation only. An operator approves every action.",
            "dataset_caveats": [
                "Final recorded CDM risk is a proxy label, not an observed collision.",
                "Relative comparison on identical held-out events.",
            ],
        }
        return audit.record_workload_run(
            policy_id=policy["id"],
            model_version=model_version,
            data_hash=data_sha,
            targets_key=targets_key,
            n_events=boot["n_events"],
            n_positive=boot["n_positive"],
            payload=payload,
        )

    def _workload_scores(self, policy_id: str) -> tuple:
        model_version = str(self.model(48)["version"])
        key = f"{policy_id}:{model_version}"
        if key not in self._workload_scores_cache:
            policy = resolve_policy(policy_id)
            self._workload_scores_cache[key] = extract_test_scores_for_policy(
                bundle=self.ready(),
                policy=policy,
                policy_artifact=self._policy_artifact(policy),
            )
        return self._workload_scores_cache[key]

    def workload_gain_curve(self, *, policy_id: str = "kelvins_esa") -> dict:
        summary = self.workload_summary(policy_id=policy_id)
        policy = resolve_policy(policy_id)
        event_ids, scores_ours, scores_baseline, y_true = self._workload_scores(policy["id"])
        ours_pts = gain_curve(scores_ours, y_true, event_ids)
        base_pts = gain_curve(scores_baseline, y_true, event_ids)
        points = [
            {
                "review_fraction": o["review_fraction"],
                "ours_recall": o["recall"],
                "baseline_recall": b["recall"],
                "random_recall": o["random_recall"],
                "events_reviewed": int(o["events_reviewed"]),
            }
            for o, b in zip(ours_pts, base_pts)
        ]
        return {
            "run_id": summary["run_id"],
            "created_at": summary["created_at"],
            "policy_id": policy["id"],
            "model_version": summary["model_version"],
            "n_events": summary["n_events"],
            "n_positive": summary["n_positive"],
            "low_statistical_power": summary["low_statistical_power"],
            "status": summary["status"],
            "tie_handling": "Sorted deterministically by (-score, event_id) with linear averaging across identical-score tie groups.",
            "points": points,
            "advisory_notice": "Recommendation only. An operator approves every action.",
        }

    def workload_simulate(
        self,
        *,
        policy_id: str,
        capacity_fraction: float | None,
        capacity_events_per_day: float | None,
        total_events_per_day: float | None,
        minutes_per_event: float | None,
    ) -> dict:
        try:
            policy = resolve_policy(policy_id)
        except ValueError as error:
            raise ServiceError(422, "INVALID_POLICY", str(error)) from error
        resolved_fraction = (
            float(capacity_fraction)
            if capacity_fraction is not None
            else float(capacity_events_per_day / total_events_per_day)  # validated in schema
        )
        model = self.model(48)
        event_ids, scores_ours, scores_baseline, y_true = self._workload_scores(policy["id"])
        sim = simulate_capacity(
            scores_ours=scores_ours,
            scores_baseline=scores_baseline,
            labels=y_true,
            capacity_fraction=resolved_fraction,
            minutes_per_event=minutes_per_event,
            event_ids=event_ids,
        )
        return {
            "policy_id": policy["id"],
            "model_version": str(model["version"]),
            **sim,
            "advisory_notice": "Recommendation only. An operator approves every action.",
        }

    def leadtime_headline_text(self) -> str | None:
        if self.audit is None:
            return None
        latest = self.audit.latest_leadtime_run()
        if not latest:
            return None
        rows = latest.get("all_available") or []
        preferred = next((r for r in rows if r.get("cutoff_days") == 4 and (r.get("n_positive") or 0) >= 30), None)
        if preferred is None:
            preferred = next((r for r in rows if r.get("cutoff_days") == 3), None) or (rows[0] if rows else None)
        if preferred is None:
            return None
        rec = (preferred.get("ours_recall") or {}).get("estimate")
        if rec is None:
            return None
        return f"{float(rec) * 100.0:.1f}% at T-{int(preferred['cutoff_days'])}d"

    def leadtime_run(self, *, force: bool = False) -> dict:
        bundle = self.ready()
        model_version = str(self.model(48)["version"])
        data_sha = str(bundle.get("audit", {}).get("sha256") or dataset_hash())
        audit = self.audit_store()
        if not force:
            cached = audit.get_cached_leadtime_run(model_version=model_version, data_hash=data_sha)
            if cached is not None:
                return cached
        if self.leadtime_artifact is None:
            raise ServiceError(503, "METRICS_UNAVAILABLE", "Lead-time sweep artifact is unavailable.")
        payload = evaluate_leadtime_on_test(
            artifact=self.leadtime_artifact,
            bundle=bundle,
            model_version=model_version,
            data_hash=data_sha,
        )
        return audit.record_leadtime_run(
            model_version=model_version,
            data_hash=data_sha,
            payload=payload,
        )

    def leadtime_summary(self) -> dict:
        return self.leadtime_run(force=False)

    def event_leadtime(self, event_id: str) -> dict:
        if self.leadtime_artifact is None:
            raise ServiceError(503, "METRICS_UNAVAILABLE", "Lead-time sweep artifact is unavailable.")
        rows = self.rows(event_id)
        return predict_event_leadtime(
            event_id=event_id,
            rows=rows,
            artifact=self.leadtime_artifact,
        )

    def evaluation_summary(self) -> dict:
        bundle = self.ready()
        model_version = str(self.model(48)["version"])
        audit = self.audit_store()
        stored = audit.latest_evaluation_run("esa_eligible_benchmark", split_name="test")
        if stored is not None and stored.get("model_version") == model_version:
            payload = dict(stored["payload"])
            payload["run_id"] = stored["run_id"]
            payload["created_at_utc"] = stored["created_at_utc"]
            payload["evaluated_at_utc"] = payload.get("evaluated_at_utc") or stored["created_at_utc"]
            payload["bootstrap_resamples"] = stored["bootstrap_resamples"]
            payload["bootstrap_seed"] = stored["bootstrap_seed"]
            return payload

        from ml.evaluate import run_and_persist_evaluation

        recorded = run_and_persist_evaluation(
            bundle_path=self.artifact_path,
            db_path=audit.path,
        )
        payload = dict(recorded["payload"])
        payload["run_id"] = recorded["run_id"]
        payload["created_at_utc"] = recorded["created_at_utc"]
        payload["evaluated_at_utc"] = payload.get("evaluated_at_utc") or recorded["created_at_utc"]
        payload["bootstrap_resamples"] = recorded["bootstrap_resamples"]
        payload["bootstrap_seed"] = recorded["bootstrap_seed"]
        return payload
