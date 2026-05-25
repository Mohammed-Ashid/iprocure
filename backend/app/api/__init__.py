"""API router aggregation."""

from fastapi import APIRouter

from app.api import (
    auth,
    conversations,
    documents,
    graph,
    groups,
    ingest,
    query,
    search,
    ws,
)

api_router = APIRouter(prefix="/api")
api_router.include_router(auth.router, tags=["auth"])
api_router.include_router(search.router, tags=["search"])
api_router.include_router(ingest.router, tags=["ingestion"])
api_router.include_router(documents.router, tags=["documents"])
api_router.include_router(groups.router, tags=["groups"])
api_router.include_router(query.router, tags=["query"])
api_router.include_router(conversations.router, tags=["conversations"])
api_router.include_router(graph.router, tags=["graph"])
api_router.include_router(ws.router, tags=["streaming"])
