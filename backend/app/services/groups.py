"""Helpers for resolving a chat's retrieval scope to a set of document ids.

Scope is always owner-aware: a user only ever retrieves over their own
documents. Anonymous callers have no stored documents (the agentic
scrape-then-answer path queries its freshly-created document explicitly).
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Document, Group


def group_document_ids(db: Session, group_id: int, user_id: int) -> list[int]:
    """Document ids in a group the user owns ([] if not owned / empty).

    Only documents owned by the user are returned — a group never exposes
    another user's documents.
    """
    group = db.get(Group, group_id)
    if group is None or group.user_id != user_id:
        return []
    return [d.id for d in group.documents if d.user_id == user_id]


def user_document_ids(db: Session, user_id: int) -> list[int]:
    rows = db.execute(select(Document.id).where(Document.user_id == user_id)).all()
    return [r[0] for r in rows]


def resolve_scope(
    db: Session,
    document_id: int | None,
    group_id: int | None,
    user_id: int | None,
) -> list[int]:
    """Return the document ids to search (empty list = nothing in scope)."""
    if group_id is not None and user_id is not None:
        return group_document_ids(db, group_id, user_id)
    if document_id is not None:
        doc = db.get(Document, document_id)
        if doc is None:
            return []
        # Only the owner (or an ownerless doc) may be queried directly.
        if user_id is not None and doc.user_id not in (None, user_id):
            return []
        return [document_id]
    # "All documents" → only the caller's own documents.
    return user_document_ids(db, user_id) if user_id is not None else []
