"""Group (collection) management — authenticated, owner-scoped."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Document, Group, User
from app.schemas import (
    AddDocumentRequest,
    CreateGroupRequest,
    DocumentSummary,
    GroupDetail,
    GroupSummary,
    RenameConversationRequest,
)

router = APIRouter(prefix="/groups")


def _owned(group_id: int, user: User, db: Session) -> Group:
    group = db.get(Group, group_id)
    if group is None or group.user_id != user.id:
        raise HTTPException(status_code=404, detail="Group not found")
    return group


def _owned_docs(group: Group) -> list[Document]:
    """Only the group owner's own documents count as members."""
    return [d for d in group.documents if d.user_id == group.user_id]


def _summary(group: Group) -> GroupSummary:
    return GroupSummary(
        id=group.id,
        name=group.name,
        document_count=len(_owned_docs(group)),
        created_at=group.created_at,
    )


def _detail(group: Group) -> GroupDetail:
    return GroupDetail(
        id=group.id,
        name=group.name,
        created_at=group.created_at,
        documents=[DocumentSummary.model_validate(d) for d in _owned_docs(group)],
    )


@router.post("", response_model=GroupSummary, status_code=201)
def create_group(
    payload: CreateGroupRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupSummary:
    group = Group(user_id=user.id, name=payload.name.strip())
    db.add(group)
    db.commit()
    db.refresh(group)
    return _summary(group)


@router.get("", response_model=list[GroupSummary])
def list_groups(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[GroupSummary]:
    groups = db.execute(
        select(Group).where(Group.user_id == user.id).order_by(Group.created_at.desc())
    ).scalars()
    return [_summary(g) for g in groups]


@router.get("/{group_id}", response_model=GroupDetail)
def get_group(
    group_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> GroupDetail:
    return _detail(_owned(group_id, user, db))


@router.patch("/{group_id}", response_model=GroupSummary)
def rename_group(
    group_id: int,
    payload: RenameConversationRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupSummary:
    group = _owned(group_id, user, db)
    group.name = payload.title.strip()
    db.commit()
    return _summary(group)


@router.delete("/{group_id}", status_code=204)
def delete_group(
    group_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> None:
    group = _owned(group_id, user, db)
    db.delete(group)
    db.commit()


@router.post("/{group_id}/documents", response_model=GroupDetail)
def add_document(
    group_id: int,
    payload: AddDocumentRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupDetail:
    group = _owned(group_id, user, db)
    doc = db.get(Document, payload.document_id)
    # Can only add your own documents to your group.
    if doc is None or doc.user_id != user.id:
        raise HTTPException(status_code=404, detail="Document not found")
    if doc not in group.documents:
        group.documents.append(doc)
        db.commit()
    db.refresh(group)
    return _detail(group)


@router.delete("/{group_id}/documents/{document_id}", response_model=GroupDetail)
def remove_document(
    group_id: int,
    document_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupDetail:
    group = _owned(group_id, user, db)
    group.documents = [d for d in group.documents if d.id != document_id]
    db.commit()
    db.refresh(group)
    return _detail(group)
