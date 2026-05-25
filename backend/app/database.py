"""SQLAlchemy engine/session setup and schema bootstrap.

We use synchronous SQLAlchemy (psycopg3 driver) for simplicity and robustness;
the workload is I/O bound on OpenAI/scraping, which we parallelise with threads
where it matters. On startup we ensure the pgvector extension exists and create
tables/indexes (no Alembic for this assessment — see README for the rationale).
"""

from collections.abc import Generator

from sqlalchemy import create_engine, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings
from app.logging_config import get_logger

logger = get_logger(__name__)

engine = create_engine(
    settings.database_url,
    pool_pre_ping=True,   # recover from dropped connections transparently
    pool_size=5,
    max_overflow=10,
    future=True,
)

SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a scoped DB session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    """Enable pgvector and create tables + indexes. Idempotent."""
    # Import models so they register on Base.metadata before create_all.
    from app import models  # noqa: F401

    with engine.begin() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))

    Base.metadata.create_all(bind=engine)

    # Indexes that are awkward to express via ORM column args: HNSW for cosine
    # similarity and a GIN index for the full-text (BM25-style) search column.
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS chunks_embedding_hnsw "
                "ON chunks USING hnsw (embedding vector_cosine_ops)"
            )
        )
        conn.execute(
            text("CREATE INDEX IF NOT EXISTS chunks_tsv_gin ON chunks USING gin (tsv)")
        )

    # Lightweight migration for existing databases: add the owner column if it
    # predates per-user isolation, then assign any ownerless documents to the
    # earliest account so they remain visible.
    with engine.begin() as conn:
        conn.execute(
            text("ALTER TABLE documents ADD COLUMN IF NOT EXISTS user_id INTEGER")
        )
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_documents_user_id "
                "ON documents (user_id)"
            )
        )
        conn.execute(
            text(
                "UPDATE documents SET user_id = (SELECT MIN(id) FROM users) "
                "WHERE user_id IS NULL AND EXISTS (SELECT 1 FROM users)"
            )
        )
        # Drop stale group memberships where the document's owner differs from
        # the group's owner (left over from before per-user isolation).
        conn.execute(
            text(
                "DELETE FROM group_document gd USING groups g, documents d "
                "WHERE gd.group_id = g.id AND gd.document_id = d.id "
                "AND d.user_id IS DISTINCT FROM g.user_id"
            )
        )
    logger.info("Database initialised (pgvector + tables + indexes ready).")
