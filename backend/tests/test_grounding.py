"""The grounding gate must refuse without ever calling the LLM."""

from app.services.rag import REFUSAL, generate_answer
from app.services.router_agent import extract_url, route


def test_refuses_when_no_chunks():
    answer, grounded, citations = generate_answer("anything", [], best_similarity=0.0)
    assert answer == REFUSAL
    assert grounded is False
    assert citations == []


def test_refuses_below_threshold():
    # Even with a (fake) chunk present, low similarity must short-circuit.
    answer, grounded, citations = generate_answer(
        "anything", chunks=[object()], best_similarity=0.05
    )
    assert grounded is False
    assert citations == []


def test_router_detects_url():
    assert extract_url("summarise https://example.com/about please") == (
        "https://example.com/about"
    )
    assert extract_url("what do they sell?") is None


def test_router_paths():
    assert route("q", best_similarity=0.9)["decision"] == "internal_lookup"
    assert (
        route("see https://x.com", best_similarity=0.0)["decision"]
        == "scrape_then_answer"
    )
    assert route("q", best_similarity=0.0)["decision"] == "refuse"
