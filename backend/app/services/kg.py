"""Knowledge-graph extraction into Neo4j (bonus feature).

During ingestion we ask the LLM to pull key entities (companies, products,
people, technologies, locations) and the relationships between them from the
scraped text, then MERGE them into Neo4j tagged with the originating
`document_id` (so a document's subgraph can be deleted cleanly). The dashboard's
Graph page reads this back via `get_graph`.

All entry points raise on failure; callers treat the KG as best-effort so an
unavailable Neo4j never blocks the core RAG flow.
"""

import json
from functools import lru_cache

from neo4j import GraphDatabase
from tenacity import retry, stop_after_attempt, wait_exponential

from app.config import settings
from app.logging_config import get_logger
from app.services.openai_client import get_openai

logger = get_logger(__name__)

_CHAR_BUDGET = 16000  # cap LLM extraction input to control cost/latency

_EXTRACTION_PROMPT = (
    "Extract a knowledge graph from the TEXT below. Identify the key entities "
    "(companies, products, services, people, technologies, locations) and the "
    "relationships between them. Use ONLY information stated in the text.\n"
    "Return strict JSON of the form:\n"
    '{"entities":[{"name":"...","type":"Company|Product|Service|Person|'
    'Technology|Location|Other"}],'
    '"relationships":[{"source":"...","target":"...","type":"short_verb_phrase"}]}'
)


@lru_cache
def _driver():
    return GraphDatabase.driver(
        settings.neo4j_uri, auth=(settings.neo4j_user, settings.neo4j_password)
    )


@retry(stop=stop_after_attempt(3), wait=wait_exponential(min=1, max=10), reraise=True)
def _extract(text: str) -> dict:
    resp = get_openai().chat.completions.create(
        model=settings.openai_chat_model,
        temperature=0.0,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": _EXTRACTION_PROMPT},
            {"role": "user", "content": f"TEXT:\n{text[:_CHAR_BUDGET]}"},
        ],
    )
    return json.loads(resp.choices[0].message.content or "{}")


def extract_and_store(document_id: int, pending: list[tuple[str, int, str]]) -> int:
    """Extract entities/relationships from document text and write to Neo4j.

    Returns the number of distinct entities stored.
    """
    combined = "\n\n".join(text for _, _, text in pending)
    data = _extract(combined)
    entities = [e for e in data.get("entities", []) if e.get("name")]
    relationships = data.get("relationships", [])

    if not entities:
        return 0

    with _driver().session() as session:
        session.run(
            """
            UNWIND $entities AS e
            MERGE (n:Entity {name: e.name, document_id: $doc})
            SET n.type = e.type
            """,
            entities=entities,
            doc=document_id,
        )
        if relationships:
            session.run(
                """
                UNWIND $rels AS r
                MATCH (a:Entity {name: r.source, document_id: $doc})
                MATCH (b:Entity {name: r.target, document_id: $doc})
                MERGE (a)-[rel:RELATED {document_id: $doc}]->(b)
                SET rel.type = r.type
                """,
                rels=relationships,
                doc=document_id,
            )
    logger.info(
        "KG stored: doc=%s entities=%d relationships=%d",
        document_id, len(entities), len(relationships),
    )
    return len(entities)


def get_graph(document_ids: list[int] | None = None) -> dict:
    """Return {nodes, edges} for the given documents (None = all)."""
    scoped = document_ids is not None
    node_filter = "WHERE n.document_id IN $docs" if scoped else ""
    edge_filter = "WHERE r.document_id IN $docs" if scoped else ""
    with _driver().session() as session:
        node_rows = session.run(
            f"MATCH (n:Entity) {node_filter} "
            "RETURN DISTINCT n.name AS name, n.type AS type",
            docs=document_ids,
        ).data()
        edge_rows = session.run(
            f"MATCH (a:Entity)-[r:RELATED]->(b:Entity) {edge_filter} "
            "RETURN a.name AS source, b.name AS target, r.type AS type",
            docs=document_ids,
        ).data()

    nodes = [
        {"id": r["name"], "label": r["name"], "type": r.get("type") or "Other"}
        for r in node_rows
    ]
    edges = [
        {"source": r["source"], "target": r["target"], "type": r.get("type") or "related"}
        for r in edge_rows
    ]
    return {"nodes": nodes, "edges": edges}


def delete_document_graph(document_id: int) -> None:
    with _driver().session() as session:
        session.run(
            "MATCH (n:Entity {document_id: $doc}) DETACH DELETE n", doc=document_id
        )
