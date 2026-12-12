"""Versioned API for the Mission Control frontend."""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse
import pandas as pd

from app.assessment import render_assessment
from app.errors import ServiceError
from app.ingest import CSV_CONTENT_TYPES, CSV_FORECAST_ROUTE, CSV_PREVIEW_ROUTE, CSVUpload, parse_csv
from app.schemas import (
    AuditHistory, CSVPreview, Dashboard, DataQuality, ErrorResponse, EventForecast, EventHistory, EventId, EventPage,
    Explanation, ForecastRequest, Metrics, Models, OperatorDecision, OperatorDecisionRequest, Outcome, PredictRequest, Prediction,
    Reliability, Replay, RiskFilter, Simulation, SimulationRequest, StabilityMetrics, StabilityReport, StabilityRequest,
)
from app.service import OrbitGuard
from ml.inference import WARNINGS
from ml.stability import DEFAULT_RATIOS, REVIEW_WARNINGS

router = APIRouter(prefix="/api/v1", responses={
    404: {"model": ErrorResponse, "description": "Unknown held-out event or audit record"},
    422: {"model": ErrorResponse, "description": "Invalid request or insufficient eligible history"},
    500: {"model": ErrorResponse, "description": "Unexpected server error"},
    503: {"model": ErrorResponse, "description": "Requested models, data or audit storage unavailable"},
})


def service(request: Request) -> OrbitGuard:
    return request.app.state.orbitguard


Backend = Annotated[OrbitGuard, Depends(service)]
HorizonQuery = Annotated[int, Query(description="One of 48, 72, 96 or 120 hours before TCA")]
AuditId = Annotated[int, Path(ge=1, le=2**63 - 1)]
RevealAuditId = Annotated[int | None, Query(ge=1, le=2**63 - 1)]
TOO_LARGE = {413: {"model": ErrorResponse, "description": "Request size or upload row limit exceeded"}}
CSV_ERRORS = {**TOO_LARGE, 415: {"model": ErrorResponse, "description": "CSV content type required"}}
CSV_BODY = {"requestBody": {"required": True, "content": {
    "text/csv": {"schema": {"type": "string", "format": "binary"}}
}}}


async def csv_upload(request: Request) -> CSVUpload:
    content_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if content_type not in CSV_CONTENT_TYPES:
        raise ServiceError(415, "CSV_CONTENT_TYPE_REQUIRED", "Send a UTF-8 CSV file with Content-Type: text/csv.")
    return await run_in_threadpool(parse_csv, await request.body(), request.app.state.csv_max_rows)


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
            "classifier": benchmark["classifier"] if benchmark else None,
            "active_48h_model_version": backend.model(48)["version"] if available else None,
            "benchmark_scope": "Frozen Phase 1 internal holdout for the original model set" if benchmark else None}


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


@router.post("/predict", response_model=Prediction, tags=["Predictions"], responses=TOO_LARGE)
def predict(payload: PredictRequest, backend: Backend):
    rows = pd.DataFrame([cdm.model_dump() for cdm in payload.observations]) if payload.observations is not None else None
    return backend.prediction(payload.event_id, payload.horizon_hours, payload.include_explanation, rows)


@router.post(CSV_PREVIEW_ROUTE, response_model=CSVPreview, tags=["Ingestion"], responses=CSV_ERRORS,
             openapi_extra=CSV_BODY)
async def preview_csv(upload: Annotated[CSVUpload, Depends(csv_upload)]):
    return upload.preview


@router.post("/forecast", response_model=EventForecast, tags=["Predictions"], responses=TOO_LARGE)
def forecast_observations(payload: ForecastRequest, backend: Backend):
    rows = pd.DataFrame([cdm.model_dump() for cdm in payload.observations])
    return backend.custom_forecast(payload.event_id, rows, payload.include_explanation)


@router.post(CSV_FORECAST_ROUTE, response_model=EventForecast, tags=["Predictions"], responses=CSV_ERRORS,
             openapi_extra=CSV_BODY)
def forecast_csv(event_id: EventId, upload: Annotated[CSVUpload, Depends(csv_upload)], backend: Backend,
                 include_explanation: bool = False):
    if not upload.preview.valid:
        fields = [{"location": ["row", error.row, *([error.field] if error.field else [])], "message": error.message}
                  for error in upload.preview.row_errors]
        raise ServiceError(422, "INVALID_CSV", "Fix the CSV row errors before requesting forecasts.", fields)
    rows = upload.histories.get(event_id)
    if rows is None:
        raise ServiceError(404, "EVENT_NOT_FOUND", "The selected event is not in the CSV file.")
    return backend.custom_forecast(event_id, rows, include_explanation, upload.preview.raw_file_sha256)


@router.get("/models", response_model=Models, response_model_exclude_unset=True, tags=["Benchmark"])
def models(backend: Backend):
    items = []
    for horizon in backend.available_horizons:
        model = backend.model(horizon)
        item = {"model_version": model["version"], "horizon_hours": horizon,
                "classifier": model["classifier_name"], "risk_regression": model["risk_model"],
                "physical_risk_threshold_log10": model["risk_threshold"],
                "decision_threshold": model["decision_threshold"], "calibration_method": model["calibration_method"],
                "nominal_coverage": model["coverage"], "features": model["features"]}
        if "regression_model_version" in model:
            item.update(regression_model_version=model["regression_model_version"], classifier_features=model["classifier"].features)
        items.append(item)
    result = {"status": "ready" if items else "unavailable", "items": items}
    if items:
        result["classifier_release_status"] = backend.classifier_release_status
    return result


@router.get("/metrics", response_model=Metrics, response_model_exclude_unset=True, tags=["Benchmark"])
def metrics(backend: Backend):
    result = backend.ready()["metrics"]
    if backend.locked_classifier_metrics is not None:
        return {**result, "historical_benchmark_scope": "Frozen Phase 1 internal holdout for the original model set",
                "locked_classifier_evaluation": backend.locked_classifier_metrics}
    return result


@router.get("/events/{event_id}/explanation", response_model=Explanation, tags=["Predictions"])
def explanation(backend: Backend, event_id: EventId, horizon_hours: HorizonQuery = 48):
    backend.model(horizon_hours)
    return backend.catalog_prediction(event_id, horizon_hours, True)["explanation"]


@router.post("/decision/simulate", response_model=Simulation, tags=["Benchmark"], responses=TOO_LARGE)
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
def outcome(backend: Backend, event_id: EventId, response: Response, audit_id: RevealAuditId = None):
    response.headers["Cache-Control"] = "no-store"
    return backend.outcome(event_id, audit_id)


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


@router.post("/stability/simulate", response_model=StabilityReport, tags=["Stability Lab"], responses=TOO_LARGE)
def simulate_stability(payload: StabilityRequest, backend: Backend):
    rows = pd.DataFrame([cdm.model_dump() for cdm in payload.observations]) if payload.observations is not None else None
    ratios = DEFAULT_RATIOS if payload.cost_ratios is None else tuple(payload.cost_ratios)
    return backend.stability(payload.event_id, payload.horizon_hours, payload.seed, ratios, rows)


@router.get("/stability/metrics", response_model=StabilityMetrics, tags=["Stability Lab"])
def stability_metrics(backend: Backend):
    if backend.stability_metrics is None:
        raise ServiceError(503, "METRICS_UNAVAILABLE", "The Stability Lab evaluation artifact is unavailable.")
    return backend.stability_metrics


@router.get("/audit", response_model=AuditHistory, tags=["Operator Audit"])
def audit_history(backend: Backend, event_id: EventId | None = None,
                  offset: Annotated[int, Query(ge=0, le=2**63 - 1)] = 0,
                  limit: Annotated[int, Query(ge=1, le=100)] = 25):
    return backend.audit_history(event_id, offset, limit)


@router.get("/decisions/{audit_id}/assessment", response_class=HTMLResponse, tags=["Operator Audit"],
            responses={409: {"model": ErrorResponse, "description": "Held-out outcome has not been revealed"}})
def download_assessment(audit_id: AuditId, backend: Backend, include_outcome: bool = False):
    record, revealed = backend.assessment(audit_id, include_outcome)
    return HTMLResponse(render_assessment(record, revealed), headers={
        "Content-Disposition": f'attachment; filename="orbitguard-assessment-{audit_id}.html"',
        "Cache-Control": "no-store",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
        "X-Content-Type-Options": "nosniff",
    })


@router.post("/decisions/{audit_id}/operator", response_model=OperatorDecision, tags=["Operator Audit"],
             responses={**TOO_LARGE, 409: {"model": ErrorResponse, "description": "An operator decision is already recorded"}})
def record_operator_decision(audit_id: AuditId, payload: OperatorDecisionRequest, backend: Backend):
    return backend.operator_decision(audit_id, payload.action, payload.decision, payload.reason)


@router.get("/decisions/{audit_id}/operator", response_model=OperatorDecision, tags=["Operator Audit"])
def get_operator_decision(audit_id: AuditId, backend: Backend):
    return backend.operator_decision(audit_id)
