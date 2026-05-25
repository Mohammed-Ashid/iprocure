"""OpenAI embedding generation with batching and retry."""

from tenacity import retry, stop_after_attempt, wait_exponential

from app.config import settings
from app.logging_config import get_logger
from app.services.openai_client import get_openai

logger = get_logger(__name__)

# OpenAI accepts up to 2048 inputs per embeddings request.
_BATCH = 128


@retry(stop=stop_after_attempt(4), wait=wait_exponential(min=1, max=20), reraise=True)
def _embed_batch(texts: list[str]) -> list[list[float]]:
    resp = get_openai().embeddings.create(model=settings.openai_embed_model, input=texts)
    return [item.embedding for item in resp.data]


def embed_texts(texts: list[str]) -> list[list[float]]:
    """Embed many texts, batching requests to stay within API limits."""
    vectors: list[list[float]] = []
    for i in range(0, len(texts), _BATCH):
        batch = texts[i : i + _BATCH]
        vectors.extend(_embed_batch(batch))
    logger.info("Embedded %d chunk(s)", len(vectors))
    return vectors


def embed_query(query: str) -> list[float]:
    """Embed a single query string."""
    return _embed_batch([query])[0]
