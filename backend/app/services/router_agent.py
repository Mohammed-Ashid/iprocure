"""Guardian of Domain — a small LangGraph agent that routes each query.

It decides between three paths before any answer is generated:
  * internal_lookup   — relevant content already exists in the vector DB.
  * scrape_then_answer — the query names a URL we haven't ingested; fetch it first.
  * refuse            — neither signal is present; the question is out of scope.

The graph itself is intentionally lightweight: the expensive signals (a URL in
the query, and the best vector-store similarity) are computed by the caller and
fed in as state, keeping the nodes pure and the decision logic auditable.
"""

import re
from typing import Literal, TypedDict

from langgraph.graph import END, START, StateGraph

from app.config import settings

_URL_RE = re.compile(r"https?://[^\s)>\]]+", re.IGNORECASE)

Decision = Literal["internal_lookup", "scrape_then_answer", "refuse"]


class RouteState(TypedDict, total=False):
    query: str
    has_url: bool
    best_similarity: float
    detected_url: str | None
    decision: Decision


def _decide(state: RouteState) -> Decision:
    has_relevant = state.get("best_similarity", 0.0) >= settings.similarity_threshold
    if has_relevant:
        return "internal_lookup"
    if state.get("has_url"):
        return "scrape_then_answer"
    return "refuse"


def _classify(state: RouteState) -> RouteState:
    return {**state, "decision": _decide(state)}


def _terminal(state: RouteState) -> RouteState:
    return state


def _build_graph():
    g = StateGraph(RouteState)
    g.add_node("classify", _classify)
    g.add_node("internal_lookup", _terminal)
    g.add_node("scrape_then_answer", _terminal)
    g.add_node("refuse", _terminal)
    g.add_edge(START, "classify")
    g.add_conditional_edges(
        "classify",
        lambda s: s["decision"],
        {
            "internal_lookup": "internal_lookup",
            "scrape_then_answer": "scrape_then_answer",
            "refuse": "refuse",
        },
    )
    for node in ("internal_lookup", "scrape_then_answer", "refuse"):
        g.add_edge(node, END)
    return g.compile()


_GRAPH = _build_graph()


def extract_url(query: str) -> str | None:
    match = _URL_RE.search(query)
    return match.group(0).rstrip(".,") if match else None


def route(query: str, best_similarity: float) -> RouteState:
    """Run the Guardian-of-Domain graph and return the resolved state."""
    detected_url = extract_url(query)
    initial: RouteState = {
        "query": query,
        "has_url": detected_url is not None,
        "detected_url": detected_url,
        "best_similarity": best_similarity,
    }
    return _GRAPH.invoke(initial)
