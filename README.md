# iProcure — RAG Web-Intelligence System

An API-first **Retrieval-Augmented Generation** platform. Give it a website URL;
it scrapes and indexes the content, then answers questions **strictly grounded in
that content**, with citations and explicit refusal when the answer isn't there.

Built for the iProcure AI Assessment. Stack: **React (Vite) + FastAPI + PostgreSQL
(pgvector) + Neo4j + Docker**, using **OpenAI** for embeddings and generation.

---

## ✨ Features

**Core RAG (mandatory)**
- **Ingestion** — scrape a URL plus same-domain sub-pages (bounded crawl).
- **Vector storage** — clean → token-aware chunk → embed → store in pgvector.
- **Hybrid semantic retrieval** — pgvector cosine + Postgres full-text, fused.
- **Grounded answer generation** — context-only answers with inline citations.
- **Hallucination control** — two-layer refusal (retrieval gate + prompt rules).
- **Structured JSON output** — answer + grounded flag + routing + citations.

**Bonus enhancements (all implemented)**
- **Agentic routing** — a LangGraph "Guardian of Domain" picks *internal lookup* vs
  *fresh scrape* vs *refuse* per query.
- **Hybrid search** — keyword (BM25-style `ts_rank_cd`) + semantic, fused via
  Reciprocal Rank Fusion.
- **Knowledge graph** — LLM-extracted entities/relationships stored in Neo4j and
  visualised in the dashboard.

**Plus** a full React dashboard (ChatGPT-style chat · Ingest · Documents · Graph)
with **JWT auth**, a left **chat-history sidebar**, **WebSocket token streaming**
(answers type out letter-by-letter), **markdown-formatted** responses, and pgAdmin.

### Access model
- **Everything you create is private to your account** — documents, groups, and
  conversations are owner-scoped and never visible to other users.
- **Signing up / logging in** is required to ingest sites, browse your documents,
  build groups, and keep chat history. Anonymous visitors can still chat, but only
  via the agentic *scrape-then-answer* path (paste a URL in the question).
- The **knowledge graph (Neo4j)** maps entities/products/relationships from
  ingested content; it's **enabled by default** (`ENABLE_KNOWLEDGE_GRAPH=true`).

---

## 🏗️ Architecture

```
 React/Vite (nginx)  ──HTTP──▶  FastAPI backend  ──▶  PostgreSQL + pgvector   ◀── pgAdmin
                                       │                (chunks, vectors, FTS)
                                       ├──▶  Neo4j      (knowledge graph)
                                       └──▶  OpenAI     (embeddings + chat)
```

| Service  | Port (host)         | Purpose                                   |
|----------|---------------------|-------------------------------------------|
| frontend | http://localhost:8080 | Dashboard (nginx, proxies `/api`)       |
| backend  | http://localhost:8000 | FastAPI; OpenAPI docs at `/docs`        |
| postgres | localhost:5434      | Vector + relational store (→ container 5432) |
| pgadmin  | http://localhost:5050 | DB inspection UI                        |
| neo4j    | http://localhost:7474 | Knowledge graph browser (Bolt on 7687)  |

> **Portable:** every host port is overridable in `.env`
> (`FRONTEND_PORT`, `BACKEND_PORT`, `POSTGRES_HOST_PORT`, `PGADMIN_PORT`,
> `NEO4J_BROWSER_PORT`, `NEO4J_BOLT_PORT`) with the defaults shown above — change
> them if they clash on your machine. Nothing else is host-specific, so
> `cp .env.example .env && docker compose up --build` works anywhere Docker runs.

**👉 Full step-by-step setup instructions are in [`SETUP.md`](SETUP.md).**

### Disabling the knowledge graph (optional)
Set `ENABLE_KNOWLEDGE_GRAPH=false` in `.env`, comment out the `neo4j` service
(and the `backend` `depends_on: neo4j` + the `neo4jdata` volume) in
`docker-compose.yml`, then rebuild.

The **request flow** for a query: retrieve over the existing store → the Guardian
agent decides the path → (optionally scrape a named URL) → generate a grounded
answer → return JSON with citations.

---

## 🚀 Quick start

**Prerequisites:** Docker + Docker Compose.

```bash
# 1. Configure environment
cp .env.example .env
#    Edit .env and set OPENAI_API_KEY (a default .env is included for the assessment).

# 2. Launch everything
docker compose up --build

# 3. Open the dashboard
open http://localhost:8080        # API docs: http://localhost:8000/docs
```

First boot pulls images and installs deps (a few minutes). The backend waits for
Postgres + Neo4j healthchecks before starting.

> **Security:** `.env` is gitignored. Set a strong `JWT_SECRET`
> (`openssl rand -hex 32`) for any real deployment. The OpenAI key shared during
> setup was exposed in chat — **rotate it** at platform.openai.com/api-keys.

---

## 🔌 API overview

Full reference + examples in [`docs/api.md`](docs/api.md) and runnable samples in
[`docs/sample_requests.http`](docs/sample_requests.http). Interactive docs: `/docs`.

🔒 = requires `Authorization: Bearer <token>`.

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/auth/signup` | Create an account → returns JWT + user. |
| `POST` | `/api/auth/login` | Log in → returns JWT + user. |
| `GET`  | `/api/auth/me` | 🔒 Current user. |
| `POST` | `/api/ingest` | 🔒 Start ingesting a URL (async; returns `document_id`). |
| `GET`  | `/api/documents` | List ingested documents + status/counts. |
| `GET`  | `/api/documents/{id}` | Document detail / ingestion progress. |
| `DELETE` | `/api/documents/{id}` | 🔒 Delete a document, its chunks, and KG nodes. |
| `POST` | `/api/query` | Ask a question → grounded answer + citations. Saves to history when authed. |
| `WS`   | `/api/ws/query` | Streaming variant — emits `route`/`status`/`token`/`done` events. |
| `GET`  | `/api/conversations` | 🔒 List your saved conversations. |
| `GET`  | `/api/conversations/{id}` | 🔒 Conversation with its messages. |
| `PATCH`| `/api/conversations/{id}` | 🔒 Rename a conversation. |
| `DELETE` | `/api/conversations/{id}` | 🔒 Delete a conversation. |
| `GET`  | `/api/graph` | Knowledge-graph nodes/edges (optional `document_id`). |
| `GET`  | `/health` | Liveness + DB readiness. |

**Query response shape:**
```json
{
  "query": "What does the company offer?",
  "answer": "The company offers ... [1][2]",
  "grounded": true,
  "routing_decision": "internal_lookup",
  "citations": [
    { "source_url": "https://...", "chunk_text": "...", "score": 0.0312 }
  ]
}
```

---

## 🧠 Design decisions

### AI usage
- **Embeddings:** `text-embedding-3-small` (1536-d). Strong quality at low cost;
  ideal for high-volume chunk embedding. Dimension is config-driven (`EMBED_DIM`)
  so swapping to `-3-large` is a one-line change.
- **Generation:** `gpt-4o-mini` at `temperature=0` for deterministic, faithful
  answers. Model names live in `.env` — no code change to upgrade.
- **KG extraction:** `gpt-4o-mini` with JSON-mode structured output.

### Chunking strategy
Token-aware **recursive** splitting (`backend/app/services/chunker.py`):
1. Split on natural boundaries first — paragraphs, then sentences — so chunks stay
   semantically coherent rather than cut mid-thought.
2. Greedily pack units up to **~600 tokens** (measured with `tiktoken cl100k_base`,
   the embedding model's tokenizer family).
3. Carry an **~80-token overlap** tail between consecutive chunks so context isn't
   lost at boundaries.
4. Hard-split any single oversized unit by tokens as a fallback.

Each chunk keeps its `source_url` and position for accurate citations.

### Vector search & retrieval
- **pgvector** with an **HNSW** index (`vector_cosine_ops`) for fast approximate
  nearest-neighbour semantic search.
- **Postgres full-text** (`tsvector` + GIN index, `ts_rank_cd` ≈ BM25) for keyword
  matches — catches exact names, codes, and rare terms semantic search can miss.
- **Reciprocal Rank Fusion (RRF)** merges both ranked lists without needing
  comparable score scales: an item at rank *r* contributes `1/(k + r)`.

### Hallucination prevention (two layers)
1. **Retrieval gate** — if the best cosine similarity is below
   `SIMILARITY_THRESHOLD`, refuse *before* any LLM call.
2. **Prompt grounding** — the system prompt forbids outside knowledge and mandates
   a fixed refusal sentence when context is insufficient; we detect it and return
   `grounded: false` with no citations.

### Agentic routing (Guardian of Domain)
A compact **LangGraph** state machine (`services/router_agent.py`) routes each query:
`internal_lookup` when relevant content already exists, `scrape_then_answer` when
the query names a URL we haven't indexed (fetched on the fly), else `refuse`. The
chosen path is returned in every response and shown in the UI.

### Authentication & chat history
- **JWT** (HS256) bearer tokens; passwords hashed with **bcrypt**. The token is
  stored client-side and attached via an axios interceptor.
- `get_current_user` gates ingestion, deletion, and conversation routes;
  `get_optional_user` lets `/api/query` serve anonymous users while persisting
  history for signed-in ones (`conversations` → `messages`, with citation
  metadata stored as JSONB). Conversations are strictly owner-scoped.

### Streaming (WebSocket)
- `/api/ws/query` streams the answer with the **async OpenAI client** (`stream=True`),
  emitting `token` deltas as they arrive plus `route`/`status`/`done` events.
  Synchronous work (retrieval, scraping, persistence) runs in worker threads
  (`asyncio.to_thread`) so the event loop never blocks. nginx proxies the upgrade.
- The client buffers deltas and **reveals characters on a timer** (adaptive pacing)
  for a smooth letter-by-letter effect, then renders the final answer as markdown.

### Other choices
- **Synchronous SQLAlchemy (psycopg3)** for clarity/robustness; scraping is
  parallelised with a thread pool where latency matters.
- **Background ingestion** via FastAPI `BackgroundTasks` with a `status` field the
  dashboard polls — no extra broker needed at this scale.
- Schema bootstrapped on startup (pgvector extension + tables + indexes); Alembic
  intentionally deferred (see below).

---

## 🧪 Tests

```bash
docker compose run --rm backend pytest -q
```
Unit tests cover the highest-value pure logic: chunking (token budget + overlap),
RRF fusion ordering, the grounding/refusal gate, and the routing decision.

---

## ⚠️ Limitations & future improvements
- **JS-rendered sites**: handled via a Playwright fallback — pages that return
  little static text (SPAs, JS-loaded product listings/prices) are re-fetched in
  a headless Chromium so dynamic content is captured (`services/renderer.py`).
  Some large marketplaces still actively block headless browsers (Cloudflare etc.).
- **No auth / rate limiting** on the API — add API keys + a limiter for production.
- **Ingestion is in-process** — move to Celery/RQ + Redis for large crawls and retries.
- **Schema via `create_all`** — adopt Alembic migrations for evolving schemas.
- **`robots.txt` / crawl politeness** — honour robots and add per-host delays.
- **KG extraction** runs once over a capped text window — chunk-wise extraction with
  entity resolution would improve graph completeness.
- **Hybrid weighting** is plain RRF — could be tuned or learned per corpus.

---

## 📁 Repository layout
```
backend/   FastAPI app (api/, services/), tests, Dockerfile
frontend/  React + Vite dashboard, nginx, Dockerfile
docs/      api.md + sample_requests.http
docker-compose.yml, .env.example
```
