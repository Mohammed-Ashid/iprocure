"""Pydantic request/response models — the public API contract.

These drive the auto-generated OpenAPI docs at /docs, so field descriptions and
examples here double as API documentation for enterprise consumers.
"""

from datetime import datetime

from pydantic import BaseModel, Field, HttpUrl

# Lightweight email check — avoids pulling in email-validator and lets demo
# accounts use any plausible address.
_EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"


# ───────────────────────── Ingestion ─────────────────────────
class IngestRequest(BaseModel):
    url: HttpUrl = Field(..., description="Root website URL to scrape and ingest.")
    max_pages: int | None = Field(
        None, ge=1, le=50, description="Max pages to crawl (defaults to server config)."
    )
    max_depth: int | None = Field(
        None, ge=0, le=3, description="Link-following depth from the root page."
    )

    model_config = {
        "json_schema_extra": {
            "example": {"url": "https://www.anthropic.com", "max_pages": 10, "max_depth": 1}
        }
    }


class DocumentSummary(BaseModel):
    id: int
    url: str
    domain: str
    status: str
    pages_scraped: int
    chunk_count: int
    entity_count: int
    error: str | None = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class IngestResponse(BaseModel):
    document_id: int
    status: str
    message: str


# ───────────────────────── Query ─────────────────────────
class QueryRequest(BaseModel):
    query: str = Field(..., min_length=1, description="The user's natural-language question.")
    document_id: int | None = Field(
        None, description="Restrict retrieval to a single ingested document."
    )
    group_id: int | None = Field(
        None, description="Restrict retrieval to all documents in a group."
    )
    conversation_id: int | None = Field(
        None, description="Append to an existing conversation (authenticated users)."
    )
    top_k: int | None = Field(
        None, ge=1, le=20, description="Number of chunks to retrieve (defaults to config)."
    )

    model_config = {
        "json_schema_extra": {
            "example": {"query": "What products does the company offer?", "top_k": 6}
        }
    }


class Citation(BaseModel):
    source_url: str = Field(..., description="URL the supporting text was scraped from.")
    chunk_text: str = Field(..., description="The retrieved text used to ground the answer.")
    score: float = Field(..., description="Fused relevance score (higher = more relevant).")


class ImageOut(BaseModel):
    image_url: str
    alt: str = ""
    source_url: str = ""


class QueryResponse(BaseModel):
    query: str
    answer: str
    grounded: bool = Field(
        ..., description="True if the answer is supported by ingested content."
    )
    routing_decision: str = Field(
        ..., description="Path chosen by the Guardian-of-Domain agent."
    )
    citations: list[Citation]
    sources: list[str] = Field(
        default_factory=list,
        description="Distinct source URLs used to formulate the answer (citations).",
    )
    images: list[ImageOut] = Field(default_factory=list, description="Relevant images from cited pages.")
    conversation_id: int | None = Field(
        None, description="Set when the turn was saved to a conversation (authed users)."
    )

    model_config = {
        "json_schema_extra": {
            "example": {
                "query": "What products does the company offer?",
                "answer": "The company offers an AI assistant called Claude...",
                "grounded": True,
                "routing_decision": "internal_lookup",
                "citations": [
                    {
                        "source_url": "https://www.anthropic.com/product",
                        "chunk_text": "Claude is an AI assistant...",
                        "score": 0.0312,
                    }
                ],
            }
        }
    }


# ───────────────────────── Knowledge graph ─────────────────────────
class GraphNode(BaseModel):
    id: str
    label: str
    type: str


class GraphEdge(BaseModel):
    source: str
    target: str
    type: str


class GraphResponse(BaseModel):
    document_id: int | None
    nodes: list[GraphNode]
    edges: list[GraphEdge]


# ───────────────────────── Auth ─────────────────────────
class SignupRequest(BaseModel):
    email: str = Field(..., pattern=_EMAIL_PATTERN, description="Account email.")
    password: str = Field(..., min_length=6, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(..., pattern=_EMAIL_PATTERN)
    password: str = Field(..., min_length=1, max_length=128)


class UserOut(BaseModel):
    id: int
    email: str
    created_at: datetime

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# ───────────────────────── Conversations ─────────────────────────
class ConversationSummary(BaseModel):
    id: int
    title: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class MessageOut(BaseModel):
    id: int
    role: str
    content: str
    meta: dict | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class ConversationDetail(ConversationSummary):
    messages: list[MessageOut]


class RenameConversationRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)


# ───────────────────────── Website discovery ─────────────────────────
class SearchResult(BaseModel):
    name: str
    url: str
    domain: str
    description: str
    already_ingested: bool = False


class SearchResponse(BaseModel):
    query: str
    results: list[SearchResult]


# ───────────────────────── Document detail ─────────────────────────
class PageInfo(BaseModel):
    url: str
    chunks: int


class DocumentDetail(DocumentSummary):
    pages: list[PageInfo]
    sample_chunks: list[str]
    images: list[ImageOut]


# ───────────────────────── Groups ─────────────────────────
class CreateGroupRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)


class GroupSummary(BaseModel):
    id: int
    name: str
    document_count: int
    created_at: datetime


class GroupDetail(BaseModel):
    id: int
    name: str
    created_at: datetime
    documents: list[DocumentSummary]


class AddDocumentRequest(BaseModel):
    document_id: int
