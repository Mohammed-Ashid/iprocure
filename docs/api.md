# iProcure API Documentation

API-first Retrieval-Augmented Generation over scraped websites. The two primary
flows are **Website Scraping** (ingest a site) and **Chat** (ask questions
grounded in that content). Everything else (auth, documents, groups,
conversations) supports those two.

- **Base URL:** `http://localhost:8000`
- **Interactive (OpenAPI / Swagger):** `http://localhost:8000/docs`
- **Content type:** `application/json` for all request bodies.
- **Auth:** endpoints marked 🔒 require a header `Authorization: Bearer <token>`
  (obtain a token from `/api/auth/login` or `/api/auth/signup`).
- **Isolation:** documents, groups and conversations are private to the account
  that created them.

---

# 1. Authentication

You need an account to scrape sites and to save chat history. Get a token, then
send it as `Authorization: Bearer <token>` on subsequent calls.

### `POST /api/auth/signup` · `POST /api/auth/login`
**Request**
```json
{ "email": "you@example.com", "password": "secret123" }
```
**Response** `201` (signup) / `200` (login)
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer",
  "user": { "id": 1, "email": "you@example.com", "created_at": "2026-05-25T10:00:00Z" }
}
```
Errors: `409` email already registered (signup) · `401` invalid credentials (login).

---

# 2. Website Scraping  🔒

Submit a URL; the backend crawls it (main page + same-domain sub-pages, bounded
by `max_pages`/`max_depth`), renders JS-heavy pages in a headless browser when
the static HTML is thin, cleans + chunks the text, embeds it into pgvector, and
extracts page images. Processing runs in the background — poll for status.

## `POST /api/ingest`  🔒
Start ingesting a website.

**Request**
| Field | Type | Default | Notes |
|-------|------|---------|-------|
| `url` | string (URL) | — | **Required.** Root URL to scrape. |
| `max_pages` | int (1–50) | `10` | Max pages crawled. |
| `max_depth` | int (0–3) | `1` | Link-following depth from the root. |

```json
{ "url": "https://books.toscrape.com/", "max_pages": 8, "max_depth": 1 }
```

**Response** `202 Accepted` — processing started:
```json
{
  "document_id": 12,
  "status": "pending",
  "message": "Ingestion started."
}
```

**De-duplication.** If you already ingested this website (same domain, not
failed), the existing document is reused and you get `200 OK` instead:
```json
{
  "document_id": 12,
  "status": "ready",
  "message": "This website is already ingested — reusing it."
}
```

### Ingestion status lifecycle
Poll `GET /api/documents/{id}` until `status` is `ready` or `error`:

```
pending → scraping → embedding → ready
                                ↘ error
```

## `GET /api/documents/{id}`  🔒 — poll progress
**Response** `200`
```json
{
  "id": 12,
  "url": "https://books.toscrape.com/",
  "domain": "books.toscrape.com",
  "status": "ready",
  "pages_scraped": 8,
  "chunk_count": 142,
  "entity_count": 0,
  "error": null,
  "created_at": "2026-05-25T10:01:00Z",
  "updated_at": "2026-05-25T10:01:42Z"
}
```

## `GET /api/documents`  🔒 — list your documents
Returns an array of the object above (your documents only, newest first).

## `GET /api/documents/{id}/detail`  🔒
Adds scraped pages, content samples and images to the summary:
```json
{
  "id": 12, "domain": "books.toscrape.com", "status": "ready",
  "pages_scraped": 8, "chunk_count": 142, "entity_count": 0,
  "pages": [ { "url": "https://books.toscrape.com/", "chunks": 18 } ],
  "sample_chunks": [ "A Light in the Attic £51.77 In stock ..." ],
  "images": [
    { "image_url": "https://books.toscrape.com/media/cache/.../cover.jpg",
      "alt": "A Light in the Attic", "source_url": "https://books.toscrape.com/" }
  ]
}
```

## `DELETE /api/documents/{id}`  🔒
Deletes the document, its chunks and images. Returns `204`.

## `GET /api/search?q=...`  🔒 — discover websites
AI suggests real, reachable websites for a query (each candidate is verified to
respond over HTTP). Use the returned `url`s with `POST /api/ingest`.

**Request:** `GET /api/search?q=AI%20coding%20assistants&limit=6`

**Response** `200`
```json
{
  "query": "AI coding assistants",
  "results": [
    { "name": "GitHub Copilot", "url": "https://github.com",
      "domain": "github.com", "description": "AI pair programmer.",
      "already_ingested": false }
  ]
}
```

---

# 3. Chat (RAG)

Ask a question; the system retrieves the most relevant chunks (hybrid semantic +
keyword search), then an LLM answers **strictly from that context**, returning
citations and any relevant images. If the context can't support an answer, it
refuses (`grounded: false`). There are two endpoints: a normal JSON endpoint and
a WebSocket that streams the answer token-by-token.

### Scoping a question
By default a query searches **all of your documents**. Narrow it with one of:
- `document_id` — a single website you own.
- `group_id` — all websites in one of your groups.

### Routing (Guardian of Domain)
Every answer reports a `routing_decision`:
| Value | Meaning |
|-------|---------|
| `internal_lookup` | Answered from already-ingested content. |
| `scrape_then_answer` | The question contained a URL not yet ingested — it was scraped on the fly, then answered. |
| `refuse` | Nothing relevant was found; the system declined to answer. |

## `POST /api/query`
Open to anonymous callers, but since documents are per-user, signed-in users get
their own corpus (and the turn is saved to history). Send the token to personalise.

**Request**
| Field | Type | Default | Notes |
|-------|------|---------|-------|
| `query` | string | — | **Required.** The question. |
| `document_id` | int | `null` | Restrict to one document. |
| `group_id` | int | `null` | Restrict to a group of documents. |
| `conversation_id` | int | `null` | Continue a saved conversation (authed). |
| `top_k` | int (1–20) | `8` | Chunks to retrieve. |

```json
{ "query": "What books and their prices are available?", "document_id": 12 }
```

**Response** `200` — grounded answer:
```json
{
  "query": "What books and their prices are available?",
  "answer": "Here are some titles and prices:\n\n- A Light in the Attic — £51.77\n- Tipping the Velvet — £53.74\n- Soumission — £50.10",
  "grounded": true,
  "routing_decision": "internal_lookup",
  "citations": [
    {
      "source_url": "https://books.toscrape.com/",
      "chunk_text": "A Light in the Attic £51.77 In stock ...",
      "score": 0.0312
    }
  ],
  "sources": [ "https://books.toscrape.com/" ],
  "images": [
    { "image_url": "https://books.toscrape.com/media/cache/.../cover.jpg",
      "alt": "A Light in the Attic", "source_url": "https://books.toscrape.com/" }
  ],
  "conversation_id": 45
}
```

**Response** `200` — out-of-context (refusal, hallucination control):
```json
{
  "query": "What is the capital of France?",
  "answer": "I don't have enough information in the ingested content to answer that.",
  "grounded": false,
  "routing_decision": "refuse",
  "citations": [],
  "images": [],
  "conversation_id": 45
}
```

**Agentic example** — the question names a fresh URL:
```json
// Request
{ "query": "Summarise what https://example.com is about" }
// Response (abridged)
{ "answer": "Example.com is a domain reserved for use in documentation...",
  "grounded": true, "routing_decision": "scrape_then_answer", "citations": [ ... ] }
```

## `WS /api/ws/query` — streaming chat
Same logic as `POST /api/query`, but the answer streams in so the UI can type it
out. Open the socket, send **one** JSON message, then read events.

**Client → server** (once):
```json
{
  "query": "What products and prices are available?",
  "document_id": 12,
  "group_id": null,
  "conversation_id": null,
  "token": "<jwt>"
}
```
> Browsers can't set headers on a WebSocket, so the bearer `token` is sent inside
> this first message instead of an `Authorization` header.

**Server → client** events (JSON, one per frame):
```jsonc
{ "type": "route",  "routing_decision": "internal_lookup" }
{ "type": "status", "message": "Scraping https://example.com…" }   // scrape path only
{ "type": "token",  "content": "Here are " }                       // repeated…
{ "type": "token",  "content": "some titles" }
{ "type": "done",
  "grounded": true,
  "routing_decision": "internal_lookup",
  "citations": [ { "source_url": "...", "chunk_text": "...", "score": 0.0312 } ],
  "images": [ { "image_url": "...", "alt": "...", "source_url": "..." } ],
  "conversation_id": 45 }
{ "type": "error",  "message": "..." }                             // on failure
```
Accumulate `token.content` for the live answer; the final `done` event carries
the same grounding/citations/images/conversation_id as the REST response. The
server closes the socket after `done`.

---

# 4. Conversations (chat history)  🔒

- `POST /api/conversations` — create an empty conversation → `{id, title, document_count?, created_at}`.
- `GET /api/conversations` — your conversations, newest first.
- `GET /api/conversations/{id}` — conversation with its `messages[]`; each message
  has `role` (`user`|`assistant`), `content`, and (assistant turns) a `meta`
  object `{ grounded, routing_decision, citations, images }`.
- `PATCH /api/conversations/{id}` — `{ "title": "..." }` to rename.
- `DELETE /api/conversations/{id}` — delete (`204`).

A `POST /api/query` (or WS query) made **with** a token is appended to a
conversation — pass `conversation_id` to continue one, or omit it to start a new
one; the response echoes the `conversation_id`.

---

# 5. Groups  🔒

Bundle several of your websites into a collection and chat across all of them by
passing `group_id` to `/api/query`.

- `POST /api/groups` — `{ "name": "Suppliers" }` → group summary.
- `GET /api/groups` — your groups `[{ id, name, document_count, created_at }]`.
- `GET /api/groups/{id}` — group with its `documents[]`.
- `PATCH /api/groups/{id}` — `{ "title": "New name" }` to rename.
- `DELETE /api/groups/{id}` — delete the group (documents are untouched).
- `POST /api/groups/{id}/documents` — `{ "document_id": 12 }` add (must be yours).
- `DELETE /api/groups/{id}/documents/{document_id}` — remove from the group.

---

# 6. Health & misc

- `GET /health` → `{ "status": "ok", "database": true }` (liveness + DB readiness).
- `GET /api/graph?document_id=` 🔒 → knowledge graph nodes/edges (Neo4j),
  owner-scoped; omit `document_id` for all your documents. Enabled when
  `ENABLE_KNOWLEDGE_GRAPH=true` (default), else returns an empty graph. Used for
  visualisation/exploration — **not** part of answer generation.
  ```json
  { "document_id": 22,
    "nodes": [ { "id": "Albert Einstein", "label": "Albert Einstein", "type": "Person" } ],
    "edges": [ { "source": "Anthropic", "target": "Claude", "type": "develops" } ] }
  ```

---

# Appendix — shared objects

**Citation**
```json
{ "source_url": "https://…", "chunk_text": "supporting text…", "score": 0.0312 }
```
**Image**
```json
{ "image_url": "https://…/img.jpg", "alt": "caption", "source_url": "https://…/page" }
```
**Common status codes:** `200` ok · `201` created · `202` accepted (async) ·
`204` no content · `401` not authenticated · `404` not found / not yours ·
`409` duplicate · `422` validation error.
