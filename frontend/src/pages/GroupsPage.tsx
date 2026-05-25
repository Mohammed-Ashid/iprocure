import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  ChevronDown,
  Layers,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  addDocumentToGroup,
  createGroup,
  deleteGroup,
  getGroup,
  listDocuments,
  listGroups,
  removeDocumentFromGroup,
  renameGroup,
} from "../api/client";
import type { GroupSummary } from "../api/types";
import { Card, Spinner } from "../components/ui";

export default function GroupsPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");

  const { data: groups, isLoading } = useQuery({ queryKey: ["groups"], queryFn: listGroups });

  const create = useMutation({
    mutationFn: () => createGroup(name.trim()),
    onSuccess: () => {
      setName("");
      queryClient.invalidateQueries({ queryKey: ["groups"] });
    },
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Groups</h1>
        <p className="mt-1 text-sm text-slate-500">
          Bundle related websites into a collection and chat across all of them at once.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate();
        }}
        className="flex items-center gap-2"
      >
        <div className="flex flex-1 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 focus-within:ring-2 focus-within:ring-slate-400">
          <Layers className="h-4 w-4 text-slate-400" />
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New group name, e.g. 'Tools marketplace'"
            className="w-full py-2.5 outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={create.isPending || !name.trim()}
          className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-700 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> Create
        </button>
      </form>

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : !groups?.length ? (
        <Card className="p-10 text-center text-slate-500">
          No groups yet. Create one above, then add documents to it.
        </Card>
      ) : (
        <div className="space-y-3">
          {groups.map((g) => (
            <GroupCard key={g.id} group={g} />
          ))}
        </div>
      )}
    </div>
  );
}

function GroupCard({ group }: { group: GroupSummary }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(group.name);
  const [addId, setAddId] = useState<number | "">("");

  const { data: detail } = useQuery({
    queryKey: ["group", group.id],
    queryFn: () => getGroup(group.id),
    enabled: open,
  });
  const { data: docs } = useQuery({
    queryKey: ["documents"],
    queryFn: listDocuments,
    enabled: open,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["group", group.id] });
    queryClient.invalidateQueries({ queryKey: ["groups"] });
  };

  const rename = useMutation({
    mutationFn: () => renameGroup(group.id, draft.trim()),
    onSuccess: () => {
      setEditing(false);
      invalidate();
    },
  });
  const remove = useMutation({
    mutationFn: () => deleteGroup(group.id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["groups"] }),
  });
  const addDoc = useMutation({
    mutationFn: (docId: number) => addDocumentToGroup(group.id, docId),
    onSuccess: () => {
      setAddId("");
      invalidate();
    },
  });
  const removeDoc = useMutation({
    mutationFn: (docId: number) => removeDocumentFromGroup(group.id, docId),
    onSuccess: invalidate,
  });

  const inGroup = new Set(detail?.documents.map((d) => d.id) ?? []);
  const addable = (docs ?? []).filter((d) => d.status === "ready" && !inGroup.has(d.id));

  return (
    <Card className="p-4">
      <div className="flex items-center gap-2">
        <button onClick={() => setOpen((o) => !o)} className="text-slate-400 hover:text-slate-700">
          <ChevronDown className={`h-4 w-4 transition ${open ? "rotate-180" : ""}`} />
        </button>
        <Layers className="h-4 w-4 text-slate-500" />

        {editing ? (
          <input
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") rename.mutate();
              if (e.key === "Escape") setEditing(false);
            }}
            className="flex-1 rounded border border-slate-300 px-2 py-1 outline-none focus:ring-2 focus:ring-slate-400"
          />
        ) : (
          <button onClick={() => setOpen((o) => !o)} className="flex-1 text-left font-medium text-slate-900">
            {group.name}
          </button>
        )}

        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
          {group.document_count} sites
        </span>

        {editing ? (
          <>
            <button onClick={() => rename.mutate()} className="text-slate-400 hover:text-emerald-600">
              <Check className="h-4 w-4" />
            </button>
            <button onClick={() => setEditing(false)} className="text-slate-400 hover:text-slate-700">
              <X className="h-4 w-4" />
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => {
                setDraft(group.name);
                setEditing(true);
              }}
              className="text-slate-400 hover:text-slate-700"
              title="Rename"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => remove.mutate()}
              className="text-slate-400 hover:text-red-600"
              title="Delete group"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>

      {open && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          {detail?.documents.length ? (
            <div className="space-y-1.5">
              {detail.documents.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-sm"
                >
                  <span className="flex-1 truncate text-slate-700">{d.domain}</span>
                  <button
                    onClick={() => removeDoc.mutate(d.id)}
                    className="text-slate-400 hover:text-red-600"
                    title="Remove from group"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-400">No documents in this group yet.</p>
          )}

          <div className="mt-3 flex items-center gap-2">
            <select
              value={addId}
              onChange={(e) => setAddId(e.target.value === "" ? "" : Number(e.target.value))}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-slate-400"
            >
              <option value="">Add a document…</option>
              {addable.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.domain}
                </option>
              ))}
            </select>
            <button
              onClick={() => addId !== "" && addDoc.mutate(addId)}
              disabled={addId === "" || addDoc.isPending}
              className="flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-slate-700 disabled:opacity-40"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}
