# iProcure — Setup Guide

How to run the full stack on your machine. Everything runs in Docker, so the only
things you install are Docker and (optionally) an OpenAI key.

---

## 1. Prerequisites

- **Docker** + **Docker Compose** (Docker Desktop on Mac/Windows, or Docker Engine
  + the `docker compose` plugin on Linux). That's it — Python/Node are **not**
  needed on the host; they run inside containers.
- **An OpenAI API key** (for embeddings, answer generation, and entity extraction).
- ~6 GB free disk (the backend image bundles a headless Chromium for JS rendering,
  and Neo4j is included for the knowledge graph).

Check Docker is ready:
```bash
docker --version
docker compose version
```

---

## 2. Configure environment

From the project root:
```bash
cp .env.example .env
```
Open `.env` and set your OpenAI key (the only value you *must* change):
```ini
OPENAI_API_KEY=sk-...your-key...
```
Recommended for anything beyond local testing — set strong secrets:
```ini
POSTGRES_PASSWORD=...        # database password
JWT_SECRET=...               # openssl rand -hex 32
NEO4J_AUTH=neo4j/...         # "user/password"
NEO4J_PASSWORD=...           # must match the password in NEO4J_AUTH
PGADMIN_DEFAULT_PASSWORD=...
```

> **Ports.** Host ports default to `8080` (app), `8000` (API), `5434` (Postgres),
> `5050` (pgAdmin), `7474/7687` (Neo4j). If any clash on your machine, override
> them in `.env` (`FRONTEND_PORT`, `BACKEND_PORT`, `POSTGRES_HOST_PORT`,
> `PGADMIN_PORT`, `NEO4J_BROWSER_PORT`, `NEO4J_BOLT_PORT`).

---

## 3. Build & run

```bash
docker compose up --build
```
First run pulls images and installs dependencies (a few minutes — the Playwright
and Neo4j images are large). The backend waits for Postgres **and** Neo4j to be
healthy before starting. When you see the backend report
`Application startup complete`, it's ready.

Run detached (in the background) instead:
```bash
docker compose up --build -d
docker compose ps          # check status
docker compose logs -f backend
```

---

## 4. Open the app

| What | URL | Credentials |
|------|-----|-------------|
| **App (dashboard)** | http://localhost:8080 | sign up in the UI |
| API (Swagger/OpenAPI) | http://localhost:8000/docs | — |
| pgAdmin (inspect Postgres) | http://localhost:5050 | `PGADMIN_DEFAULT_EMAIL` / `PGADMIN_DEFAULT_PASSWORD` from `.env` |
| Neo4j Browser (knowledge graph) | http://localhost:7474 | user/password from `NEO4J_AUTH` |

### First run-through
1. Open http://localhost:8080 — a quick guided tour starts automatically.
2. **Sign up** (top of the sidebar) — needed to ingest sites and save chats.
3. **Ingest** tab → *Discover* a site (e.g. search "books") or paste a URL
   (e.g. `https://books.toscrape.com/`). Watch it reach **ready** under *In progress*.
4. **Chat** → ask *"What products and prices are available?"* — you'll get a
   grounded answer with citations and images.
5. **Knowledge graph** tab → see the entities/relationships extracted from the site.

---

## 5. Knowledge graph (Neo4j)

Enabled by default (`ENABLE_KNOWLEDGE_GRAPH=true`). During ingestion the LLM
extracts entities, products and relationships into Neo4j; view them in the app's
**Knowledge graph** tab or the Neo4j Browser.

To turn it off: set `ENABLE_KNOWLEDGE_GRAPH=false` in `.env`, comment out the
`neo4j` service (and the `backend` `depends_on: neo4j` + the `neo4jdata` volume)
in `docker-compose.yml`, and restart.

---

## 6. Useful commands

```bash
docker compose ps                       # service status / health
docker compose logs -f backend          # follow backend logs
docker compose run --rm backend pytest  # run the backend test suite
docker compose restart backend          # restart after editing .env
docker compose down                     # stop everything (keeps data)
docker compose down -v                  # stop AND wipe all data (fresh start)
```

---

## 7. Troubleshooting

- **`port is already allocated`** — another process/container uses that port.
  Override the relevant `*_PORT` in `.env` and re-run, or free the port.
- **First build is slow / large** — expected: the backend image ships Chromium
  (Playwright) and the stack includes Neo4j. Subsequent builds are cached and fast.
- **Answers say "I don't have enough information"** — the site had little
  extractable text (some sites block bots or are JS-walled). Try a content-rich
  site; `books.toscrape.com` / `quotes.toscrape.com` are reliable for testing.
- **OpenAI errors** — check `OPENAI_API_KEY` in `.env` and that the key has quota,
  then `docker compose restart backend`.
- **Frontend looks stale after an update** — hard-refresh (Cmd/Ctrl + Shift + R).

---

## 8. Architecture (quick map)

- **frontend** — React + Vite dashboard (served by nginx, proxies `/api`).
- **backend** — FastAPI: scraping (httpx + Playwright), chunking, OpenAI
  embeddings + chat, hybrid retrieval (pgvector + Postgres FTS, fused by RRF).
- **postgres** — pgvector vector store + relational data (users, documents,
  chunks, groups, conversations).
- **neo4j** — knowledge graph (entities & relationships).
- **pgadmin** — database inspection UI.

See `README.md` for design details and `docs/api.md` (or the in-app **API docs**
tab) for the full API reference.
