"""ASGI application and startup configuration."""

from contextlib import asynccontextmanager
import logging
import os
from pathlib import Path

from typing import Annotated

from fastapi import FastAPI, Query, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.api import (
    Backend,
    HorizonQuery,
    evaluate_endpoint,
    evaluate_policy_endpoint,
    event as event_endpoint,
    event_leadtime_endpoint,
    event_policy_decision_endpoint,
    event_stability as event_stability_endpoint,
    events as events_endpoint,
    leadtime_run_endpoint,
    leadtime_summary_endpoint,
    list_policies_endpoint,
    outcome as outcome_endpoint,
    predict as predict_endpoint,
    replay as replay_endpoint,
    router,
    selective_curve_endpoint,
    selective_operating_point_endpoint,
    simulate_stability as simulate_stability_endpoint,
    workload_gain_curve_endpoint,
    workload_simulate_endpoint,
    workload_summary_endpoint,
)
from app.errors import ServiceError
from app.ingest import CSV_FORECAST_ROUTE, CSV_PREVIEW_ROUTE, DEFAULT_CSV_MAX_BYTES, DEFAULT_CSV_MAX_ROWS
from app.limits import RequestBodyLimit
from app.schemas import EventId, Health
from app.service import OrbitGuard

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CORS = ",".join(
    f"http://{host}:{port}" for host in ("localhost", "127.0.0.1") for port in (5173, 5174, 4173)
)
DEFAULT_CLASSIFIER_RELEASE = ROOT / "registry/releases/phase4d.json"
LOGGER = logging.getLogger(__name__)


def positive_setting(name: str, default: int) -> int:
    value = int(os.environ.get(name, default))
    if value < 1:
        raise ValueError(f"{name} must be a positive integer")
    return value


def create_app(model_path: Path | None = None, database: Path | None = None,
               stability_metrics: Path | None = None, classifier_release: Path | None = None) -> FastAPI:
    directory = Path(os.environ.get("ORBITGUARD_MODEL_DIR", ROOT / "registry" / "models"))
    artifact = model_path if model_path is not None else directory / "orbitguard.joblib"
    audit_db = database if database is not None else Path(
        os.environ.get("ORBITGUARD_AUDIT_DB", ROOT / "registry" / "decisions.sqlite"))
    metrics_path = stability_metrics if stability_metrics is not None else ROOT / "registry" / "metrics" / "stability_phase2.json"
    release_setting = os.environ.get("ORBITGUARD_CLASSIFIER_RELEASE", "").strip()
    if classifier_release is not None:
        release = classifier_release
    elif release_setting.casefold() == "legacy" or (model_path is not None and not release_setting):
        release = None
    else:
        release = Path(release_setting) if release_setting else DEFAULT_CLASSIFIER_RELEASE

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        application.state.orbitguard = OrbitGuard(artifact, audit_db, metrics_path, release)
        yield
        application.state.orbitguard.catalog_prediction.cache_clear()
        application.state.orbitguard.catalog_stability.cache_clear()

    application = FastAPI(title="OrbitGuard AI", version="1.1.0", lifespan=lifespan,
                          description="Advisory forecasts of final recorded conjunction risk before TCA.")
    application.state.csv_max_rows = positive_setting("ORBITGUARD_CSV_MAX_ROWS", DEFAULT_CSV_MAX_ROWS)

    @application.middleware("http")
    async def unexpected_error(request: Request, call_next):
        try:
            return await call_next(request)
        except Exception:
            LOGGER.exception("Unexpected OrbitGuard request error")
            return JSONResponse(status_code=500, content={"error": {"code": "SERVER_ERROR",
                                "message": "An unexpected server error occurred."}})

    application.add_middleware(RequestBodyLimit, api_prefix=router.prefix,
                               csv_paths={router.prefix + route for route in (CSV_PREVIEW_ROUTE, CSV_FORECAST_ROUTE)},
                               csv_bytes=positive_setting("ORBITGUARD_CSV_MAX_BYTES", DEFAULT_CSV_MAX_BYTES),
                               json_bytes=positive_setting("ORBITGUARD_JSON_MAX_BYTES", 2 * 1024 * 1024))
    origins = [origin.strip() for origin in os.environ.get("ORBITGUARD_CORS_ORIGINS", DEFAULT_CORS).split(",")
               if origin.strip()]
    application.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"],
                               allow_headers=["Content-Type"], allow_credentials=False)

    @application.exception_handler(ServiceError)
    async def service_error(_request: Request, error: ServiceError) -> JSONResponse:
        detail = {"code": error.code, "message": error.message}
        if error.fields is not None:
            detail["fields"] = error.fields
        return JSONResponse(status_code=error.status, content={"error": detail})

    @application.exception_handler(RequestValidationError)
    async def validation_error(_request: Request, error: RequestValidationError) -> JSONResponse:
        fields = [{"location": list(item["loc"]), "message": item["msg"], "type": item["type"]}
                  for item in error.errors()]
        return JSONResponse(status_code=422, content={"error": {"code": "INVALID_REQUEST",
                            "message": "Request validation failed.", "fields": fields}})

    @application.exception_handler(HTTPException)
    async def http_error(_request: Request, error: HTTPException) -> JSONResponse:
        return JSONResponse(status_code=error.status_code, headers=error.headers,
                            content={"error": {"code": f"HTTP_{error.status_code}", "message": str(error.detail)}})

    @application.get("/health", response_model=Health, response_model_exclude_none=True, tags=["Service"])
    @application.get("/api/health", response_model=Health, response_model_exclude_none=True, include_in_schema=False)
    def health(backend: Backend):
        models_ready = bool(backend.available_horizons)
        audit_ready = backend.audit is not None
        payload = {
            "status": "ok" if set(backend.available_horizons) == {48, 72, 96, 120}
            and audit_ready and backend.classifier_release_status != "fallback" else "degraded",
            "model_status": "ready" if models_ready else "unavailable",
            "available_horizons": backend.available_horizons,
            "audit_status": "ready" if audit_ready else "unavailable",
            "leadtime_available": backend.leadtime_artifact is not None,
            "selective_operating_point_available": backend.selective_predictor is not None,
        }
        if backend.bundle is not None:
            payload.update(backend.provenance_summary())
        return payload

    application.include_router(router)
    application.add_api_route("/api/evaluate", evaluate_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/predict", predict_endpoint, methods=["POST"], include_in_schema=False)
    application.add_api_route("/api/policies", list_policies_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/policies/evaluate", evaluate_policy_endpoint, methods=["POST"], include_in_schema=False)
    application.add_api_route("/api/events/{event_id}/decision", event_policy_decision_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/workload/summary", workload_summary_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/workload/gain-curve", workload_gain_curve_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/workload/simulate", workload_simulate_endpoint, methods=["POST"], include_in_schema=False)
    application.add_api_route("/api/selective/curve", selective_curve_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/selective/operating-point", selective_operating_point_endpoint, methods=["POST"], include_in_schema=False)
    application.add_api_route("/api/leadtime/run", leadtime_run_endpoint, methods=["POST"], include_in_schema=False)
    application.add_api_route("/api/leadtime/summary", leadtime_summary_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/events/{event_id}/leadtime", event_leadtime_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/events", events_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/events/{event_id}", event_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/events/{event_id}/stability", event_stability_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/events/{event_id}/replay", replay_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/events/{event_id}/outcome", outcome_endpoint, methods=["GET"], include_in_schema=False)
    application.add_api_route("/api/stability", simulate_stability_endpoint, methods=["POST"], include_in_schema=False)
    application.add_api_route("/api/replay/{event_id}/outcome", outcome_endpoint, methods=["GET"], include_in_schema=False)

    @application.get("/api/replay/{event_id}", include_in_schema=False)
    def replay_alias(
        backend: Backend,
        event_id: EventId,
        horizon_hours: HorizonQuery = 48,
        reveal: bool = False,
    ):
        payload = replay_endpoint(backend, event_id, horizon_hours)
        if reveal:
            payload["revealed_outcome"] = backend.outcome(event_id, payload["prediction"]["audit_id"])
        return payload

    @application.get("/api/stability", include_in_schema=False)
    def stability_query_alias(backend: Backend, event_id: Annotated[EventId, Query(...)], horizon_hours: HorizonQuery = 48):
        return event_stability_endpoint(backend, event_id, horizon_hours)

    return application


app = create_app()
