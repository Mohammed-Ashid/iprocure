import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import Sidebar, { type View } from "./components/Sidebar";
import AuthModal from "./components/AuthModal";
import { useAuth } from "./auth/AuthContext";
import { createConversation } from "./api/client";
import { runTour, TOUR_KEY } from "./tour";
import IngestPage from "./pages/IngestPage";
import DocumentsPage from "./pages/DocumentsPage";
import ChatPage from "./pages/ChatPage";
import GroupsPage from "./pages/GroupsPage";
import ApiDocsPage from "./pages/ApiDocsPage";
import GraphPage from "./pages/GraphPage";

const ACTIVE_CONVO_KEY = "iprocure_active_convo";
const VIEW_KEY = "iprocure_view";
const VIEWS: View[] = ["chat", "ingest", "documents", "groups", "graph", "api"];
// Views that require an account; anonymous users are bounced to chat.
const GATED_VIEWS: View[] = ["ingest", "documents", "groups", "graph"];

export default function App() {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();

  // Restore the last screen so a refresh stays put (defaults to chat).
  const [view, setView] = useState<View>(() => {
    const v = localStorage.getItem(VIEW_KEY) as View | null;
    return v && VIEWS.includes(v) ? v : "chat";
  });
  // Restore the last open conversation so a refresh doesn't lose the chat.
  const [activeConversationId, setActiveConversationId] = useState<number | null>(() => {
    const raw = localStorage.getItem(ACTIVE_CONVO_KEY);
    return raw ? Number(raw) : null;
  });
  const [authModal, setAuthModal] = useState<"login" | "signup" | null>(null);

  // Persist the active conversation across reloads.
  useEffect(() => {
    if (activeConversationId != null) {
      localStorage.setItem(ACTIVE_CONVO_KEY, String(activeConversationId));
    } else {
      localStorage.removeItem(ACTIVE_CONVO_KEY);
    }
  }, [activeConversationId]);

  // Persist the active screen across reloads.
  useEffect(() => {
    localStorage.setItem(VIEW_KEY, view);
  }, [view]);

  // On logout, drop the saved conversation and leave any gated screen.
  useEffect(() => {
    if (!isAuthenticated) {
      setActiveConversationId(null);
      setView((v) => (GATED_VIEWS.includes(v) ? "chat" : v));
    }
  }, [isAuthenticated]);

  async function newChat() {
    setView("chat");
    if (!isAuthenticated) {
      setActiveConversationId(null);
      return;
    }
    try {
      const convo = await createConversation();
      await queryClient.invalidateQueries({ queryKey: ["conversations"] });
      setActiveConversationId(convo.id);
    } catch {
      setActiveConversationId(null);
    }
  }

  function selectConversation(id: number) {
    setView("chat");
    setActiveConversationId(id);
  }

  // Reset to a blank chat without creating a server conversation.
  function clearChat() {
    setView("chat");
    setActiveConversationId(null);
  }

  function startTour() {
    setView("chat"); // tour anchors live on the chat screen
    setTimeout(() => runTour(() => localStorage.setItem(TOUR_KEY, "1")), 250);
  }

  // Auto-run the tour once for first-time visitors.
  useEffect(() => {
    if (localStorage.getItem(TOUR_KEY)) return;
    const t = setTimeout(startTour, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onConversationCreated(id: number) {
    setActiveConversationId(id);
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
  }

  // The stored conversation was deleted or belongs to another account.
  function onConversationMissing() {
    setActiveConversationId(null);
  }

  return (
    <div className="flex h-screen bg-slate-50 text-slate-900">
      <Sidebar
        view={view}
        activeConversationId={activeConversationId}
        onSelectView={setView}
        onNewChat={newChat}
        onActiveDeleted={clearChat}
        onSelectConversation={selectConversation}
        onRequireAuth={(mode) => setAuthModal(mode)}
        onStartTour={startTour}
      />

      <main className="min-h-0 min-w-0 flex-1">
        {view === "chat" ? (
          <ChatPage
            key={activeConversationId ?? "new"}
            conversationId={activeConversationId}
            onConversationCreated={onConversationCreated}
            onConversationMissing={onConversationMissing}
            onRequireAuth={() => setAuthModal("signup")}
            onGoToIngest={() => setView("ingest")}
          />
        ) : (
          <div className="h-full overflow-y-auto px-6 py-10">
            {view === "ingest" && <IngestPage />}
            {view === "documents" && <DocumentsPage onGoToIngest={() => setView("ingest")} />}
            {view === "groups" && <GroupsPage />}
            {view === "api" && <ApiDocsPage />}
            {view === "graph" && <GraphPage />}
          </div>
        )}
      </main>

      {authModal && (
        <AuthModal initialMode={authModal} onClose={() => setAuthModal(null)} />
      )}
    </div>
  );
}
