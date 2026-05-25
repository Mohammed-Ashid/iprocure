"""POST /api/query — Guardian-of-Domain routing + grounded RAG answer.

Open to anonymous users (they can question existing documents). For signed-in
users the turn is persisted to a conversation so it appears in their history.
"""

from urllib.parse import urlparse

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth import get_optional_user
from app.database import get_db
from app.logging_config import get_logger
from app.models import Document, User
from app.schemas import ImageOut, QueryRequest, QueryResponse
from app.services.groups import resolve_scope
from app.services.history import persist_turn
from app.services.images import get_images_for_sources
from app.services.ingestion import run_ingestion
from app.services.rag import REFUSAL, generate_answer
from app.services.retriever import hybrid_search
from app.services.router_agent import route

logger = get_logger(__name__)
router = APIRouter()


@router.post("/query", response_model=QueryResponse)
def query(
    payload: QueryRequest,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_user),
) -> QueryResponse:
    q = payload.query
    user_id = user.id if user is not None else None
    document_ids = resolve_scope(db, payload.document_id, payload.group_id, user_id)

    # Retrieve against the chosen scope, then let the agent decide the path.
    chunks, best_similarity = hybrid_search(db, q, payload.top_k, document_ids)
    state = route(q, best_similarity)
    decision = state["decision"]
    logger.info("Routing decision=%s best_similarity=%.3f", decision, best_similarity)

    if decision == "refuse":
        answer, grounded, citations = REFUSAL, False, []
    else:
        if decision == "scrape_then_answer":
            # The query named a URL we don't have indexed — fetch it now.
            url = state["detected_url"]
            domain = urlparse(url).netloc.lower().removeprefix("www.")
            doc = Document(url=url, domain=domain, status="pending", user_id=user_id)
            db.add(doc)
            db.commit()
            db.refresh(doc)
            run_ingestion(doc.id, max_pages=3, max_depth=0)
            chunks, best_similarity = hybrid_search(db, q, payload.top_k, [doc.id])
        answer, grounded, citations = generate_answer(q, chunks, best_similarity)

    # Surface images from the pages that grounded the answer.
    images: list[ImageOut] = []
    if grounded and citations:
        images = [
            ImageOut(**im)
            for im in get_images_for_sources(db, [c.source_url for c in citations])
        ]

    conversation_id = None
    if user is not None:
        conversation_id = persist_turn(
            db,
            user.id,
            payload.conversation_id,
            q,
            answer,
            grounded,
            decision,
            [c.model_dump() for c in citations],
            [im.model_dump() for im in images],
        )

    # Distinct source URLs used (order-preserving) — explicit citations list.
    sources = list(dict.fromkeys(c.source_url for c in citations))

    return QueryResponse(
        query=q,
        answer=answer,
        grounded=grounded,
        routing_decision=decision,
        citations=citations,
        sources=sources,
        images=images,
        conversation_id=conversation_id,
    )
