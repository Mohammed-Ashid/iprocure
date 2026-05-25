"""Ingestion orchestrator: scrape → clean → chunk → embed → store → extract KG.

Runs in a background task. Progress is reflected on the Document row's `status`
so the dashboard can poll it. Knowledge-graph extraction is best-effort: if
Neo4j is unavailable the document still becomes `ready` for RAG.
"""

from app.config import settings
from app.database import SessionLocal
from app.logging_config import get_logger
from app.models import Chunk, Document, Image
from app.services.chunker import chunk_text, count_tokens
from app.services.cleaner import clean_html
from app.services.embeddings import embed_texts
from app.services.images import extract_images
from app.services.scraper import scrape_site

logger = get_logger(__name__)


def _set_status(doc: Document, db, status: str, **fields) -> None:
    doc.status = status
    for key, value in fields.items():
        setattr(doc, key, value)
    db.commit()


def run_ingestion(
    document_id: int, max_pages: int | None = None, max_depth: int | None = None
) -> None:
    db = SessionLocal()
    try:
        doc = db.get(Document, document_id)
        if doc is None:
            logger.error("Ingestion aborted: document %s not found", document_id)
            return

        # 1) Scrape
        _set_status(doc, db, "scraping")
        pages = scrape_site(doc.url, max_pages=max_pages, max_depth=max_depth)
        if not pages:
            _set_status(doc, db, "error", error="No content could be scraped.")
            return

        # 2) Clean + chunk every page
        pending: list[tuple[str, int, str]] = []  # (source_url, position, text)
        position = 0
        for page in pages:
            cleaned = clean_html(page.html)
            for piece in chunk_text(cleaned):
                pending.append((page.url, position, piece))
                position += 1

        if not pending:
            _set_status(doc, db, "error", error="Scraped pages had no usable text.")
            return

        # 3) Embed
        _set_status(doc, db, "embedding", pages_scraped=len(pages))
        embeddings = embed_texts([text for _, _, text in pending])

        # 4) Store chunks
        db.add_all(
            [
                Chunk(
                    document_id=doc.id,
                    source_url=url,
                    position=pos,
                    text=text,
                    token_count=count_tokens(text),
                    embedding=vector,
                )
                for (url, pos, text), vector in zip(pending, embeddings)
            ]
        )
        doc.chunk_count = len(pending)
        db.commit()

        # 4b) Extract page images (best-effort; surfaced in chat when relevant).
        try:
            seen: set[str] = set()
            image_rows: list[Image] = []
            for page in pages:
                for im in extract_images(page.html, page.url):
                    if im["image_url"] in seen:
                        continue
                    seen.add(im["image_url"])
                    image_rows.append(
                        Image(
                            document_id=doc.id,
                            page_url=page.url,
                            image_url=im["image_url"],
                            alt=im["alt"],
                        )
                    )
                if len(image_rows) >= 60:
                    break
            if image_rows:
                db.add_all(image_rows)
                db.commit()
        except Exception as exc:  # noqa: BLE001
            logger.warning("Image extraction skipped for doc %s: %s", doc.id, exc)

        # 5) Knowledge-graph extraction (optional bonus; off by default)
        entity_count = 0
        if settings.enable_knowledge_graph:
            _set_status(doc, db, "extracting")
            try:
                from app.services.kg import extract_and_store

                entity_count = extract_and_store(doc.id, pending)
            except Exception as exc:  # noqa: BLE001 - KG is a bonus, never block RAG
                logger.warning("KG extraction skipped for doc %s: %s", doc.id, exc)

        _set_status(doc, db, "ready", entity_count=entity_count)
        logger.info(
            "Ingestion complete: doc=%s pages=%d chunks=%d entities=%d",
            doc.id, len(pages), len(pending), entity_count,
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("Ingestion failed for document %s", document_id)
        doc = db.get(Document, document_id)
        if doc is not None:
            doc.status = "error"
            doc.error = str(exc)[:1000]
            db.commit()
    finally:
        db.close()
