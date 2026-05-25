import axios from "axios";
import type {
  AuthResponse,
  Citation,
  ConversationDetail,
  ConversationSummary,
  DocumentDetail,
  DocumentSummary,
  GraphResponse,
  GroupDetail,
  GroupSummary,
  ImageOut,
  IngestResponse,
  QueryResponse,
  SearchResult,
} from "./types";

const baseURL = import.meta.env.VITE_API_BASE ?? "/api";
export const TOKEN_KEY = "iprocure_token";

const api = axios.create({ baseURL });

// Attach the bearer token (if any) to every request.
api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// ── Auth ──
export async function signup(email: string, password: string): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>("/auth/signup", { email, password });
  return data;
}

export async function login(email: string, password: string): Promise<AuthResponse> {
  const { data } = await api.post<AuthResponse>("/auth/login", { email, password });
  return data;
}

// ── Website discovery ──
export async function searchWebsites(q: string): Promise<SearchResult[]> {
  const { data } = await api.get<{ query: string; results: SearchResult[] }>("/search", {
    params: { q },
  });
  return data.results;
}

// ── Documents ──
export async function ingestUrl(
  url: string,
  maxPages?: number,
  maxDepth?: number
): Promise<IngestResponse> {
  const { data } = await api.post<IngestResponse>("/ingest", {
    url,
    max_pages: maxPages,
    max_depth: maxDepth,
  });
  return data;
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  const { data } = await api.get<DocumentSummary[]>("/documents");
  return data;
}

export async function getDocument(id: number): Promise<DocumentSummary> {
  const { data } = await api.get<DocumentSummary>(`/documents/${id}`);
  return data;
}

export async function getDocumentDetail(id: number): Promise<DocumentDetail> {
  const { data } = await api.get<DocumentDetail>(`/documents/${id}/detail`);
  return data;
}

export async function deleteDocument(id: number): Promise<void> {
  await api.delete(`/documents/${id}`);
}

// ── Query ──
export async function askQuery(
  query: string,
  documentId?: number,
  conversationId?: number,
  topK?: number
): Promise<QueryResponse> {
  const { data } = await api.post<QueryResponse>("/query", {
    query,
    document_id: documentId,
    conversation_id: conversationId,
    top_k: topK,
  });
  return data;
}

// ── Streaming query over WebSocket ──
export interface StreamDoneMeta {
  grounded: boolean;
  routing_decision: QueryResponse["routing_decision"];
  citations: Citation[];
  images: ImageOut[];
  conversation_id: number | null;
}

export interface StreamHandlers {
  onRoute?: (decision: string) => void;
  onStatus?: (message: string) => void;
  onToken: (delta: string) => void;
  onDone: (meta: StreamDoneMeta) => void;
  onError?: (message: string) => void;
}

/** Opens a streaming query WebSocket. Returns a closer to cancel it. */
export function streamQuery(
  payload: {
    query: string;
    document_id?: number;
    group_id?: number;
    conversation_id?: number;
    top_k?: number;
  },
  handlers: StreamHandlers
): () => void {
  const token = localStorage.getItem(TOKEN_KEY);
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  const wsUrl = `${proto}://${window.location.host}${baseURL}/ws/query`;
  const ws = new WebSocket(wsUrl);

  ws.onopen = () => ws.send(JSON.stringify({ ...payload, token }));
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    switch (msg.type) {
      case "route":
        handlers.onRoute?.(msg.routing_decision);
        break;
      case "status":
        handlers.onStatus?.(msg.message);
        break;
      case "token":
        handlers.onToken(msg.content);
        break;
      case "done":
        handlers.onDone({
          grounded: msg.grounded,
          routing_decision: msg.routing_decision,
          citations: msg.citations,
          images: msg.images ?? [],
          conversation_id: msg.conversation_id,
        });
        break;
      case "error":
        handlers.onError?.(msg.message);
        break;
    }
  };
  ws.onerror = () => handlers.onError?.("Connection error");

  return () => ws.close();
}

// ── Conversations ──
export async function createConversation(): Promise<ConversationSummary> {
  const { data } = await api.post<ConversationSummary>("/conversations", {});
  return data;
}

export async function renameConversation(
  id: number,
  title: string
): Promise<ConversationSummary> {
  const { data } = await api.patch<ConversationSummary>(`/conversations/${id}`, { title });
  return data;
}

export async function listConversations(): Promise<ConversationSummary[]> {
  const { data } = await api.get<ConversationSummary[]>("/conversations");
  return data;
}

export async function getConversation(id: number): Promise<ConversationDetail> {
  const { data } = await api.get<ConversationDetail>(`/conversations/${id}`);
  return data;
}

export async function deleteConversation(id: number): Promise<void> {
  await api.delete(`/conversations/${id}`);
}

// ── Groups ──
export async function listGroups(): Promise<GroupSummary[]> {
  const { data } = await api.get<GroupSummary[]>("/groups");
  return data;
}

export async function createGroup(name: string): Promise<GroupSummary> {
  const { data } = await api.post<GroupSummary>("/groups", { name });
  return data;
}

export async function getGroup(id: number): Promise<GroupDetail> {
  const { data } = await api.get<GroupDetail>(`/groups/${id}`);
  return data;
}

export async function renameGroup(id: number, title: string): Promise<GroupSummary> {
  const { data } = await api.patch<GroupSummary>(`/groups/${id}`, { title });
  return data;
}

export async function deleteGroup(id: number): Promise<void> {
  await api.delete(`/groups/${id}`);
}

export async function addDocumentToGroup(
  groupId: number,
  documentId: number
): Promise<GroupDetail> {
  const { data } = await api.post<GroupDetail>(`/groups/${groupId}/documents`, {
    document_id: documentId,
  });
  return data;
}

export async function removeDocumentFromGroup(
  groupId: number,
  documentId: number
): Promise<GroupDetail> {
  const { data } = await api.delete<GroupDetail>(
    `/groups/${groupId}/documents/${documentId}`
  );
  return data;
}

// ── Graph ──
export async function getGraph(documentId?: number): Promise<GraphResponse> {
  const { data } = await api.get<GraphResponse>("/graph", {
    params: documentId ? { document_id: documentId } : {},
  });
  return data;
}
