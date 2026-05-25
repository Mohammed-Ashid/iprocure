import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CheckCircle2,
  Globe,
  Info,
  Link2,
  Loader2,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { ingestUrl, listDocuments, searchWebsites } from "../api/client";
import type { DocumentSummary, SearchResult } from "../api/types";
import { Card, StatusPill } from "../components/ui";

const ACTIVE = ["pending", "scraping", "embedding", "extracting"];
const STAGES = ["pending", "scraping", "embedding", "extracting", "ready"];

type Mode = "discover" | "url";

export default function IngestPage() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("discover");
  const [notice, setNotice] = useState<{ kind: "info" | "ok"; text: string } | null>(null);

  const { data: docs } = useQuery({
    queryKey: ["documents"],
    queryFn: listDocuments,
    refetchInterval: (q) => {
      const data = q.state.data as DocumentSummary[] | undefined;
      return data?.some((d) => ACTIVE.includes(d.status)) ? 1500 : 8000;
    },
  });
  const active = docs?.filter((d) => ACTIVE.includes(d.status)) ?? [];

  function flash(kind: "info" | "ok", text: string) {
    setNotice({ kind, text });
    queryClient.invalidateQueries({ queryKey: ["documents"] });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Add websites</h1>
        <p className="mt-1 text-sm text-slate-500">
          Discover sites to research, or paste a URL. Each is scraped, embedded and graphed.
        </p>
      </div>

      {/* Mode switch */}
      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        <ModeTab active={mode === "discover"} onClick={() => setMode("discover")} icon={Search}>
          Discover
        </ModeTab>
        <ModeTab active={mode === "url"} onClick={() => setMode("url")} icon={Link2}>
          Add by URL
        </ModeTab>
      </div>

      {mode === "discover" ? (
        <DiscoverPanel onAdded={flash} />
      ) : (
        <UrlPanel onAdded={flash} />
      )}

      {notice && (
        <div
          className={`flex items-start gap-2 rounded-lg p-3 text-sm ${
            notice.kind === "ok" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"
          }`}
        >
          {notice.kind === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Live in-progress list — persists across refresh (sourced from backend). */}
      <div>
        <div className="mb-2 flex items-center gap-2">
          <h2 className="text-sm font-semibold text-slate-700">In progress</h2>
          {active.length > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-200 px-1.5 text-xs font-medium text-slate-600">
              {active.length}
            </span>
          )}
        </div>
        {active.length === 0 ? (
          <Card className="p-6 text-center text-sm text-slate-500">
            Nothing is being ingested right now.
          </Card>
        ) : (
          <div className="space-y-3">
            {active.map((doc) => (
              <ActiveCard key={doc.id} doc={doc} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ModeTab({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof Search;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
        active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
      }`}
    >
      <Icon className="h-4 w-4" />
      {children}
    </button>
  );
}

const DISCOVER_KEY = "iprocure_discover";

function loadDiscover(): { term?: string; results?: SearchResult[]; selected?: string[] } {
  try {
    return JSON.parse(sessionStorage.getItem(DISCOVER_KEY) || "{}");
  } catch {
    return {};
  }
}

function DiscoverPanel({ onAdded }: { onAdded: (k: "info" | "ok", t: string) => void }) {
  // Restore the last search so a refresh doesn't lose the results.
  const [term, setTerm] = useState(() => loadDiscover().term ?? "");
  const [results, setResults] = useState<SearchResult[]>(() => loadDiscover().results ?? []);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(loadDiscover().selected ?? [])
  );

  useEffect(() => {
    sessionStorage.setItem(
      DISCOVER_KEY,
      JSON.stringify({ term, results, selected: [...selected] })
    );
  }, [term, results, selected]);

  const search = useMutation({
    mutationFn: (q: string) => searchWebsites(q),
    onSuccess: (r) => {
      setResults(r);
      setSelected(new Set());
    },
  });

  const add = useMutation({
    mutationFn: async (urls: string[]) => {
      await Promise.all(urls.map((u) => ingestUrl(u)));
    },
    onSuccess: (_, urls) => {
      onAdded("ok", `Added ${urls.length} website${urls.length > 1 ? "s" : ""} for ingestion.`);
      setSelected(new Set());
    },
  });

  function toggle(url: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(url) ? next.delete(url) : next.add(url);
      return next;
    });
  }

  function clearSearch() {
    setTerm("");
    setResults([]);
    setSelected(new Set());
    search.reset();
  }

  const hasSearch = term.trim().length > 0 || results.length > 0;

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (term.trim()) search.mutate(term.trim());
        }}
        className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 focus-within:ring-2 focus-within:ring-slate-400"
      >
        <Search className="h-4 w-4 text-slate-400" />
        <input
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Search the web, e.g. 'project management tools' or 'Anthropic'"
          className="w-full py-2.5 outline-none"
        />
        {hasSearch && (
          <button
            type="button"
            onClick={clearSearch}
            title="Clear search"
            className="shrink-0 rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        <button
          type="submit"
          disabled={search.isPending || !term.trim()}
          className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-slate-700 disabled:opacity-50"
        >
          {search.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          Search
        </button>
      </form>

      {search.isPending && (
        <p className="mt-6 flex items-center justify-center gap-2 text-sm text-slate-500">
          <Sparkles className="h-4 w-4" /> Finding relevant websites…
        </p>
      )}

      {search.isError && (
        <p className="mt-4 text-sm text-red-600">Search failed. Please try again.</p>
      )}

      {!search.isPending && results.length > 0 && (
        <>
          <div className="mt-5 space-y-2">
            {results.map((r) => (
              <ResultCard
                key={r.url}
                result={r}
                selected={selected.has(r.url)}
                onToggle={() => toggle(r.url)}
              />
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
            <span className="text-sm text-slate-500">
              {selected.size} selected
            </span>
            <button
              onClick={() => add.mutate([...selected])}
              disabled={selected.size === 0 || add.isPending}
              className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700 disabled:opacity-40"
            >
              {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add {selected.size || ""} for ingestion
            </button>
          </div>
        </>
      )}

      {!search.isPending && search.isSuccess && results.length === 0 && (
        <p className="mt-6 text-center text-sm text-slate-500">
          No reachable websites found. Try a different search or add a URL directly.
        </p>
      )}
    </div>
  );
}

function ResultCard({
  result,
  selected,
  onToggle,
}: {
  result: SearchResult;
  selected: boolean;
  onToggle: () => void;
}) {
  const disabled = result.already_ingested;
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onToggle}
      disabled={disabled}
      className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
        disabled
          ? "cursor-default border-slate-200 bg-slate-50 opacity-70"
          : selected
            ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
            : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"
      }`}
    >
      <span
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
          selected || disabled ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300"
        }`}
      >
        {(selected || disabled) && <Check className="h-3.5 w-3.5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium text-slate-900">{result.name}</span>
          {disabled && (
            <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
              added
            </span>
          )}
        </span>
        <span className="block truncate text-xs text-blue-600">{result.domain}</span>
        {result.description && (
          <span className="mt-1 block text-sm text-slate-500">{result.description}</span>
        )}
      </span>
    </button>
  );
}

function UrlPanel({ onAdded }: { onAdded: (k: "info" | "ok", t: string) => void }) {
  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(10);
  const [maxDepth, setMaxDepth] = useState(1);

  const ingest = useMutation({
    mutationFn: () => ingestUrl(url, maxPages, maxDepth),
    onSuccess: (res) => {
      const dedup = /already/i.test(res.message);
      onAdded(dedup ? "info" : "ok", res.message);
      if (!dedup) setUrl("");
    },
  });

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) ingest.mutate();
        }}
        className="space-y-4"
      >
        <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 focus-within:ring-2 focus-within:ring-slate-400">
          <Globe className="h-4 w-4 text-slate-400" />
          <input
            type="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://www.example.com"
            className="w-full py-2.5 outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700">Max pages</label>
            <input
              type="number"
              min={1}
              max={50}
              value={maxPages}
              onChange={(e) => setMaxPages(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:ring-2 focus:ring-slate-400"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Crawl depth</label>
            <input
              type="number"
              min={0}
              max={3}
              value={maxDepth}
              onChange={(e) => setMaxDepth(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:ring-2 focus:ring-slate-400"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={ingest.isPending || !url.trim()}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 py-2.5 font-medium text-white transition hover:bg-slate-700 disabled:opacity-50"
        >
          {ingest.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Start ingestion
        </button>
      </form>
    </div>
  );
}

function ActiveCard({ doc }: { doc: DocumentSummary }) {
  const stageIndex = STAGES.indexOf(doc.status);
  const pct = stageIndex >= 0 ? ((stageIndex + 1) / STAGES.length) * 100 : 10;
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{doc.domain}</p>
          <p className="truncate text-xs text-slate-400">{doc.url}</p>
        </div>
        <StatusPill status={doc.status} />
      </div>
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-slate-900 transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-slate-400">
        <span className="capitalize">{doc.status}…</span>
        <span>
          {doc.pages_scraped} pages · {doc.chunk_count} chunks · {doc.entity_count} entities
        </span>
      </div>
    </Card>
  );
}
