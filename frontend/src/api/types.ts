export interface DocumentSummary {
  id: number;
  url: string;
  domain: string;
  status: "pending" | "scraping" | "embedding" | "extracting" | "ready" | "error";
  pages_scraped: number;
  chunk_count: number;
  entity_count: number;
  error?: string | null;
  created_at: string;
  updated_at: string;
}

export interface IngestResponse {
  document_id: number;
  status: string;
  message: string;
}

export interface Citation {
  source_url: string;
  chunk_text: string;
  score: number;
}

export interface ImageOut {
  image_url: string;
  alt: string;
  source_url: string;
}

export interface QueryResponse {
  query: string;
  answer: string;
  grounded: boolean;
  routing_decision: "internal_lookup" | "scrape_then_answer" | "refuse";
  citations: Citation[];
  sources?: string[];
  images: ImageOut[];
  conversation_id: number | null;
}

export interface GroupSummary {
  id: number;
  name: string;
  document_count: number;
  created_at: string;
}

export interface GroupDetail {
  id: number;
  name: string;
  created_at: string;
  documents: DocumentSummary[];
}

export interface PageInfo {
  url: string;
  chunks: number;
}

export interface DocumentDetail extends DocumentSummary {
  pages: PageInfo[];
  sample_chunks: string[];
  images: ImageOut[];
}

export interface User {
  id: number;
  email: string;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface ConversationSummary {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface MessageOut {
  id: number;
  role: "user" | "assistant";
  content: string;
  meta: {
    grounded?: boolean;
    routing_decision?: QueryResponse["routing_decision"];
    citations?: Citation[];
    images?: ImageOut[];
  } | null;
  created_at: string;
}

export interface ConversationDetail extends ConversationSummary {
  messages: MessageOut[];
}

export interface SearchResult {
  name: string;
  url: string;
  domain: string;
  description: string;
  already_ingested: boolean;
}

export interface GraphNode {
  id: string;
  label: string;
  type: string;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: string;
}

export interface GraphResponse {
  document_id: number | null;
  nodes: GraphNode[];
  edges: GraphEdge[];
}
