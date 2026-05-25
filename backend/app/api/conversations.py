"""Conversation history endpoints (authenticated users only).

All routes are scoped to the current user — a conversation is only ever
readable/mutable by its owner.
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Conversation, User
from app.schemas import (
    ConversationDetail,
    ConversationSummary,
    RenameConversationRequest,
)

router = APIRouter(prefix="/conversations")


def _owned(conversation_id: int, user: User, db: Session) -> Conversation:
    convo = db.get(Conversation, conversation_id)
    if convo is None or convo.user_id != user.id:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return convo


@router.post("", response_model=ConversationSummary, status_code=201)
def create_conversation(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> Conversation:
    """Create an empty conversation (titled "New chat") and return it.

    Lets the UI show a fresh conversation in the sidebar immediately; its title
    is replaced with the first question once a message is sent.
    """
    convo = Conversation(user_id=user.id, title="New chat")
    db.add(convo)
    db.commit()
    db.refresh(convo)
    return convo


@router.get("", response_model=list[ConversationSummary])
def list_conversations(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[Conversation]:
    stmt = (
        select(Conversation)
        .where(Conversation.user_id == user.id)
        .order_by(Conversation.updated_at.desc())
    )
    return list(db.execute(stmt).scalars())


@router.get("/{conversation_id}", response_model=ConversationDetail)
def get_conversation(
    conversation_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Conversation:
    return _owned(conversation_id, user, db)


@router.patch("/{conversation_id}", response_model=ConversationSummary)
def rename_conversation(
    conversation_id: int,
    payload: RenameConversationRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Conversation:
    convo = _owned(conversation_id, user, db)
    convo.title = payload.title
    db.commit()
    db.refresh(convo)
    return convo


@router.delete("/{conversation_id}", status_code=204)
def delete_conversation(
    conversation_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    convo = _owned(conversation_id, user, db)
    db.delete(convo)
    db.commit()
