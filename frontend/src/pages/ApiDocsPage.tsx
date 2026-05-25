import { useState } from "react";
import { Check, Copy } from "lucide-react";

const METHOD_COLOR: Record<string, string> = {
  GET: "bg-blue-100 text-blue-700",
  POST: "bg-emerald-100 text-emerald-700",
  DELETE: "bg-red-100 text-red-700",
  PATCH: "bg-amber-100 text-amber-800",
  WS: "bg-violet-100 text-violet-700",
};

export default function ApiDocsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-10 pb-20">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">API Documentation</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          iProcure is an API-first RAG system. The two primary flows are{" "}
          <b>Website Scraping</b> (ingest a site) and <b>Chat</b> (ask questions
          grounded in that content). All bodies are JSON.
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <span className="rounded-md bg-slate-100 px-2 py-1 text-slate-600">
            Base URL: <code className="font-mono">http://localhost:8000</code>
          </span>
          <a
            href="http://localhost:8000/docs"
            target="_blank"
            rel="noreferrer"
            className="rounded-md bg-slate-100 px-2 py-1 text-blue-600 hover:underline"
          >
            Interactive Swagger ↗
          </a>
        </div>
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
          <p className="mb-1.5 font-medium text-slate-700">Request headers</p>
          <table className="font-mono text-xs">
            <tbody>
              <tr>
                <td className="pr-4 text-slate-500">Content-Type</td>
                <td>application/json <span className="font-sans text-slate-400">— for any request with a body</span></td>
              </tr>
              <tr>
                <td className="pr-4 text-slate-500">Authorization</td>
                <td>Bearer &lt;token&gt; <span className="font-sans text-slate-400">— required on 🔒 endpoints</span></td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 font-sans text-xs text-slate-400">
            Responses are <code className="font-mono">application/json</code>. Documents,
            groups and conversations are private to your account.
          </p>
        </div>
      </header>

      {/* ───────── Auth ───────── */}
      <Section title="1 · Authentication">
        <p className="text-sm text-slate-600">
          Get a token, then send it as a bearer header on subsequent calls.
        </p>
        <Endpoint method="POST" path="/api/auth/signup" />
        <Endpoint method="POST" path="/api/auth/login" />
        <ReqRes
          request={`POST /api/auth/login
Content-Type: application/json

{ "email": "you@example.com", "password": "secret123" }`}
          response={`{
  "access_token": "eyJhbGciOiJIUzI1Ni...",
  "token_type": "bearer",
  "user": { "id": 1, "email": "you@example.com", "created_at": "2026-05-25T10:00:00Z" }
}`}
        />
      </Section>

      {/* ───────── Website scraping ───────── */}
      <Section title="2 · Website Scraping">
        <p className="text-sm text-slate-600">
          Submit a URL. It crawls the main page + same-domain sub-pages (rendering
          JS-heavy pages in a headless browser when needed), cleans, chunks and
          embeds the text, and extracts images. Processing is asynchronous — poll
          for status.
        </p>

        <Endpoint method="POST" path="/api/ingest" lock />
        <Params
          rows={[
            ["url", "string (URL)", "required", "Root URL to scrape"],
            ["max_pages", "int 1–50", "10", "Max pages crawled"],
            ["max_depth", "int 0–3", "1", "Link depth from the root"],
          ]}
        />
        <ReqRes
          request={`POST /api/ingest
Authorization: Bearer <token>
Content-Type: application/json

{ "url": "https://books.toscrape.com/", "max_pages": 8, "max_depth": 1 }`}
          response={`// 202 Accepted
{ "document_id": 12, "status": "pending", "message": "Ingestion started." }

// 200 OK — already ingested (de-duplicated by domain)
{ "document_id": 12, "status": "ready", "message": "This website is already ingested — reusing it." }`}
        />

        <Note>
          Status lifecycle: <Pill>pending</Pill> → <Pill>scraping</Pill> →{" "}
          <Pill>embedding</Pill> → <Pill>ready</Pill> (or <Pill>error</Pill>).
        </Note>

        <Endpoint method="GET" path="/api/documents/{id}" lock />
        <p className="text-sm text-slate-600">Poll until <code>status</code> is <code>ready</code>.</p>
        <ReqRes
          response={`{
  "id": 12, "url": "https://books.toscrape.com/", "domain": "books.toscrape.com",
  "status": "ready", "pages_scraped": 8, "chunk_count": 142, "entity_count": 0,
  "error": null, "created_at": "2026-05-25T10:01:00Z", "updated_at": "2026-05-25T10:01:42Z"
}`}
        />

        <Endpoint method="GET" path="/api/documents" lock />
        <p className="text-sm text-slate-600">
          Lists the available (ingested) documents you can query — each with
          <code>id</code>, <code>domain</code>, <code>status</code> and chunk
          count. Use a document's <code>id</code> as <code>document_id</code> when
          chatting.
        </p>
        <Endpoint method="GET" path="/api/documents/{id}/detail" lock />
        <Endpoint method="DELETE" path="/api/documents/{id}" lock />

        <Endpoint method="GET" path="/api/search?q=..." lock />
        <p className="text-sm text-slate-600">
          Discover real, reachability-verified websites for a query; ingest the
          returned <code>url</code>s.
        </p>
        <ReqRes
          request={`GET /api/search?q=AI coding assistants&limit=6`}
          response={`{
  "query": "AI coding assistants",
  "results": [
    { "name": "GitHub Copilot", "url": "https://github.com", "domain": "github.com",
      "description": "AI pair programmer.", "already_ingested": false }
  ]
}`}
        />
      </Section>

      {/* ───────── Chat ───────── */}
      <Section title="3 · Chat (RAG)">
        <p className="text-sm text-slate-600">
          Retrieves the most relevant chunks (hybrid semantic + keyword search,
          fused by RRF) then answers <b>strictly from that context</b>. The
          response is a well-structured JSON object (for enterprise consumers)
          containing the <b>generated answer</b> plus the <b>citations</b> (chunk
          text + score) and <b>sources</b> (the distinct URLs used). This is the
          REST/JSON alternative to the WebSocket stream below. If the context
          can't support an answer it refuses (<code>grounded: false</code>).
        </p>

        <Endpoint method="POST" path="/api/query" />
        <Params
          rows={[
            ["query", "string", "required", "The question"],
            ["document_id", "int", "null", "Restrict to one document"],
            ["group_id", "int", "null", "Restrict to a group"],
            ["conversation_id", "int", "null", "Continue a saved chat"],
            ["top_k", "int 1–20", "8", "Chunks to retrieve"],
          ]}
        />
        <CodeBlock
          label="Request"
          body={`POST /api/query
Authorization: Bearer <token>
Content-Type: application/json

{ "query": "What books and their prices are available?", "document_id": 12 }`}
        />
        <CodeBlock
          label="Response — grounded"
          body={`{
  "query": "What books and their prices are available?",
  "answer": "Here are some titles and prices:\\n- A Light in the Attic — £51.77\\n- Soumission — £50.10",
  "grounded": true,
  "routing_decision": "internal_lookup",
  "citations": [
    { "source_url": "https://books.toscrape.com/", "chunk_text": "A Light in the Attic £51.77 ...", "score": 0.0312 }
  ],
  "sources": [ "https://books.toscrape.com/" ],
  "images": [
    { "image_url": "https://books.toscrape.com/.../cover.jpg", "alt": "A Light in the Attic", "source_url": "https://books.toscrape.com/" }
  ],
  "conversation_id": 45
}`}
        />
        <CodeBlock
          label="Response — out of context (refusal)"
          body={`{
  "query": "What is the capital of France?",
  "answer": "I don't have enough information in the ingested content to answer that.",
  "grounded": false,
  "routing_decision": "refuse",
  "citations": [], "images": [], "conversation_id": 45
}`}
        />
        <Note>
          <b>routing_decision</b>: <Pill>internal_lookup</Pill> (from your corpus) ·{" "}
          <Pill>scrape_then_answer</Pill> (a URL in the question was scraped on the
          fly) · <Pill>refuse</Pill> (nothing relevant).
        </Note>

        <Endpoint method="WS" path="/api/ws/query" />
        <p className="text-sm text-slate-600">
          Streaming version — open the socket, send <b>one</b> message, then read
          events as the answer types out. (The token is sent in the message body
          because browsers can't set WebSocket headers.)
        </p>
        <CodeBlock
          label="Client → server (once)"
          body={`{ "query": "What products and prices are available?", "document_id": 12, "token": "<jwt>" }`}
        />
        <CodeBlock
          label="Server → client (events)"
          body={`{ "type": "route",  "routing_decision": "internal_lookup" }
{ "type": "status", "message": "Scraping https://example.com…" }   // scrape path only
{ "type": "token",  "content": "Here are " }                       // repeated…
{ "type": "done",   "grounded": true, "routing_decision": "internal_lookup",
                    "citations": [...], "sources": ["https://..."], "images": [...], "conversation_id": 45 }
{ "type": "error",  "message": "..." }`}
        />
      </Section>

      {/* ───────── Supporting ───────── */}
      <Section title="4 · Conversations, Groups & Health">
        <Endpoint method="GET" path="/api/conversations" lock />
        <Endpoint method="GET" path="/api/conversations/{id}" lock />
        <Endpoint method="PATCH" path="/api/conversations/{id}" lock />
        <Endpoint method="DELETE" path="/api/conversations/{id}" lock />
        <p className="mb-3 text-sm text-slate-600">
          Saved chat history (each assistant message keeps its citations & images).
        </p>
        <Endpoint method="POST" path="/api/groups" lock />
        <Endpoint method="GET" path="/api/groups" lock />
        <Endpoint method="POST" path="/api/groups/{id}/documents" lock />
        <Endpoint method="DELETE" path="/api/groups/{id}/documents/{docId}" lock />
        <p className="mb-3 text-sm text-slate-600">
          Bundle your websites; chat across a group with <code>group_id</code>.
        </p>

        <Endpoint method="GET" path="/api/graph?document_id=..." lock />
        <p className="text-sm text-slate-600">
          Knowledge graph (Neo4j) — entities/products/relationships extracted from
          your documents. Owner-scoped; omit <code>document_id</code> for all your
          documents. Used for visualisation/exploration (not in answer generation).
        </p>
        <CodeBlock
          body={`{
  "document_id": 22,
  "nodes": [ { "id": "Albert Einstein", "label": "Albert Einstein", "type": "Person" } ],
  "edges": [ { "source": "Anthropic", "target": "Claude", "type": "develops" } ]
}`}
        />

        <Endpoint method="GET" path="/health" />
        <CodeBlock body={`{ "status": "ok", "database": true }`} />
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="border-b border-slate-200 pb-2 text-lg font-semibold text-slate-900">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Endpoint({ method, path, lock }: { method: string; path: string; lock?: boolean }) {
  return (
    <div className="mt-3 flex items-center gap-2">
      <span className={`rounded px-2 py-0.5 font-mono text-xs font-semibold ${METHOD_COLOR[method]}`}>
        {method}
      </span>
      <code className="font-mono text-sm text-slate-800">{path}</code>
      {lock && <span title="Requires auth">🔒</span>}
    </div>
  );
}

function Params({ rows }: { rows: string[][] }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2">Field</th>
            <th className="px-3 py-2">Type</th>
            <th className="px-3 py-2">Default</th>
            <th className="px-3 py-2">Notes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={r[0]}>
              <td className="px-3 py-2 font-mono text-xs text-slate-800">{r[0]}</td>
              <td className="px-3 py-2 text-slate-600">{r[1]}</td>
              <td className="px-3 py-2 text-slate-500">{r[2]}</td>
              <td className="px-3 py-2 text-slate-600">{r[3]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CodeBlock({ label, body }: { label?: string; body: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2">
      {label && (
        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">{label}</p>
      )}
      <div className="group relative">
        <button
          onClick={() => {
            navigator.clipboard.writeText(body).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="absolute right-2 top-2 rounded-md bg-slate-700/60 p-1.5 text-slate-300 opacity-0 transition hover:bg-slate-700 hover:text-white group-hover:opacity-100"
          title="Copy"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
        <pre className="overflow-x-auto rounded-xl bg-slate-900 p-4 text-[13px] leading-relaxed text-slate-100">
          <code>{body}</code>
        </pre>
      </div>
    </div>
  );
}

function ReqRes({ request, response }: { request?: string; response: string }) {
  return (
    <>
      {request && <CodeBlock label="Request" body={request} />}
      <CodeBlock label="Response" body={response} />
    </>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
      {children}
    </div>
  );
}

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs text-slate-700 ring-1 ring-slate-200">
      {children}
    </code>
  );
}
