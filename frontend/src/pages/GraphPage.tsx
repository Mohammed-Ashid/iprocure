import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore - the library ships partial types
import ForceGraph2D from "react-force-graph-2d";
import { getGraph, listDocuments } from "../api/client";
import { Spinner } from "../components/ui";

const TYPE_COLORS: Record<string, string> = {
  Company: "#2563eb",
  Product: "#16a34a",
  Service: "#0891b2",
  Person: "#db2777",
  Technology: "#9333ea",
  Location: "#ea580c",
  Other: "#64748b",
};

export default function GraphPage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [docId, setDocId] = useState<number | "">("");

  useEffect(() => {
    const update = () => setWidth(containerRef.current?.clientWidth ?? 800);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  const { data: docs } = useQuery({ queryKey: ["documents"], queryFn: listDocuments });
  const { data, isLoading, isError } = useQuery({
    queryKey: ["graph", docId],
    queryFn: () => getGraph(docId === "" ? undefined : docId),
  });

  const graphData = useMemo(
    () => ({
      nodes: (data?.nodes ?? []).map((n) => ({ ...n })),
      links: (data?.edges ?? []).map((e) => ({ ...e })),
    }),
    [data]
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-slate-900">Knowledge graph</h1>
        <select
          value={docId}
          onChange={(e) => setDocId(e.target.value === "" ? "" : Number(e.target.value))}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-slate-400"
        >
          <option value="">All documents</option>
          {docs?.map((d) => (
            <option key={d.id} value={d.id}>
              {d.domain}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap gap-3 text-xs text-slate-600">
        {Object.entries(TYPE_COLORS).map(([type, color]) => (
          <span key={type} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
            {type}
          </span>
        ))}
      </div>

      <div
        ref={containerRef}
        className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
      >
        {isLoading ? (
          <div className="flex justify-center py-24">
            <Spinner />
          </div>
        ) : isError ? (
          <p className="py-24 text-center text-slate-500">
            Knowledge graph unavailable (is Neo4j running?).
          </p>
        ) : graphData.nodes.length === 0 ? (
          <p className="py-24 text-center text-slate-500">
            No entities extracted yet. Ingest a content-rich site.
          </p>
        ) : (
          <ForceGraph2D
            graphData={graphData}
            width={width}
            height={560}
            nodeLabel={(n: any) => `${n.label} (${n.type})`}
            nodeColor={(n: any) => TYPE_COLORS[n.type] ?? TYPE_COLORS.Other}
            linkLabel={(l: any) => l.type}
            linkDirectionalArrowLength={4}
            linkColor={() => "#cbd5e1"}
            nodeCanvasObjectMode={() => "after"}
            nodeCanvasObject={(node: any, ctx: any, scale: number) => {
              const label = node.label as string;
              ctx.font = `${12 / scale}px sans-serif`;
              ctx.fillStyle = "#334155";
              ctx.fillText(label, node.x + 6 / scale, node.y + 3 / scale);
            }}
          />
        )}
      </div>
    </div>
  );
}
