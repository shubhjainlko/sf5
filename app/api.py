"""Versioned API for the Mission Control frontend."""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request
import pandas as pd

from app.schemas import (
    Dashboard, DataQuality, ErrorResponse, EventForecast, EventHistory, EventId, EventPage, Explanation,
    Metrics, Models, OperatorDecision, OperatorDecisionRequest, Outcome, PredictRequest, Prediction,
    Reliability, Replay, RiskFilter, Simulation, SimulationRequest, StabilityMetrics, StabilityReport, StabilityRequest,
)
from app.service import OrbitGuard, ServiceError
from ml.features import probability
from ml.inference import WARNINGS
from ml.stability import DEFAULT_RATIOS, REVIEW_WARNINGS

router = APIRouter(prefix="/api/v1", responses={
    404: {"model": ErrorResponse, "description": "Unknown held-out event or audit record"},
    422: {"model": ErrorResponse, "description": "Invalid request or insufficient eligible history"},
    503: {"model": ErrorResponse, "description": "Requested models, data or audit storage unavailable"},
})


def service(request: Request) -> OrbitGuard:
    return request.app.state.orbitguard


Backend = Annotated[OrbitGuard, Depends(service)]
HorizonQuery = Annotated[int, Query(description="One of 48, 72, 96 or 120 hours before TCA")]


@router.get("/dashboard", response_model=Dashboard, tags=["Catalog"])
def dashboard(backend: Backend):
    available = backend.available_horizons
    benchmark = backend.bundle["metrics"]["horizons"]["48"] if available else None
    return {"tagline": "Predict Early. Decide Wisely. Protect Space.",
            "status": "ready" if available else "unavailable",
            "available_horizons": available,
            "replay_event_count": len(backend.index[48]) if available else 0,
            "physical_risk_threshold_log10": benchmark["physical_risk_threshold_log10"] if benchmark else None,
            "baseline": benchmark["baseline"] if benchmark else None,
            "classifier": benchmark["classifier"] if benchmark else None}


@router.get("/events", response_model=EventPage, tags=["Catalog"])
def events(backend: Backend, horizon_hours: HorizonQuery = 48,
           q: Annotated[str, Query(max_length=80)] = "", risk: RiskFilter = "all",
           offset: Annotated[int, Query(ge=0)] = 0, limit: Annotated[int, Query(ge=1, le=100)] = 25):
    return backend.events(horizon_hours, q, risk, offset, limit)


@router.get("/events/{event_id}", response_model=Prediction, tags=["Predictions"])
def event(backend: Backend, event_id: EventId, horizon_hours: HorizonQuery = 48,
          include_explanation: bool = True):
    return backend.prediction(event_id, horizon_hours, include_explanation)


@router.get("/events/{event_id}/history", response_model=EventHistory, tags=["Catalog"])
def history(backend: Backend, event_id: EventId, horizon_hours: HorizonQuery = 48):
    return backend.history(event_id, horizon_hours)


@router.post("/predict", response_model=Prediction, tags=["Predictions"])
def predict(payload: PredictRequest, backend: Backend):
    rows = pd.DataFrame([cdm.model_dump() for cdm in payload.observations]) if payload.observations is not None else None
    return backend.prediction(payload.event_id, payload.horizon_hours, payload.include_explanation, rows)


@router.get("/models", response_model=Models, tags=["Benchmark"])
def models(backend: Backend):
    items = []
    for horizon in backend.available_horizons:
        model = backend.model(horizon)
        items.append({"model_version": model["version"], "horizon_hours": horizon,
                      "classifier": model["classifier_name"], "risk_regression": model["risk_model"],
                      "physical_risk_threshold_log10": model["risk_threshold"],
                      "decision_threshold": model["decision_threshold"], "calibration_method": model["calibration_method"],
                      "nominal_coverage": model["coverage"], "features": model["features"]})
    return {"status": "ready" if items else "unavailable", "items": items}


@router.get("/metrics", response_model=Metrics, tags=["Benchmark"])
def metrics(backend: Backend):
    return backend.ready()["metrics"]


@router.get("/events/{event_id}/explanation", response_model=Explanation, tags=["Predictions"])
def explanation(backend: Backend, event_id: EventId, horizon_hours: HorizonQuery = 48):
    backend.model(horizon_hours)
    return backend.catalog_prediction(event_id, horizon_hours, True)["explanation"]


@router.post("/decision/simulate", response_model=Simulation, tags=["Benchmark"])
def simulate(payload: SimulationRequest, backend: Backend):
    return backend.simulation(payload.horizon_hours, payload.miss_cost, payload.unnecessary_cost, payload.thresholds)


@router.get("/events/{event_id}/replay", response_model=Replay, tags=["Replay"])
def replay(backend: Backend, event_id: EventId, horizon_hours: HorizonQuery = 48):
    history_data = backend.history(event_id, horizon_hours)
    prediction = backend.prediction(event_id, horizon_hours)
    return {"history": history_data, "prediction": prediction,
            "baseline_final_risk_log10": prediction["latest_observed_risk_log10"],
            "baseline_final_risk_probability": prediction["latest_observed_risk_probability"],
            "outcome_url": f"/api/v1/events/{event_id}/outcome"}


@router.get("/events/{event_id}/outcome", response_model=Outcome, tags=["Replay"])
def outcome(backend: Backend, event_id: EventId):
    backend.rows(event_id)
    label = backend.ready()["outcomes"][event_id]
    return {**label, "final_risk_probability": probability(label["final_risk_log10"]),
            "physical_risk_threshold_log10": backend.model(48)["risk_threshold"],
            "target": "final_recorded_cdm_risk"}


@router.get("/data-quality", response_model=DataQuality, tags=["Benchmark"])
def data_quality(backend: Backend):
    return {"dataset_audit": backend.ready()["audit"], "warning_definitions": {**WARNINGS, **REVIEW_WARNINGS}}


@router.get("/reliability", response_model=Reliability, tags=["Benchmark"])
def reliability(backend: Backend):
    return {"horizons": backend.ready()["reliability"]}


@router.get("/events/{event_id}/forecast", response_model=EventForecast, tags=["Predictions"])
def forecast(backend: Backend, event_id: EventId):
    return backend.forecast(event_id)


@router.get("/events/{event_id}/stability", response_model=StabilityReport, tags=["Stability Lab"])
def event_stability(backend: Backend, event_id: EventId, horizon_hours: HorizonQuery = 48):
    return backend.catalog_stability(event_id, horizon_hours)


@router.post("/stability/simulate", response_model=StabilityReport, tags=["Stability Lab"])
def simulate_stability(payload: StabilityRequest, backend: Backend):
    rows = pd.DataFrame([cdm.model_dump() for cdm in payload.observations]) if payload.observations is not None else None
    ratios = DEFAULT_RATIOS if payload.cost_ratios is None else tuple(payload.cost_ratios)
    return backend.stability(payload.event_id, payload.horizon_hours, payload.seed, ratios, rows)


@router.get("/stability/metrics", response_model=StabilityMetrics, tags=["Stability Lab"])
def stability_metrics(backend: Backend):
    if backend.stability_metrics is None:
        raise ServiceError(503, "METRICS_UNAVAILABLE", "The Stability Lab evaluation artifact is unavailable.")
    return backend.stability_metrics


AuditId = Annotated[int, Path(ge=1, le=2**63 - 1)]


@router.post("/decisions/{audit_id}/operator", response_model=OperatorDecision, tags=["Operator Audit"],
             responses={409: {"model": ErrorResponse, "description": "An operator decision is already recorded"}})
def record_operator_decision(audit_id: AuditId, payload: OperatorDecisionRequest, backend: Backend):
    return backend.operator_decision(audit_id, payload.action, payload.decision, payload.reason)


@router.get("/decisions/{audit_id}/operator", response_model=OperatorDecision, tags=["Operator Audit"])
def get_operator_decision(audit_id: AuditId, backend: Backend):
    return backend.operator_decision(audit_id)
