"""ASGI application and startup configuration."""

from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.api import Backend, router
from app.schemas import Health
from app.service import OrbitGuard, ServiceError

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CORS = "http://localhost:5173,http://127.0.0.1:5173"


def create_app(model_path: Path | None = None, database: Path | None = None,
               stability_metrics: Path | None = None) -> FastAPI:
    directory = Path(os.environ.get("ORBITGUARD_MODEL_DIR", ROOT / "artifacts" / "models"))
    artifact = model_path if model_path is not None else directory / "orbitguard.joblib"
    audit_db = database if database is not None else Path(
        os.environ.get("ORBITGUARD_AUDIT_DB", ROOT / "artifacts" / "decisions.sqlite"))
    metrics_path = stability_metrics if stability_metrics is not None else ROOT / "artifacts" / "metrics" / "stability_phase2.json"

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        application.state.orbitguard = OrbitGuard(artifact, audit_db, metrics_path)
        yield
        application.state.orbitguard.catalog_prediction.cache_clear()
        application.state.orbitguard.catalog_stability.cache_clear()

    application = FastAPI(title="OrbitGuard AI", version="1.1.0", lifespan=lifespan,
                          description="Advisory forecasts of final recorded conjunction risk before TCA.")
    origins = [origin.strip() for origin in os.environ.get("ORBITGUARD_CORS_ORIGINS", DEFAULT_CORS).split(",")
               if origin.strip()]
    application.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"],
                               allow_headers=["Content-Type"], allow_credentials=False)

    @application.exception_handler(ServiceError)
    async def service_error(_request: Request, error: ServiceError) -> JSONResponse:
        return JSONResponse(status_code=error.status, content={"error": {"code": error.code, "message": error.message}})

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

    @application.get("/health", response_model=Health, tags=["Service"])
    def health(backend: Backend):
        models_ready = bool(backend.available_horizons)
        audit_ready = backend.audit is not None
        return {"status": "ok" if models_ready and audit_ready else "degraded",
                "model_status": "ready" if models_ready else "unavailable",
                "available_horizons": backend.available_horizons,
                "audit_status": "ready" if audit_ready else "unavailable"}

    application.include_router(router)
    return application


app = create_app()
