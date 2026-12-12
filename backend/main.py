"""FastAPI application entrypoint."""

from __future__ import annotations

import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.router import build_service_state, router

_DEFAULT_CORS_ORIGINS: tuple[str, ...] = (
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
)


def _load_dotenv_safe() -> None:
    """Load .env environment variables safely when python-dotenv is present."""
    try:
        from dotenv import load_dotenv

        load_dotenv()
    except (ImportError, OSError):
        return


def resolve_cors_origins() -> list[str]:
    """Return allowed CORS origins combining defaults and optional CORS_ORIGINS env var."""
    _load_dotenv_safe()
    raw = os.environ.get("CORS_ORIGINS", "")
    extra = [origin.strip() for origin in raw.split(",") if origin.strip()]
    return list(dict.fromkeys([*_DEFAULT_CORS_ORIGINS, *extra]))


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Load ML artifacts and dataset once on startup."""
    app.state.service = build_service_state()
    yield


app = FastAPI(
    title="Orbital Conjunction Risk API",
    version="0.1.0",
    description="T-48h leakage-proof orbital collision risk prediction using XGBoost and LightGBM.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=resolve_cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)
