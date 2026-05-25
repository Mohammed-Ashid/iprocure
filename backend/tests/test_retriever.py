from dataclasses import dataclass

from app.services.retriever import fuse


@dataclass
class FakeChunk:
    id: int
    text: str = ""
    source_url: str = ""


def test_fusion_rewards_agreement():
    # Chunk 1 ranks #1 semantically AND #1 by keyword -> should win.
    c1, c2, c3 = FakeChunk(1), FakeChunk(2), FakeChunk(3)
    semantic = [(c1, 0.9), (c2, 0.8)]
    keyword = [(c1, 5.0), (c3, 4.0)]

    fused = fuse(semantic, keyword, top_k=3)
    ids = [r.chunk.id for r in fused]
    assert ids[0] == 1  # appears top of both lists
    assert set(ids) == {1, 2, 3}


def test_fusion_carries_similarity():
    c1 = FakeChunk(1)
    fused = fuse([(c1, 0.42)], [], top_k=1)
    assert fused[0].similarity == 0.42


def test_top_k_trims():
    chunks = [FakeChunk(i) for i in range(10)]
    semantic = [(c, 1.0) for c in chunks]
    fused = fuse(semantic, [], top_k=3)
    assert len(fused) == 3
