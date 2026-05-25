"""Document management: list, detail, delete — scoped to the owner."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.logging_config import get_logger
from app.models import Chunk, Document, Image, User
from app.schemas import DocumentDetail, DocumentSummary, ImageOut, PageInfo

logger = get_logger(__name__)
router = APIRouter()


def _owned(document_id: int, user: User, db: Session) -> Document:
    doc = db.get(Document, document_id)
    if doc is None or doc.user_id != user.id:
        raise HTTPException(status_code=404, detail="Document not found")
    return doc


@router.get("/documents", response_model=list[DocumentSummary])
def list_documents(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[Document]:
    stmt = (
        select(Document)
        .where(Document.user_id == user.id)
        .order_by(Document.created_at.desc())
    )
    return list(db.execute(stmt).scalars())


@router.get("/documents/{document_id}", response_model=DocumentSummary)
def get_document(
    document_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Document:
    return _owned(document_id, user, db)


@router.get("/documents/{document_id}/detail", response_model=DocumentDetail)
def document_detail(
    document_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DocumentDetail:
    doc = _owned(document_id, user, db)

    pages = db.execute(
        select(Chunk.source_url, func.count())
        .where(Chunk.document_id == document_id)
        .group_by(Chunk.source_url)
    ).all()
    samples = db.execute(
        select(Chunk.text)
        .where(Chunk.document_id == document_id)
        .order_by(Chunk.position)
        .limit(5)
    ).scalars().all()
    images = db.execute(
        select(Image).where(Image.document_id == document_id).limit(12)
    ).scalars().all()

    summary = DocumentSummary.model_validate(doc)
    return DocumentDetail(
        **summary.model_dump(),
        pages=[PageInfo(url=u, chunks=c) for u, c in pages],
        sample_chunks=[t[:400] for t in samples],
        images=[
            ImageOut(image_url=im.image_url, alt=im.alt, source_url=im.page_url)
            for im in images
        ],
    )


@router.delete("/documents/{document_id}", status_code=204)
def delete_document(
    document_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    doc = _owned(document_id, user, db)

    if settings.enable_knowledge_graph:
        try:
            from app.services.kg import delete_document_graph

            delete_document_graph(document_id)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not delete KG nodes for doc %s: %s", document_id, exc)

    db.delete(doc)  # chunks/images cascade via FK ondelete
    db.commit()
