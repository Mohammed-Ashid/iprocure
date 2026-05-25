"""Hybrid retrieval: semantic (pgvector) + keyword (Postgres FTS), fused by RRF.

Reciprocal Rank Fusion combines two ranked lists without needing their scores to
be on the same scale: an item at rank r contributes 1/(rrf_k + r). This reliably
beats either retriever alone — semantic catches paraphrases, keyword catches
exact terms/codes/names. We also surface the top semantic similarity so the RAG
layer can apply a grounding threshold.
"""

from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.config import settings
from app.models import Chunk
from app.services.embeddings import embed_query
from app.services.vectorstore import keyword_search, semantic_search


@dataclass
class RetrievedChunk:
    chunk: Chunk
    score: float          # fused RRF score (higher = better)
    similarity: float     # raw cosine similarity (0..1), for grounding checks


def _rrf(rank: int) -> float:
    return 1.0 / (settings.rrf_k + rank)


def fuse(
    semantic: list[tuple[Chunk, float]],
    keyword: list[tuple[Chunk, float]],
    top_k: int,
) -> list[RetrievedChunk]:
    """Pure Reciprocal Rank Fusion of two ranked (chunk, score) lists.

    Kept free of DB/embedding concerns so it can be unit-tested directly.
    """
    similarity_by_id = {c.id: sim for c, sim in semantic}
    fused: dict[int, RetrievedChunk] = {}

    for ranked_list in (semantic, keyword):
        for rank, (chunk, _) in enumerate(ranked_list):
            contribution = _rrf(rank)
            if chunk.id in fused:
                fused[chunk.id].score += contribution
            else:
                fused[chunk.id] = RetrievedChunk(
                    chunk=chunk,
                    score=contribution,
                    similarity=similarity_by_id.get(chunk.id, 0.0),
                )

    ranked = sorted(fused.values(), key=lambda r: r.score, reverse=True)
    return ranked[:top_k]


def hybrid_search(
    db: Session,
    query: str,
    top_k: int | None = None,
    document_ids: list[int] | None = None,
) -> tuple[list[RetrievedChunk], float]:
    """Return (fused chunks, best_semantic_similarity).

    `document_ids` scopes retrieval to a single document or a group (None = all).
    We over-fetch each retriever (2x top_k) before fusing and trimming, so a
    chunk ranked highly by only one method can still surface.
    """
    top_k = top_k or settings.retrieve_top_k
    pool = top_k * 2

    query_embedding = embed_query(query)
    semantic = semantic_search(db, query_embedding, pool, document_ids)
    keyword = keyword_search(db, query, pool, document_ids)

    best_similarity = semantic[0][1] if semantic else 0.0
    return fuse(semantic, keyword, top_k), best_similarity
