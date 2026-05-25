"""GET /api/search — discover real websites to ingest (authenticated)."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Document, User
from app.schemas import SearchResponse, SearchResult
from app.services.websearch import discover_websites

router = APIRouter()


@router.get("/search", response_model=SearchResponse)
def search(
    q: str = Query(..., min_length=1, description="What to search for."),
    limit: int = Query(8, ge=1, le=10),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> SearchResponse:
    found = discover_websites(q.strip(), limit)

    ingested_domains = set(
        db.execute(select(Document.domain).where(Document.status != "error")).scalars()
    )
    results = [
        SearchResult(
            name=f["name"],
            url=f["url"],
            domain=f["domain"],
            description=f["description"],
            already_ingested=f["domain"] in ingested_domains,
        )
        for f in found
    ]
    return SearchResponse(query=q, results=results)
