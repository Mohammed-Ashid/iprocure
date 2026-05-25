"""Token-aware recursive text chunking.

Strategy (documented in the README):
  * Split on natural boundaries first (paragraphs, then sentences) so chunks stay
    semantically coherent rather than cutting mid-thought.
  * Pack splits greedily up to `chunk_tokens` measured with tiktoken (the same
    tokenizer family the embedding model uses), keeping a `chunk_overlap` token
    tail between consecutive chunks to preserve context across boundaries.
A single oversized paragraph is hard-split by tokens as a fallback.
"""

import re

import tiktoken

from app.config import settings

# cl100k_base matches text-embedding-3-* and gpt-4o-* tokenization closely.
_ENC = tiktoken.get_encoding("cl100k_base")

_PARA_SPLIT = re.compile(r"\n\s*\n")
_SENT_SPLIT = re.compile(r"(?<=[.!?])\s+")


def count_tokens(text: str) -> int:
    return len(_ENC.encode(text))


def _hard_split(text: str, max_tokens: int) -> list[str]:
    """Split overly long text strictly by token count."""
    tokens = _ENC.encode(text)
    return [
        _ENC.decode(tokens[i : i + max_tokens]).strip()
        for i in range(0, len(tokens), max_tokens)
    ]


def _atomic_units(text: str, max_tokens: int) -> list[str]:
    """Break text into paragraph/sentence units no larger than max_tokens."""
    units: list[str] = []
    for para in _PARA_SPLIT.split(text):
        para = para.strip()
        if not para:
            continue
        if count_tokens(para) <= max_tokens:
            units.append(para)
            continue
        for sent in _SENT_SPLIT.split(para):
            sent = sent.strip()
            if not sent:
                continue
            if count_tokens(sent) <= max_tokens:
                units.append(sent)
            else:
                units.extend(_hard_split(sent, max_tokens))
    return units


def chunk_text(
    text: str,
    chunk_tokens: int | None = None,
    overlap: int | None = None,
) -> list[str]:
    """Return a list of overlapping, token-bounded text chunks."""
    chunk_tokens = chunk_tokens or settings.chunk_tokens
    overlap = overlap if overlap is not None else settings.chunk_overlap

    units = _atomic_units(text, chunk_tokens)
    chunks: list[str] = []
    current: list[str] = []
    current_tokens = 0

    for unit in units:
        unit_tokens = count_tokens(unit)
        if current and current_tokens + unit_tokens > chunk_tokens:
            chunks.append("\n\n".join(current))
            # Build an overlap tail from the end of the previous chunk.
            tail: list[str] = []
            tail_tokens = 0
            for prev in reversed(current):
                t = count_tokens(prev)
                if tail_tokens + t > overlap:
                    break
                tail.insert(0, prev)
                tail_tokens += t
            current = tail
            current_tokens = tail_tokens
        current.append(unit)
        current_tokens += unit_tokens

    if current:
        chunks.append("\n\n".join(current))
    return [c for c in chunks if c.strip()]
