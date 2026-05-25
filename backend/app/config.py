"""Application configuration, loaded from environment variables.

All tunables live here so behaviour can be changed via `.env` without code
edits. Validation happens at import time, so a misconfigured deployment fails
fast rather than at first request.
"""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # ── OpenAI ──
    openai_api_key: str
    openai_chat_model: str = "gpt-4o-mini"
    openai_embed_model: str = "text-embedding-3-small"
    embed_dim: int = 1536

    # ── Database ──
    database_url: str = "postgresql+psycopg://iprocure:iprocure@postgres:5432/iprocure"

    # ── Neo4j knowledge graph (optional bonus; disabled by default) ──
    enable_knowledge_graph: bool = False
    neo4j_uri: str = "bolt://neo4j:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = "neo4j"

    # ── RAG / retrieval ──
    chunk_tokens: int = 600
    chunk_overlap: int = 80
    retrieve_top_k: int = 8
    similarity_threshold: float = 0.2
    rrf_k: int = 60

    # ── Scraping ──
    max_pages: int = 10
    max_depth: int = 1
    scrape_timeout: int = 15
    # JS rendering (Playwright): re-fetch pages that yield little static text so
    # dynamic content (e.g. product listings, prices) is captured.
    scrape_render: bool = True
    render_min_chars: int = 500
    render_wait_ms: int = 2000

    # ── Auth ──
    jwt_secret: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 24 * 7  # 7 days

    # ── API ──
    cors_origins: str = "http://localhost:5173"
    log_level: str = "INFO"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    """Cached singleton so settings are parsed once per process."""
    return Settings()


settings = get_settings()
