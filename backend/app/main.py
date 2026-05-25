"""FastAPI application entrypoint."""

import time
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.api import api_router
from app.config import settings
from app.database import engine, init_db
from app.logging_config import configure_logging, get_logger

configure_logging()
logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # The DB may still be accepting connections late on cold start; retry briefly.
    for attempt in range(1, 11):
        try:
            init_db()
            break
        except Exception as exc:  # noqa: BLE001
            logger.warning("DB init attempt %d/10 failed: %s", attempt, exc)
            time.sleep(3)
    else:
        logger.error("Database initialisation failed after retries.")
    yield


app = FastAPI(
    title="iProcure RAG API",
    version="1.0.0",
    description=(
        "API-first Retrieval-Augmented Generation over scraped websites. "
        "Ingest a URL, then ask questions answered strictly from the ingested "
        "content, with citations and hallucination control."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router)


@app.get("/health", tags=["health"])
def health() -> dict:
    """Liveness + DB readiness (used by the Docker healthcheck)."""
    db_ok = True
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:  # noqa: BLE001
        db_ok = False
    return {"status": "ok" if db_ok else "degraded", "database": db_ok}


@app.get("/", tags=["health"])
def root() -> dict:
    return {"service": "iProcure RAG API", "docs": "/docs", "health": "/health"}
