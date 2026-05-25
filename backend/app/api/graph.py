"""GET /api/graph — knowledge graph nodes/edges, scoped to the caller."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.logging_config import get_logger
from app.models import Document, User
from app.schemas import GraphResponse
from app.services.groups import user_document_ids

logger = get_logger(__name__)
router = APIRouter()


@router.get("/graph", response_model=GraphResponse)
def get_knowledge_graph(
    document_id: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GraphResponse:
    """Knowledge graph for one of your documents, or all of them.

    Owner-scoped: you only ever see entities/relationships extracted from your
    own documents.
    """
    if not settings.enable_knowledge_graph:
        # Disabled via ENABLE_KNOWLEDGE_GRAPH — return an empty graph.
        return GraphResponse(document_id=document_id, nodes=[], edges=[])

    if document_id is not None:
        doc = db.get(Document, document_id)
        if doc is None or doc.user_id != user.id:
            raise HTTPException(status_code=404, detail="Document not found")
        scope = [document_id]
    else:
        scope = user_document_ids(db, user.id)

    try:
        from app.services.kg import get_graph

        data = get_graph(scope)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Knowledge graph unavailable: %s", exc)
        raise HTTPException(status_code=503, detail="Knowledge graph unavailable") from exc

    return GraphResponse(document_id=document_id, nodes=data["nodes"], edges=data["edges"])
