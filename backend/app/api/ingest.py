"""POST /api/ingest — accept a URL and ingest it asynchronously."""

from urllib.parse import urlparse

from fastapi import APIRouter, BackgroundTasks, Depends, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Document, User
from app.schemas import IngestRequest, IngestResponse
from app.services.ingestion import run_ingestion

router = APIRouter()


@router.post("/ingest", response_model=IngestResponse, status_code=202)
def ingest(
    payload: IngestRequest,
    background_tasks: BackgroundTasks,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> IngestResponse:
    """Register a website for ingestion and kick off background processing.

    Requires authentication. De-duplicates by domain: if the same website is
    already ingested or in progress, the existing document is reused instead of
    scraping again (a previously failed one can be retried). Returns immediately
    with a `document_id`; poll `GET /api/documents/{id}` until `status` is
    `ready` (or `error`).
    """
    url = str(payload.url)
    domain = urlparse(url).netloc.lower().removeprefix("www.")

    # Avoid repeated scraping of the same website by this user (ignore failures).
    existing = (
        db.execute(
            select(Document)
            .where(
                Document.domain == domain,
                Document.user_id == user.id,
                Document.status != "error",
            )
            .order_by(Document.created_at.desc())
        )
        .scalars()
        .first()
    )
    if existing is not None:
        response.status_code = status.HTTP_200_OK
        message = (
            "This website is already ingested — reusing it."
            if existing.status == "ready"
            else "This website is already being ingested."
        )
        return IngestResponse(
            document_id=existing.id, status=existing.status, message=message
        )

    doc = Document(url=url, domain=domain, status="pending", user_id=user.id)
    db.add(doc)
    db.commit()
    db.refresh(doc)

    background_tasks.add_task(
        run_ingestion, doc.id, payload.max_pages, payload.max_depth
    )
    return IngestResponse(
        document_id=doc.id,
        status=doc.status,
        message="Ingestion started.",
    )
