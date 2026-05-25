from app.services.chunker import chunk_text, count_tokens


def test_short_text_single_chunk():
    text = "iProcure ingests websites and answers questions."
    chunks = chunk_text(text, chunk_tokens=600, overlap=80)
    assert len(chunks) == 1
    assert chunks[0].startswith("iProcure")


def test_respects_token_budget():
    # ~200 sentences; force small chunks to exercise splitting.
    text = "\n\n".join(f"Sentence number {i} about procurement." for i in range(200))
    chunks = chunk_text(text, chunk_tokens=50, overlap=10)
    assert len(chunks) > 1
    for c in chunks:
        # Allow a little slack for the overlap tail joining.
        assert count_tokens(c) <= 80


def test_overlap_creates_continuity():
    paragraphs = [f"Para {i} " + "word " * 20 for i in range(10)]
    text = "\n\n".join(paragraphs)
    chunks = chunk_text(text, chunk_tokens=60, overlap=20)
    assert len(chunks) >= 2
    # Consecutive chunks should share some trailing/leading content via overlap.
    assert any(
        set(a.split()) & set(b.split())
        for a, b in zip(chunks, chunks[1:])
    )


def test_empty_input():
    assert chunk_text("   \n\n  ") == []
