"""Model lifecycle, held-out event views and auditable inference."""

from functools import lru_cache
import logging
from pathlib import Path
import sqlite3

import joblib
import numpy as np
import pandas as pd

from app.audit import AuditDecisionConflict, DecisionAudit
from app.errors import ServiceError
from app.model_release import load_classifier_release
from app.provenance import observation_provenance
from app.schemas import StabilityMetrics, StabilitySummary
from ml.evaluation import choose_threshold, decisions
from ml.features import HORIZONS, RISK, TIME, InsufficientHistory, eligible_rows, probability
from ml.inference import Explainer, predict
from ml.stability import DEFAULT_RATIOS, DEFAULT_SEED, QUALITY_CODES, assess

LOGGER = logging.getLogger(__name__)
UNCERTAINTY_CODES = frozenset({"WIDE_PREDICTION_INTERVAL", "INTERVAL_CROSSES_RISK_THRESHOLD"})


def finite(value: float) -> float | None:
    return float(value) if pd.notna(value) and np.isfinite(value) else None


class OrbitGuard:
    def __init__(self, artifact: Path, database: Path, stability_metrics: Path | None = None,
                 classifier_release: Path | None = None):
        self.bundle = None
        self.audit = None
        self.explainers = {}
        self.index = {}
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
            except Exception:
                self.bundle = None
                self.explainers = {}
                self.index = {}
                self.locked_classifier_metrics = None
                LOGGER.exception("Failed loading OrbitGuard artifact")
        try:
            self.audit = DecisionAudit(database)
        except (OSError, sqlite3.Error):
            LOGGER.exception("Decision audit database is unavailable")

    @property
    def available_horizons(self) -> list[int]:
        return sorted(self.bundle["models"]) if self.bundle else []

    def ready(self) -> dict:
        if self.bundle is None:
            raise ServiceError(503, "MODEL_UNAVAILABLE", "Trained model and replay artifacts are unavailable.")
        return self.bundle

    def model(self, horizon: int) -> dict:
        if horizon not in HORIZONS:
            raise ServiceError(422, "INVALID_HORIZON", "Supported horizons are 48, 72, 96 and 120 hours.")
        model = self.ready()["models"].get(horizon)
        if model is None:
            raise ServiceError(503, "HORIZON_UNAVAILABLE", f"No trained artifact for the {horizon}-hour horizon.")
        return model

    def rows(self, event_id: str) -> pd.DataFrame:
        rows = self.ready()["catalog"].get(event_id)
        if rows is None:
            raise ServiceError(404, "EVENT_NOT_FOUND", "The held-out replay event was not found.")
        return rows

    def event_index(self, horizon: int) -> dict[str, dict]:
        threshold = self.model(horizon)["risk_threshold"]
        catalog = self.ready()["catalog"]
        index = {}
        for event_id, rows in catalog.items():
            days = rows[TIME].to_numpy(dtype=float)
            risks = rows[RISK].to_numpy(dtype=float)
            eligible = days >= horizon / 24
            valid = np.flatnonzero(eligible & np.isfinite(risks) & (risks <= 0))
            if len(valid):
                latest = valid[-1]
                index[event_id] = {"event_id": event_id, "eligible_cdm_count": int(eligible.sum()),
                                   "latest_observed_risk_log10": float(risks[latest]),
                                   "latest_observed_risk_probability": probability(risks[latest]),
                                   "latest_observation_time_to_tca_hours": float(days[latest] * 24),
                                   "latest_risk_elevated": bool(risks[latest] >= threshold)}
        return index

    def events(self, horizon: int, q: str, risk: str, offset: int, limit: int) -> dict:
        self.model(horizon)
        items = [item for item in self.index[horizon].values() if q.casefold() in item["event_id"].casefold()
                 and (risk == "all" or item["latest_risk_elevated"] == (risk == "elevated"))]
        return {"horizon_hours": horizon, "total": len(items), "offset": offset, "limit": limit,
                "items": items[offset:offset + limit]}

    def history(self, event_id: str, horizon: int) -> dict:
        self.model(horizon)
        self.rows(event_id)
        if event_id not in self.index[horizon]:
            raise ServiceError(422, "INSUFFICIENT_HISTORY", "No usable risk observation before this cutoff.")
        rows = eligible_rows(self.rows(event_id), horizon)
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
                  ratios: tuple[float, ...] = DEFAULT_RATIOS, rows: pd.DataFrame | None = None) -> dict:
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
            rules = {"agreement_threshold": 1., "width_threshold_log10": 4.,
                     "source": "Fallback review rules while matched development metrics are unavailable"}
        try:
            return assess(model, event_id, self.rows(event_id) if rows is None else rows, rules, seed, ratios)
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

    def prepare_prediction(self, event_id: str, horizon: int, explain: bool, rows: pd.DataFrame | None) -> dict:
        self.model(horizon)
        if rows is not None:
            prediction = self.compute(event_id, horizon, rows, explain)
            report = self.stability(event_id, horizon, ratios=(), rows=rows)
        else:
            prediction = self.catalog_prediction(event_id, horizon, explain)
            report = self.catalog_stability(event_id, horizon)
        summary = StabilitySummary.model_validate(report).model_dump()
        warnings = prediction["data_quality_warnings"]
        flags = warnings + summary["review_reasons"]
        uncertainty = [code for code in warnings if code in UNCERTAINTY_CODES]
        review = {
            "mandatory_human_approval": True,
            "priority_review": summary["human_review_required"],
            "stability_lab_review_required": summary["human_review_required"],
            "uncertainty_warning": bool(uncertainty),
            "uncertainty_warning_codes": uncertainty,
            "data_quality_warnings": [code for code in warnings if code in QUALITY_CODES],
            "reasons": list(dict.fromkeys(flags)),
            "recommendation": prediction["recommendation"],
            "dangerous_event_probability": prediction["dangerous_event_probability"],
            "observation_stability": summary["observation_stability"],
            "recommendation_confidence": prediction["recommendation_confidence"],
        }
        return {**prediction, "stability": summary, "data_quality_warnings": flags,
                "human_review_required": bool(flags), "review": review}

    def prediction(self, event_id: str, horizon: int, explain: bool = True,
                   rows: pd.DataFrame | None = None) -> dict:
        prediction = self.prepare_prediction(event_id, horizon, explain, rows)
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
        label = self.ready()["outcomes"][event_id]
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
                "physical_risk_threshold_log10": self.model(48)["risk_threshold"], "target": "final_recorded_cdm_risk"}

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
