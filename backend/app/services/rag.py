"""Grounded answer generation with hallucination control.

Two layers of grounding:
  1. Retrieval gate — if no chunk clears `SIMILARITY_THRESHOLD`, we refuse before
     spending an LLM call (the question is simply not covered by ingested data).
  2. Prompt grounding — the system prompt forbids outside knowledge and mandates
     a fixed refusal sentence when the context is insufficient; we detect that
     sentence and mark the answer ungrounded with no citations.
"""

from app.config import settings
from app.logging_config import get_logger
from app.schemas import Citation
from app.services.openai_client import get_openai
from app.services.retriever import RetrievedChunk

logger = get_logger(__name__)

REFUSAL = "I don't have enough information in the ingested content to answer that."

_SYSTEM_PROMPT = (
    "You are iProcure, an enterprise assistant that answers questions strictly "
    "from the provided CONTEXT, which was scraped from a specific website.\n"
    "Rules:\n"
    "1. Use ONLY facts present in the CONTEXT. Never rely on prior knowledge.\n"
    "2. Be helpful with whatever relevant information the CONTEXT contains, even "
    "if it is partial. For 'list'/'what are all' style questions, list every "
    "relevant item you can find in the CONTEXT (e.g. products, categories, "
    "services); if the list may be incomplete, add a brief note saying so. Do "
    "NOT refuse just because the information might not be exhaustive.\n"
    "3. ONLY when the CONTEXT contains nothing relevant to the question, reply "
    f"with EXACTLY this sentence and nothing else: \"{REFUSAL}\"\n"
    "4. Write clean, well-structured Markdown: short paragraphs, and bullet "
    "lists or bold labels where they aid readability.\n"
    "5. Do NOT add inline citation markers such as [1] or [1, 2]; the sources "
    "are displayed separately to the user.\n"
    "6. Be concise, accurate, and professional."
)


def _build_context(chunks: list[RetrievedChunk]) -> str:
    blocks = []
    for i, rc in enumerate(chunks, start=1):
        blocks.append(f"[{i}] (source: {rc.chunk.source_url})\n{rc.chunk.text}")
    return "\n\n".join(blocks)


def _citations(chunks: list[RetrievedChunk]) -> list[Citation]:
    return [
        Citation(
            source_url=rc.chunk.source_url,
            chunk_text=rc.chunk.text[:600],
            score=round(rc.score, 4),
        )
        for rc in chunks
    ]


def build_stream_messages(query: str, retrieved: list[dict]) -> list[dict]:
    """Assemble chat messages from plain retrieved dicts (used by the WS path).

    The WebSocket handler retrieves in a worker thread and passes ORM-free dicts
    (`{source_url, text, score}`) so nothing depends on a live DB session.
    """
    context = "\n\n".join(
        f"[{i}] (source: {r['source_url']})\n{r['text']}"
        for i, r in enumerate(retrieved, start=1)
    )
    return [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": f"CONTEXT:\n{context}\n\nQUESTION: {query}"},
    ]


def citations_from_retrieved(retrieved: list[dict]) -> list[dict]:
    return [
        {
            "source_url": r["source_url"],
            "chunk_text": r["text"][:600],
            "score": round(r["score"], 4),
        }
        for r in retrieved
    ]


def generate_answer(
    query: str, chunks: list[RetrievedChunk], best_similarity: float
) -> tuple[str, bool, list[Citation]]:
    """Return (answer, grounded, citations)."""
    # Layer 1: retrieval gate.
    if not chunks or best_similarity < settings.similarity_threshold:
        logger.info("Refused (gate): best_similarity=%.3f", best_similarity)
        return REFUSAL, False, []

    context = _build_context(chunks)
    user_prompt = f"CONTEXT:\n{context}\n\nQUESTION: {query}"

    resp = get_openai().chat.completions.create(
        model=settings.openai_chat_model,
        temperature=0.0,
        messages=[
            {"role": "system", "content": _SYSTEM_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
    )
    answer = (resp.choices[0].message.content or "").strip()

    # Layer 2: prompt-level refusal detection.
    grounded = REFUSAL.lower() not in answer.lower()
    citations = _citations(chunks) if grounded else []
    return answer, grounded, citations
