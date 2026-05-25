import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  BookText,
  Bot,
  Check,
  ChevronDown,
  CircleCheck,
  Copy,
  Database,
  ExternalLink,
  Layers,
  Plus,
  Route,
  Send,
  Sparkles,
  TriangleAlert,
  User,
} from "lucide-react";
import {
  getConversation,
  listDocuments,
  listGroups,
  streamQuery,
  type StreamDoneMeta,
} from "../api/client";
import type {
  Citation,
  DocumentSummary,
  GroupSummary,
  ImageOut,
  QueryResponse,
} from "../api/types";
import { useAuth } from "../auth/AuthContext";

type Scope = { kind: "all" | "doc" | "group"; id?: number };

const ROUTING_LABEL: Record<string, string> = {
  internal_lookup: "internal lookup",
  scrape_then_answer: "fresh scrape",
  refuse: "refused",
};

const SUGGESTIONS = [
  "What products or services are offered?",
  "Summarise this company in three sentences.",
  "Who is the intended audience?",
];

type AssistantMsg = {
  id: number;
  role: "assistant";
  text: string; // text revealed so far (typewriter)
  streaming?: boolean;
  status?: string; // transient status (e.g. "Scraping…")
  data?: QueryResponse;
  error?: boolean;
};
type ChatMessage = { id: number; role: "user"; content: string } | AssistantMsg;

let nextId = 1;

interface Props {
  conversationId: number | null;
  onConversationCreated: (id: number) => void;
  onConversationMissing: () => void;
  onRequireAuth: () => void;
  onGoToIngest: () => void;
}

export default function ChatPage({
  conversationId,
  onConversationCreated,
  onConversationMissing,
  onGoToIngest,
}: Props) {
  const { isAuthenticated } = useAuth();
  const [question, setQuestion] = useState("");
  const [scope, setScope] = useState<Scope>({ kind: "all" });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const closeRef = useRef<(() => void) | null>(null);

  // Typewriter state for the active assistant message.
  const activeIdRef = useRef<number | null>(null);
  const targetRef = useRef(""); // full text received so far
  const shownRef = useRef(0); // chars revealed so far
  const doneRef = useRef<StreamDoneMeta | "error" | null>(null);

  const { data: docs } = useQuery({ queryKey: ["documents"], queryFn: listDocuments });
  const { data: groups } = useQuery({
    queryKey: ["groups"],
    queryFn: listGroups,
    enabled: isAuthenticated,
  });
  const readyDocs = docs?.filter((d) => d.status === "ready") ?? [];

  let scopeLabel = "All documents";
  if (scope.kind === "doc") scopeLabel = readyDocs.find((d) => d.id === scope.id)?.domain ?? "Document";
  else if (scope.kind === "group") scopeLabel = groups?.find((g) => g.id === scope.id)?.name ?? "Group";

  // Load an existing conversation's messages (history).
  const { data: convo, isError: convoError } = useQuery({
    queryKey: ["conversation", conversationId],
    queryFn: () => getConversation(conversationId!),
    enabled: conversationId != null,
    retry: false,
  });

  // Stored conversation was deleted or belongs to another account — reset.
  useEffect(() => {
    if (convoError) onConversationMissing();
  }, [convoError, onConversationMissing]);

  useEffect(() => {
    if (!convo) return;
    setMessages(
      convo.messages.map((m) =>
        m.role === "user"
          ? { id: m.id, role: "user", content: m.content }
          : {
              id: m.id,
              role: "assistant",
              text: m.content,
              data: {
                query: "",
                answer: m.content,
                grounded: m.meta?.grounded ?? true,
                routing_decision: m.meta?.routing_decision ?? "internal_lookup",
                citations: m.meta?.citations ?? [],
                images: m.meta?.images ?? [],
                conversation_id: conversationId,
              },
            }
      )
    );
  }, [convo, conversationId]);

  // Typewriter loop: reveal queued characters, finalize when the stream is done.
  useEffect(() => {
    const iv = setInterval(() => {
      const aid = activeIdRef.current;
      if (aid == null) return;
      const target = targetRef.current;

      if (shownRef.current < target.length) {
        const backlog = target.length - shownRef.current;
        // Adaptive pacing: smooth when slow, catches up when backlog is large.
        const step = Math.min(Math.max(Math.ceil(backlog / 8), 1), 25);
        shownRef.current = Math.min(shownRef.current + step, target.length);
        const text = target.slice(0, shownRef.current);
        setMessages((prev) =>
          prev.map((m) => (m.id === aid && m.role === "assistant" ? { ...m, text } : m))
        );
        return;
      }

      // Fully revealed — finalize if the server signalled completion.
      const done = doneRef.current;
      if (!done) return;
      const finishedId = aid;
      activeIdRef.current = null;
      doneRef.current = null;
      setStreaming(false);

      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== finishedId || m.role !== "assistant") return m;
          if (done === "error") return { ...m, streaming: false, error: true, status: undefined };
          return {
            ...m,
            streaming: false,
            status: undefined,
            data: {
              query: "",
              answer: m.text,
              grounded: done.grounded,
              routing_decision: done.routing_decision,
              citations: done.citations ?? [],
              images: done.images ?? [],
              conversation_id: done.conversation_id,
            },
          };
        })
      );
      if (done !== "error" && done.conversation_id) onConversationCreated(done.conversation_id);
    }, 16);
    return () => clearInterval(iv);
  }, [onConversationCreated]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streaming]);

  // Cancel any open socket on unmount.
  useEffect(() => () => closeRef.current?.(), []);

  function send() {
    const q = question.trim();
    if (!q || streaming) return;

    const aid = nextId++;
    setMessages((m) => [
      ...m,
      { id: nextId++, role: "user", content: q },
      { id: aid, role: "assistant", text: "", streaming: true },
    ]);
    setQuestion("");
    if (taRef.current) taRef.current.style.height = "auto";

    activeIdRef.current = aid;
    targetRef.current = "";
    shownRef.current = 0;
    doneRef.current = null;
    setStreaming(true);

    closeRef.current = streamQuery(
      {
        query: q,
        document_id: scope.kind === "doc" ? scope.id : undefined,
        group_id: scope.kind === "group" ? scope.id : undefined,
        conversation_id: conversationId ?? undefined,
      },
      {
        onStatus: (message) =>
          setMessages((prev) =>
            prev.map((m) => (m.id === aid && m.role === "assistant" ? { ...m, status: message } : m))
          ),
        onToken: (delta) => {
          targetRef.current += delta;
        },
        onDone: (meta) => {
          doneRef.current = meta;
        },
        onError: () => {
          doneRef.current = "error";
        },
      }
    );
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  function autoGrow(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setQuestion(e.target.value);
    const el = taRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    }
  }

  const empty = messages.length === 0;

  return (
    <div className="flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        {empty ? (
          <EmptyState
            needsDocuments={isAuthenticated && readyDocs.length === 0}
            onGoToIngest={onGoToIngest}
            onPick={(s) => {
              setQuestion(s);
              taRef.current?.focus();
            }}
          />
        ) : (
          <div className="mx-auto max-w-3xl px-4 py-6">
            {messages.map((m) =>
              m.role === "user" ? (
                <UserBubble key={m.id} content={m.content} />
              ) : (
                <AssistantBubble key={m.id} message={m} />
              )
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto max-w-3xl">
          <div
            data-tour="composer"
            className="rounded-2xl border border-slate-300 bg-white p-2 shadow-sm focus-within:ring-2 focus-within:ring-slate-400"
          >
            <div className="px-1 pb-1.5" data-tour="scope">
              <ScopeSelector
                label={scopeLabel}
                docs={readyDocs}
                groups={groups ?? []}
                scope={scope}
                onChange={setScope}
              />
            </div>
            <div className="flex items-end gap-2">
              <textarea
                ref={taRef}
                rows={1}
                value={question}
                onChange={autoGrow}
                onKeyDown={onKeyDown}
                placeholder="Ask anything about your ingested sites…"
                className="max-h-[200px] flex-1 resize-none bg-transparent px-2 py-1.5 outline-none"
              />
              <button
                onClick={send}
                disabled={streaming || !question.trim()}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white transition hover:bg-slate-700 disabled:opacity-40"
                title="Send (Enter)"
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </div>
          <p className="mt-1.5 text-center text-xs text-slate-400">
            Answers are grounded only in ingested content.
            {!isAuthenticated && " Sign up to save your chat history."}
          </p>
        </div>
      </div>
    </div>
  );
}

function ScopeSelector({
  label,
  docs,
  groups,
  scope,
  onChange,
}: {
  label: string;
  docs: DocumentSummary[];
  groups: GroupSummary[];
  scope: Scope;
  onChange: (s: Scope) => void;
}) {
  const [open, setOpen] = useState(false);
  const pick = (s: Scope) => {
    onChange(s);
    setOpen(false);
  };
  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-100"
      >
        {scope.kind === "group" ? <Layers className="h-3.5 w-3.5" /> : <Database className="h-3.5 w-3.5" />}
        {label}
        <ChevronDown className={`h-3.5 w-3.5 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full z-20 mb-2 max-h-72 w-60 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg">
            <ScopeOption active={scope.kind === "all"} onClick={() => pick({ kind: "all" })}>
              All documents
            </ScopeOption>

            {groups.length > 0 && (
              <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Groups
              </p>
            )}
            {groups.map((g) => (
              <ScopeOption
                key={`g${g.id}`}
                active={scope.kind === "group" && scope.id === g.id}
                onClick={() => pick({ kind: "group", id: g.id })}
              >
                <span className="flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-slate-400" />
                  {g.name}
                  <span className="ml-auto text-[11px] text-slate-400">{g.document_count}</span>
                </span>
              </ScopeOption>
            ))}

            {docs.length > 0 && (
              <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Documents
              </p>
            )}
            {docs.map((d) => (
              <ScopeOption
                key={`d${d.id}`}
                active={scope.kind === "doc" && scope.id === d.id}
                onClick={() => pick({ kind: "doc", id: d.id })}
              >
                {d.domain}
              </ScopeOption>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ScopeOption({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`block w-full truncate rounded-md px-2.5 py-1.5 text-left text-sm transition hover:bg-slate-100 ${
        active ? "font-medium text-slate-900" : "text-slate-600"
      }`}
    >
      {children}
    </button>
  );
}

function Markdown({ children }: { children: string }) {
  return (
    <div
      className="prose prose-sm prose-slate max-w-none leading-relaxed
        prose-p:my-2.5 prose-p:text-[15px] prose-p:text-slate-700
        prose-headings:mb-2 prose-headings:mt-5 prose-headings:font-semibold prose-headings:text-slate-900
        prose-h1:text-lg prose-h2:text-base prose-h3:text-sm
        prose-strong:text-slate-900
        prose-ul:my-2.5 prose-ol:my-2.5 prose-li:my-1 prose-li:text-[15px] prose-li:text-slate-700
        prose-a:font-medium prose-a:text-blue-600 prose-a:no-underline hover:prose-a:underline
        prose-code:rounded prose-code:bg-slate-100 prose-code:px-1.5 prose-code:py-0.5 prose-code:text-[13px] prose-code:font-normal prose-code:text-slate-800 prose-code:before:content-none prose-code:after:content-none
        prose-pre:my-3 prose-pre:rounded-xl prose-pre:bg-slate-900 prose-pre:text-[13px]
        prose-blockquote:border-l-2 prose-blockquote:border-slate-300 prose-blockquote:pl-4 prose-blockquote:not-italic prose-blockquote:text-slate-600
        prose-hr:my-4 prose-hr:border-slate-200
        prose-table:text-[14px] prose-th:bg-slate-50 prose-th:px-3 prose-th:py-1.5 prose-td:px-3 prose-td:py-1.5 prose-table:border prose-table:border-slate-200 prose-th:border prose-th:border-slate-200 prose-td:border prose-td:border-slate-200"
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{children}</ReactMarkdown>
    </div>
  );
}

function EmptyState({
  needsDocuments,
  onGoToIngest,
  onPick,
}: {
  needsDocuments: boolean;
  onGoToIngest: () => void;
  onPick: (s: string) => void;
}) {
  if (needsDocuments) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-4 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white">
          <Database className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-xl font-semibold text-slate-900">No websites yet</h2>
        <p className="mt-1 max-w-md text-sm text-slate-500">
          Scrape a website first, then ask grounded questions about it here.
        </p>
        <button
          onClick={onGoToIngest}
          className="mt-5 flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-700"
        >
          <Plus className="h-4 w-4" /> Add a website
        </button>
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col items-center justify-center px-4 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white">
        <Sparkles className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-xl font-semibold text-slate-900">Ask about your ingested sites</h2>
      <p className="mt-1 max-w-md text-sm text-slate-500">
        I answer strictly from scraped content and cite my sources. Try one of these:
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => onPick(s)}
            className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function UserBubble({ content }: { content: string }) {
  return (
    <div className="mb-6 flex justify-end gap-3">
      <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-slate-900 px-4 py-2.5 text-white">
        {content}
      </div>
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-600">
        <User className="h-4 w-4" />
      </div>
    </div>
  );
}

function Dot({ delay = "0ms" }: { delay?: string }) {
  return (
    <span
      className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400"
      style={{ animationDelay: delay }}
    />
  );
}

// Remove bracketed citation markers like [1], [1][4], [1, 4, 6] from the prose
// (attribution lives in the Sources panel) and tidy the leftover spacing.
function stripCitations(text: string): string {
  return text
    .replace(/\[\s*\d+(?:\s*,\s*\d+)*\s*\]/g, "")
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ");
}

function domainLabel(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    const path = u.pathname.replace(/\/$/, "");
    return path && path !== "" ? `${host}${path}` : host;
  } catch {
    return url;
  }
}

function AssistantBubble({ message }: { message: AssistantMsg }) {
  const [copied, setCopied] = useState(false);
  const [showSources, setShowSources] = useState(false);
  const showThinking = message.streaming && message.text.length === 0;

  function copy() {
    navigator.clipboard.writeText(message.text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <div className="group mb-8 flex gap-3.5">
      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white">
        <Bot className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        {message.error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            Something went wrong. Is the backend running?
          </div>
        ) : showThinking ? (
          <div className="flex items-center gap-2 pt-1">
            <span className="flex items-center gap-1">
              <Dot /> <Dot delay="150ms" /> <Dot delay="300ms" />
            </span>
            {message.status && <span className="text-sm text-slate-500">{message.status}</span>}
          </div>
        ) : (
          <>
            {/* Answer as clean prose */}
            <div className="text-slate-800">
              <Markdown>{stripCitations(message.text)}</Markdown>
              {message.streaming && (
                <span className="ml-0.5 inline-block h-4 w-[3px] translate-y-0.5 animate-pulse rounded-full bg-slate-500 align-middle" />
              )}
            </div>

            {!message.streaming && message.data && (
              <>
                {/* Action row */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <StatusChip grounded={message.data.grounded} />
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                    <Route className="h-3.5 w-3.5" />
                    {ROUTING_LABEL[message.data.routing_decision]}
                  </span>
                  <button
                    onClick={copy}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                    title="Copy answer"
                  >
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </>
                    )}
                  </button>
                  {message.data.citations.length > 0 && (
                    <button
                      onClick={() => setShowSources((o) => !o)}
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                    >
                      <BookText className="h-3.5 w-3.5" />
                      {message.data.citations.length} source
                      {message.data.citations.length > 1 ? "s" : ""}
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition ${showSources ? "rotate-180" : ""}`}
                      />
                    </button>
                  )}
                </div>

                {/* Sources — shown only when clicked */}
                {showSources && message.data.citations.length > 0 && (
                  <div className="mt-3 space-y-1.5">
                    {message.data.citations.map((c, idx) => (
                      <SourceRow key={idx} index={idx + 1} citation={c} />
                    ))}
                  </div>
                )}

                {/* Images from the cited pages */}
                {message.data.images && message.data.images.length > 0 && (
                  <ImageGallery images={message.data.images} />
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ImageGallery({ images }: { images: ImageOut[] }) {
  return (
    <div className="mt-4">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Images</p>
      <div className="flex flex-wrap gap-2">
        {images.map((im, i) => (
          <a
            key={i}
            href={im.source_url || im.image_url}
            target="_blank"
            rel="noreferrer"
            title={im.alt || im.source_url}
            className="group/img h-24 w-24 overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
          >
            <img
              src={im.image_url}
              alt={im.alt}
              loading="lazy"
              onError={(e) => {
                const a = e.currentTarget.parentElement as HTMLElement | null;
                if (a) a.style.display = "none";
              }}
              className="h-full w-full object-cover transition group-hover/img:scale-105"
            />
          </a>
        ))}
      </div>
    </div>
  );
}

function StatusChip({ grounded }: { grounded: boolean }) {
  return grounded ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
      <CircleCheck className="h-3.5 w-3.5" /> grounded
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
      <TriangleAlert className="h-3.5 w-3.5" /> not grounded
    </span>
  );
}

function SourceRow({ index, citation }: { index: number; citation: Citation }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="flex items-center gap-2 px-2.5 py-2">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-slate-100 text-[11px] font-semibold text-slate-600">
          {index}
        </span>
        <button
          onClick={() => setOpen((o) => !o)}
          className="min-w-0 flex-1 truncate text-left text-sm text-slate-700 hover:text-slate-900"
          title={citation.chunk_text}
        >
          {domainLabel(citation.source_url)}
        </button>
        <span className="shrink-0 text-[11px] tabular-nums text-slate-400">
          {citation.score.toFixed(4)}
        </span>
        <a
          href={citation.source_url}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 text-slate-400 transition hover:text-blue-600"
          title="Open source"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
        <button
          onClick={() => setOpen((o) => !o)}
          className="shrink-0 text-slate-400 transition hover:text-slate-700"
          title={open ? "Hide passage" : "Show passage"}
        >
          <ChevronDown className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} />
        </button>
      </div>
      {open && (
        <p className="border-t border-slate-100 bg-slate-50 px-3 py-2 text-[13px] leading-relaxed text-slate-600">
          {citation.chunk_text}
        </p>
      )}
    </div>
  );
}
