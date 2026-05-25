"""Persist a chat turn (user + assistant message) to a conversation.

Shared by the REST (`/api/query`) and WebSocket (`/api/ws/query`) paths so both
save history identically. Creates the conversation on first turn and keeps it
strictly scoped to the owning user.
"""

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Conversation, Message


def _title_from(query: str) -> str:
    return (query[:57] + "…") if len(query) > 60 else query


def persist_turn(
    db: Session,
    user_id: int,
    conversation_id: int | None,
    query: str,
    answer: str,
    grounded: bool,
    decision: str,
    citations: list[dict],
    images: list[dict] | None = None,
) -> int:
    """Save the turn, creating the conversation if needed. Returns its id."""
    convo: Conversation | None = None
    if conversation_id is not None:
        candidate = db.get(Conversation, conversation_id)
        if candidate is not None and candidate.user_id == user_id:
            convo = candidate
    if convo is None:
        convo = Conversation(user_id=user_id, title=_title_from(query))
        db.add(convo)
        db.flush()  # assign convo.id
    elif convo.title == "New chat":
        # First message in an eagerly-created conversation — give it a real title.
        has_message = db.execute(
            select(Message.id).where(Message.conversation_id == convo.id).limit(1)
        ).first()
        if has_message is None:
            convo.title = _title_from(query)

    db.add(Message(conversation_id=convo.id, role="user", content=query))
    db.add(
        Message(
            conversation_id=convo.id,
            role="assistant",
            content=answer,
            meta={
                "grounded": grounded,
                "routing_decision": decision,
                "citations": citations,
                "images": images or [],
            },
        )
    )
    convo.updated_at = datetime.now(timezone.utc)
    db.commit()
    return convo.id
