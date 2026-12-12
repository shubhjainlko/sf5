"""Model lifecycle, held-out event views and auditable inference."""

from functools import lru_cache
import logging
from pathlib import Path
import sqlite3

import joblib
import numpy as np
import pandas as pd

from app.audit import AuditDecisionConflict, DecisionAudit
from app.schemas import StabilityMetrics, StabilitySummary
from ml.evaluation import choose_threshold, decisions
from ml.features import HORIZONS, RISK, TIME, InsufficientHistory, eligible_rows, probability
from ml.inference import Explainer, predict
from ml.stability import DEFAULT_RATIOS, DEFAULT_SEED, assess

LOGGER = logging.getLogger(__name__)


class ServiceError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status = status
        self.code = code
        self.message = message


def finite(value: float) -> float | None:
    return float(value) if pd.notna(value) and np.isfinite(value) else None


class OrbitGuard:
    def __init__(self, artifact: Path, database: Path, stability_metrics: Path | None = None):
        self.bundle = None
        self.audit = None
        self.explainers = {}
        self.index = {}
        self.stability_metrics = None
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
                self.bundle = bundle
                self.explainers = {horizon: Explainer(model) for horizon, model in bundle["models"].items()}
                self.index = {horizon: self.event_index(horizon) for horizon in self.available_horizons}
            except Exception:
                self.bundle = None
                self.explainers = {}
                self.index = {}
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

    def record(self, prediction: dict, source: str) -> dict:
        if self.audit is None:
            raise ServiceError(503, "AUDIT_UNAVAILABLE", "The decision audit database is unavailable.")
        try:
            audit_id = self.audit.record(prediction, source)
        except sqlite3.Error as error:
            LOGGER.exception("Failed to record advisory decision")
            raise ServiceError(503, "AUDIT_UNAVAILABLE", "The decision could not be recorded.") from error
        return {**prediction, "audit_id": audit_id}

    def prediction(self, event_id: str, horizon: int, explain: bool = True,
                   rows: pd.DataFrame | None = None) -> dict:
        self.model(horizon)
        if rows is not None:
            prediction = self.compute(event_id, horizon, rows, explain)
            report = self.stability(event_id, horizon, ratios=(), rows=rows)
            source = "submitted_cdms"
        else:
            prediction = self.catalog_prediction(event_id, horizon, explain)
            report = self.catalog_stability(event_id, horizon)
            source = "held_out_replay"
        summary = StabilitySummary.model_validate(report).model_dump()
        flags = prediction["data_quality_warnings"] + summary["review_reasons"]
        return self.record({**prediction, "stability": summary, "data_quality_warnings": flags,
                            "human_review_required": bool(flags)}, source)

    def operator_decision(self, audit_id: int, action: str | None = None,
                          decision: str | None = None, reason: str | None = None) -> dict:
        if self.audit is None:
            raise ServiceError(503, "AUDIT_UNAVAILABLE", "The decision audit database is unavailable.")
        try:
            if action is None:
                record = self.audit.operator_record(audit_id)
            else:
                record = self.audit.adjudicate(audit_id, action, decision, reason)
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
        self.rows(event_id)
        return {"event_id": event_id, "forecasts": [
            {"horizon_hours": horizon, "status": "ready",
             "prediction": self.prediction(event_id, horizon, explain=False)}
            if event_id in self.index[horizon] else
            {"horizon_hours": horizon, "status": "insufficient_history", "prediction": None}
            for horizon in self.available_horizons]}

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
        }
