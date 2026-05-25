"""WebSocket streaming endpoint: /api/ws/query.

Streams the grounded answer token-by-token so the UI can type it out live.

Protocol (all messages are JSON):
  client → server (once):  {query, document_id?, conversation_id?, top_k?, token?}
  server → client events:
    {"type": "route",  "routing_decision": "..."}
    {"type": "status", "message": "..."}            # e.g. while scraping
    {"type": "token",  "content": "..."}            # incremental answer text
    {"type": "done",   "grounded", "routing_decision", "citations", "conversation_id"}
    {"type": "error",  "message": "..."}

The synchronous work (retrieval, scraping, persistence) runs in worker threads
via `asyncio.to_thread` so the event loop stays free; token streaming uses the
async OpenAI client.
"""

import asyncio
from urllib.parse import urlparse

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.auth import _user_from_token
from app.config import settings
from app.database import SessionLocal
from app.logging_config import get_logger
from app.models import Document
from app.services.groups import resolve_scope
from app.services.history import persist_turn
from app.services.images import get_images_for_sources
from app.services.ingestion import run_ingestion
from app.services.openai_client import get_async_openai
from app.services.rag import REFUSAL, build_stream_messages, citations_from_retrieved
from app.services.retriever import hybrid_search
from app.services.router_agent import route

logger = get_logger(__name__)
router = APIRouter()


# ── Synchronous helpers (run in threads) ──
def _resolve_user_id(token: str | None) -> int | None:
    if not token:
        return None
    db = SessionLocal()
    try:
        user = _user_from_token(token, db)
        return user.id if user else None
    finally:
        db.close()


def _to_dicts(chunks) -> list[dict]:
    return [
        {"source_url": rc.chunk.source_url, "text": rc.chunk.text, "score": rc.score}
        for rc in chunks
    ]


def _prepare(query, document_id, group_id, user_id, top_k):
    """Retrieve + route over the chosen scope. Returns (decision, url, retrieved, sim)."""
    db = SessionLocal()
    try:
        document_ids = resolve_scope(db, document_id, group_id, user_id)
        chunks, best_sim = hybrid_search(db, query, top_k, document_ids)
        state = route(query, best_sim)
        return state["decision"], state.get("detected_url"), _to_dicts(chunks), best_sim
    finally:
        db.close()


def _scrape_and_retrieve(url: str, query: str, top_k: int | None, user_id: int | None):
    db = SessionLocal()
    try:
        domain = urlparse(url).netloc.lower().removeprefix("www.")
        doc = Document(url=url, domain=domain, status="pending", user_id=user_id)
        db.add(doc)
        db.commit()
        db.refresh(doc)
        run_ingestion(doc.id, max_pages=3, max_depth=0)
        chunks, best_sim = hybrid_search(db, query, top_k, [doc.id])
        return _to_dicts(chunks), best_sim
    finally:
        db.close()


def _images(source_urls: list[str]) -> list[dict]:
    db = SessionLocal()
    try:
        return get_images_for_sources(db, source_urls)
    finally:
        db.close()


def _persist(user_id, conversation_id, query, answer, grounded, decision, citations, images):
    db = SessionLocal()
    try:
        return persist_turn(
            db, user_id, conversation_id, query, answer, grounded, decision, citations, images
        )
    finally:
        db.close()


@router.websocket("/ws/query")
async def ws_query(websocket: WebSocket) -> None:
    await websocket.accept()
    try:
        payload = await websocket.receive_json()
        query = (payload.get("query") or "").strip()
        if not query:
            await websocket.send_json({"type": "error", "message": "Empty query"})
            return

        document_id = payload.get("document_id")
        group_id = payload.get("group_id")
        conversation_id = payload.get("conversation_id")
        top_k = payload.get("top_k")
        user_id = await asyncio.to_thread(_resolve_user_id, payload.get("token"))

        decision, detected_url, retrieved, best_sim = await asyncio.to_thread(
            _prepare, query, document_id, group_id, user_id, top_k
        )
        await websocket.send_json({"type": "route", "routing_decision": decision})

        # ── Resolve the answer for the chosen path ──
        if decision == "scrape_then_answer" and detected_url:
            await websocket.send_json(
                {"type": "status", "message": f"Scraping {detected_url}…"}
            )
            retrieved, best_sim = await asyncio.to_thread(
                _scrape_and_retrieve, detected_url, query, top_k, user_id
            )

        grounded = True
        citations: list[dict] = []

        if decision == "refuse" or not retrieved or best_sim < settings.similarity_threshold:
            # Grounding gate: refuse without an LLM call. Stream the refusal text.
            answer = REFUSAL
            grounded = False
            await websocket.send_json({"type": "token", "content": REFUSAL})
        else:
            messages = build_stream_messages(query, retrieved)
            client = get_async_openai()
            stream = await client.chat.completions.create(
                model=settings.openai_chat_model,
                temperature=0.0,
                messages=messages,
                stream=True,
            )
            answer = ""
            async for chunk in stream:
                delta = chunk.choices[0].delta.content
                if delta:
                    answer += delta
                    await websocket.send_json({"type": "token", "content": delta})
            grounded = REFUSAL.lower() not in answer.lower()
            citations = citations_from_retrieved(retrieved) if grounded else []

        # Images from the pages that grounded the answer.
        images: list[dict] = []
        if grounded and citations:
            images = await asyncio.to_thread(
                _images, [c["source_url"] for c in citations]
            )

        conversation_id_out = None
        if user_id is not None:
            conversation_id_out = await asyncio.to_thread(
                _persist,
                user_id,
                conversation_id,
                query,
                answer,
                grounded,
                decision,
                citations,
                images,
            )

        await websocket.send_json(
            {
                "type": "done",
                "grounded": grounded,
                "routing_decision": decision,
                "citations": citations,
                "sources": list(dict.fromkeys(c["source_url"] for c in citations)),
                "images": images,
                "conversation_id": conversation_id_out,
            }
        )
    except WebSocketDisconnect:
        return
    except Exception as exc:  # noqa: BLE001
        logger.exception("WebSocket query failed")
        try:
            await websocket.send_json({"type": "error", "message": str(exc)})
        except Exception:  # noqa: BLE001
            pass
    finally:
        try:
            await websocket.close()
        except Exception:  # noqa: BLE001
            pass
