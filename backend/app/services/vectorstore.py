"""Low-level retrieval primitives over the `chunks` table.

`semantic_search` uses pgvector cosine distance; `keyword_search` uses Postgres
full-text ranking (`ts_rank_cd`, BM25-style). Both return (Chunk, score) pairs
where a higher score means more relevant. The hybrid fusion lives in
`retriever.py`.
"""

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Chunk


def _scope(stmt, document_ids: list[int] | None):
    """Restrict a query to a set of documents (None = the whole store)."""
    if document_ids is not None:
        stmt = stmt.where(Chunk.document_id.in_(document_ids))
    return stmt


def semantic_search(
    db: Session,
    query_embedding: list[float],
    top_k: int,
    document_ids: list[int] | None = None,
) -> list[tuple[Chunk, float]]:
    """Top-k chunks by cosine similarity. Score = 1 - cosine_distance."""
    distance = Chunk.embedding.cosine_distance(query_embedding).label("distance")
    stmt = _scope(select(Chunk, distance), document_ids).order_by(distance).limit(top_k)
    return [(chunk, 1.0 - float(dist)) for chunk, dist in db.execute(stmt).all()]


def keyword_search(
    db: Session,
    query: str,
    top_k: int,
    document_ids: list[int] | None = None,
) -> list[tuple[Chunk, float]]:
    """Top-k chunks by full-text relevance (BM25-style ts_rank_cd)."""
    tsquery = func.websearch_to_tsquery("english", query)
    rank = func.ts_rank_cd(Chunk.tsv, tsquery).label("rank")
    stmt = _scope(select(Chunk, rank).where(Chunk.tsv.op("@@")(tsquery)), document_ids)
    stmt = stmt.order_by(rank.desc()).limit(top_k)
    return [(chunk, float(r)) for chunk, r in db.execute(stmt).all()]
