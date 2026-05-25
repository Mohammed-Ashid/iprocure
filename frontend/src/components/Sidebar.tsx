import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  Code2,
  FileText,
  HelpCircle,
  Layers,
  LogOut,
  MessageSquare,
  Network,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  deleteConversation,
  listConversations,
  renameConversation,
} from "../api/client";
import { useAuth } from "../auth/AuthContext";

export type View = "chat" | "ingest" | "documents" | "groups" | "graph" | "api";

const WORKSPACE: { id: View; label: string; icon: typeof Upload }[] = [
  { id: "ingest", label: "Ingest", icon: Upload },
  { id: "documents", label: "Documents", icon: FileText },
  { id: "groups", label: "Groups", icon: Layers },
  { id: "graph", label: "Knowledge graph", icon: Network },
];

interface Props {
  view: View;
  activeConversationId: number | null;
  onSelectView: (view: View) => void;
  onNewChat: () => void;
  onActiveDeleted: () => void;
  onSelectConversation: (id: number) => void;
  onRequireAuth: (mode: "login" | "signup") => void;
  onStartTour: () => void;
}

export default function Sidebar({
  view,
  activeConversationId,
  onSelectView,
  onNewChat,
  onActiveDeleted,
  onSelectConversation,
  onRequireAuth,
  onStartTour,
}: Props) {
  const { user, isAuthenticated, logout } = useAuth();
  const queryClient = useQueryClient();

  const [editingId, setEditingId] = useState<number | null>(null);
  const [draft, setDraft] = useState("");

  const { data: conversations } = useQuery({
    queryKey: ["conversations"],
    queryFn: listConversations,
    enabled: isAuthenticated,
  });

  const remove = useMutation({
    mutationFn: deleteConversation,
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      // Don't recreate a conversation here — just clear to a blank chat.
      if (id === activeConversationId) onActiveDeleted();
    },
  });

  const rename = useMutation({
    mutationFn: ({ id, title }: { id: number; title: string }) =>
      renameConversation(id, title),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["conversations"] }),
  });

  function startEdit(id: number, title: string) {
    setEditingId(id);
    setDraft(title);
  }

  function commitEdit() {
    if (editingId != null && draft.trim()) {
      rename.mutate({ id: editingId, title: draft.trim() });
    }
    setEditingId(null);
  }

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col bg-slate-900 text-slate-200">
      {/* Brand */}
      <div className="flex items-center gap-2 px-4 py-4">
        <Network className="h-5 w-5" />
        <span className="font-semibold text-white">iProcure</span>
        <button
          onClick={onStartTour}
          title="Take a tour"
          className="ml-auto text-slate-400 transition hover:text-white"
        >
          <HelpCircle className="h-4 w-4" />
        </button>
      </div>

      {/* New chat */}
      <div className="px-3" data-tour="new-chat">
        <button
          onClick={onNewChat}
          className="flex w-full items-center gap-2 rounded-lg border border-slate-700 px-3 py-2.5 text-sm font-medium transition hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" /> New chat
        </button>
      </div>

      {/* History */}
      <div className="mt-4 min-h-0 flex-1 overflow-y-auto px-3" data-tour="history">
        <p className="px-1 pb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
          History
        </p>
        {!isAuthenticated ? (
          <div className="rounded-lg bg-slate-800/60 p-3 text-xs text-slate-400">
            Log in to save and revisit your chats.
          </div>
        ) : !conversations?.length ? (
          <p className="px-1 text-xs text-slate-500">No conversations yet.</p>
        ) : (
          <ul className="space-y-0.5">
            {conversations.map((c) => {
              const active = view === "chat" && c.id === activeConversationId;
              const editing = editingId === c.id;
              return (
                <li key={c.id}>
                  <div
                    className={`group flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition ${
                      active ? "bg-slate-800" : "hover:bg-slate-800/60"
                    }`}
                  >
                    <MessageSquare className="h-4 w-4 shrink-0 text-slate-400" />
                    {editing ? (
                      <>
                        <input
                          autoFocus
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitEdit();
                            if (e.key === "Escape") setEditingId(null);
                          }}
                          onBlur={commitEdit}
                          className="min-w-0 flex-1 rounded bg-slate-700 px-1.5 py-0.5 text-white outline-none"
                        />
                        <button
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={commitEdit}
                          className="shrink-0 text-slate-300 hover:text-emerald-400"
                          title="Save"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => setEditingId(null)}
                          className="shrink-0 text-slate-300 hover:text-white"
                          title="Cancel"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => onSelectConversation(c.id)}
                          className="min-w-0 flex-1 truncate text-left"
                          title={c.title}
                        >
                          {c.title}
                        </button>
                        <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100">
                          <button
                            onClick={() => startEdit(c.id, c.title)}
                            className="text-slate-500 hover:text-white"
                            title="Rename"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => remove.mutate(c.id)}
                            className="text-slate-500 hover:text-red-400"
                            title="Delete conversation"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Workspace (auth-gated) */}
      <div className="border-t border-slate-800 px-3 py-3" data-tour="workspace">
        <p className="px-1 pb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
          Workspace
        </p>
        <div className="space-y-0.5">
          <button
            onClick={() => onSelectView("chat")}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition ${
              view === "chat" ? "bg-slate-800 text-white" : "hover:bg-slate-800/60"
            }`}
          >
            <MessageSquare className="h-4 w-4" /> Chat
          </button>
          {WORKSPACE.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => (isAuthenticated ? onSelectView(id) : onRequireAuth("login"))}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition ${
                view === id ? "bg-slate-800 text-white" : "hover:bg-slate-800/60"
              }`}
            >
              <Icon className="h-4 w-4" /> {label}
              {!isAuthenticated && (
                <span className="ml-auto text-[10px] text-slate-500">sign in</span>
              )}
            </button>
          ))}
          {/* API docs — open to everyone */}
          <button
            onClick={() => onSelectView("api")}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition ${
              view === "api" ? "bg-slate-800 text-white" : "hover:bg-slate-800/60"
            }`}
          >
            <Code2 className="h-4 w-4" /> API docs
          </button>
        </div>
      </div>

      {/* Account */}
      <div className="border-t border-slate-800 p-3" data-tour="account">
        {isAuthenticated ? (
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-700 text-xs font-semibold uppercase">
              {user?.email.charAt(0)}
            </div>
            <span className="min-w-0 flex-1 truncate text-sm" title={user?.email}>
              {user?.email}
            </span>
            <button
              onClick={logout}
              className="shrink-0 text-slate-400 transition hover:text-white"
              title="Log out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => onRequireAuth("login")}
              className="rounded-lg border border-slate-700 px-3 py-2 text-sm font-medium transition hover:bg-slate-800"
            >
              Log in
            </button>
            <button
              onClick={() => onRequireAuth("signup")}
              className="rounded-lg bg-white px-3 py-2 text-sm font-medium text-slate-900 transition hover:bg-slate-200"
            >
              Sign up
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
