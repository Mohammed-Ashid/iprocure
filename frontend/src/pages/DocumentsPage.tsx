import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Boxes,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  Network,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { deleteDocument, getDocumentDetail, listDocuments } from "../api/client";
import type { DocumentSummary } from "../api/types";
import { Card, Spinner, StatusPill } from "../components/ui";

const ACTIVE = ["pending", "scraping", "embedding", "extracting"];

export default function DocumentsPage({ onGoToIngest }: { onGoToIngest: () => void }) {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const { data: docs, isLoading } = useQuery({
    queryKey: ["documents"],
    queryFn: listDocuments,
    refetchInterval: (q) => {
      const data = q.state.data as DocumentSummary[] | undefined;
      return data?.some((d) => ACTIVE.includes(d.status)) ? 2000 : 8000;
    },
  });

  const remove = useMutation({
    mutationFn: deleteDocument,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["documents"] }),
  });

  const all = docs ?? [];
  const filtered = all.filter(
    (d) =>
      d.domain.toLowerCase().includes(filter.toLowerCase()) ||
      d.url.toLowerCase().includes(filter.toLowerCase())
  );

  const totals = all.reduce(
    (acc, d) => ({
      chunks: acc.chunks + d.chunk_count,
      entities: acc.entities + d.entity_count,
      ready: acc.ready + (d.status === "ready" ? 1 : 0),
    }),
    { chunks: 0, entities: 0, ready: 0 }
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Documents</h1>
        <p className="mt-1 text-sm text-slate-500">
          Every website you've ingested and its knowledge footprint.
        </p>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard icon={FileText} label="Sites" value={all.length} />
        <StatCard icon={Layers} label="Ready" value={totals.ready} />
        <StatCard icon={Boxes} label="Chunks" value={totals.chunks} />
        <StatCard icon={Network} label="Entities" value={totals.entities} />
      </div>

      {/* Filter */}
      <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 focus-within:ring-2 focus-within:ring-slate-400">
        <Search className="h-4 w-4 text-slate-400" />
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter by domain or URL…"
          className="w-full py-2 outline-none"
        />
      </div>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : all.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 p-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
            <Globe className="h-6 w-6" />
          </div>
          <div>
            <p className="font-medium text-slate-900">No documents yet</p>
            <p className="mt-1 text-sm text-slate-500">
              Scrape a website to start asking grounded questions about it.
            </p>
          </div>
          <button
            onClick={onGoToIngest}
            className="mt-1 flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700"
          >
            <Plus className="h-4 w-4" /> Add a website
          </button>
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="p-10 text-center text-slate-500">
          No documents match your filter.
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {filtered.map((doc) => (
            <DocumentCard
              key={doc.id}
              doc={doc}
              onOpen={() => setSelectedId(doc.id)}
              onDelete={() => remove.mutate(doc.id)}
              deleting={remove.isPending && remove.variables === doc.id}
            />
          ))}
        </div>
      )}

      {selectedId != null && (
        <DocumentDetailModal id={selectedId} onClose={() => setSelectedId(null)} />
      )}
    </div>
  );
}

function DocumentDetailModal({ id, onClose }: { id: number; onClose: () => void }) {
  const { data, isLoading } = useQuery({
    queryKey: ["document-detail", id],
    queryFn: () => getDocumentDetail(id),
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 flex items-start justify-between gap-3 border-b border-slate-200 bg-white px-6 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-slate-900">
              {data?.domain ?? "Document"}
            </h2>
            {data && (
              <a
                href={data.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 truncate text-xs text-slate-400 hover:text-blue-600"
              >
                <ExternalLink className="h-3 w-3 shrink-0" />
                <span className="truncate">{data.url}</span>
              </a>
            )}
          </div>
          <div className="flex items-center gap-2">
            {data && <StatusPill status={data.status} />}
            <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {isLoading || !data ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : (
          <div className="space-y-5 px-6 py-5">
            <div className="flex flex-wrap gap-2">
              <Stat label="pages" value={data.pages_scraped} />
              <Stat label="chunks" value={data.chunk_count} />
              <Stat label="entities" value={data.entity_count} />
              <Stat label="images" value={data.images.length} />
            </div>

            {data.images.length > 0 && (
              <Section title="Images">
                <div className="flex flex-wrap gap-2">
                  {data.images.map((im, i) => (
                    <a
                      key={i}
                      href={im.source_url || im.image_url}
                      target="_blank"
                      rel="noreferrer"
                      className="h-20 w-20 overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                    >
                      <img
                        src={im.image_url}
                        alt={im.alt}
                        loading="lazy"
                        onError={(e) => {
                          const a = e.currentTarget.parentElement as HTMLElement | null;
                          if (a) a.style.display = "none";
                        }}
                        className="h-full w-full object-cover"
                      />
                    </a>
                  ))}
                </div>
              </Section>
            )}

            {data.pages.length > 0 && (
              <Section title={`Pages (${data.pages.length})`}>
                <div className="space-y-1">
                  {data.pages.map((p) => (
                    <div key={p.url} className="flex items-center gap-2 text-sm">
                      <a
                        href={p.url}
                        target="_blank"
                        rel="noreferrer"
                        className="min-w-0 flex-1 truncate text-slate-600 hover:text-blue-600"
                      >
                        {p.url}
                      </a>
                      <span className="shrink-0 text-xs text-slate-400">{p.chunks} chunks</span>
                    </div>
                  ))}
                </div>
              </Section>
            )}

            {data.sample_chunks.length > 0 && (
              <Section title="Content preview">
                <div className="space-y-2">
                  {data.sample_chunks.map((c, i) => (
                    <p
                      key={i}
                      className="rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-600"
                    >
                      {c}…
                    </p>
                  ))}
                </div>
              </Section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</p>
      {children}
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof FileText;
  label: string;
  value: number;
}) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
        <Icon className="h-4 w-4" />
      </div>
      <div>
        <p className="text-lg font-semibold leading-none text-slate-900">{value}</p>
        <p className="mt-1 text-xs text-slate-500">{label}</p>
      </div>
    </Card>
  );
}

function DocumentCard({
  doc,
  onOpen,
  onDelete,
  deleting,
}: {
  doc: DocumentSummary;
  onOpen: () => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const created = new Date(doc.created_at).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  return (
    <Card
      className="flex cursor-pointer flex-col p-4 transition hover:border-slate-300 hover:shadow-md"
      onClick={onOpen}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{doc.domain}</p>
          <a
            href={doc.url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="mt-0.5 flex items-center gap-1 truncate text-xs text-slate-400 hover:text-blue-600"
          >
            <ExternalLink className="h-3 w-3 shrink-0" />
            <span className="truncate">{doc.url}</span>
          </a>
        </div>
        <StatusPill status={doc.status} />
      </div>

      {doc.status === "error" && doc.error && (
        <p className="mt-2 line-clamp-2 rounded-md bg-red-50 px-2 py-1 text-xs text-red-600">
          {doc.error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-1.5">
        <Stat label="pages" value={doc.pages_scraped} />
        <Stat label="chunks" value={doc.chunk_count} />
        <Stat label="entities" value={doc.entity_count} />
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
        <span className="text-xs text-slate-400">{created}</span>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          disabled={deleting}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-400 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" /> Delete
        </button>
      </div>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
      <span className="font-semibold text-slate-900">{value}</span> {label}
    </span>
  );
}
