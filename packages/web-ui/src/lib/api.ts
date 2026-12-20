import { clearApiToken, getApiToken } from './auth';

export type ContentType = 'text/markdown' | 'text/html';

export interface FolderTreeNode {
  id: string;
  name: string;
  path: string;
  children: FolderTreeNode[];
  document_count: number;
}

export interface DocumentSummary {
  id: string;
  title: string;
  folder_id: string;
  path: string;
  content_type: ContentType;
  tags: string[];
  created_by: string;
  created_at: string;
  updated_at: string;
  access_count?: number;
  last_accessed_at?: string | null;
  starred?: boolean;
  starred_at?: string | null;
}

export interface DocumentSiteInfo {
  entry_file: string;
  file_count: number;
  total_bytes: number;
  version: string;
  updated_at: string;
  launch_url: string;
}

export interface DocumentFull extends DocumentSummary {
  content: string;
  collaborators: string[];
  site?: DocumentSiteInfo;
}

export interface SearchResult {
  id: string;
  title: string;
  path: string;
  content_type: ContentType;
  snippet: string;
  tags: string[];
  created_by: string;
  updated_at: string;
  access_count?: number;
  last_accessed_at?: string | null;
  starred?: boolean;
  starred_at?: string | null;
}

export interface SkillSummary {
  id: string;
  name: string;
  description: string;
  version: number;
  author: string;
  ownerBotName?: string;
  visibility: 'private' | 'published' | 'shared';
  contentHash: string;
  tags: string[];
  publishedAt: string;
  updatedAt: string;
  usageCount?: number;
  lastUsedAt?: string | null;
}

export interface SkillRecord extends SkillSummary {
  ownerCredentialId?: string;
  userInvocable: boolean;
  context?: string;
  allowedTools?: string;
  skillMd: string;
  hasReferences: boolean;
}

export interface SkillSearchResult extends SkillSummary {
  snippet: string;
}

export interface Manifest {
  schemaVersion: number;
  instance: { name: string };
  capabilities: {
    memory: boolean;
    skills: boolean;
    content_types: ContentType[];
  };
}

// ---- t5t (mirror of packages/server/src/t5t/types.ts — camelCase only) ----

export type ProjectStatus = 'green' | 'yellow' | 'red' | 'killed' | 'archived' | 'unknown';
export type WipStatus = 'queued' | 'doing' | 'done';
export type AnomalyReason = 'no_owner' | 'stale' | 'kill_red' | 'no_goal' | 'no_evaluator' | 'stale_bottleneck';

export interface Evaluator {
  project: string;
  evaluatorId: string;
  description: string;
  met: boolean;
  seq: number;
  author: string;
  authorCanonical: string;
  createdAt: string;
  docId: string;
}

export interface Bottleneck {
  project: string;
  bottleneckId: string;
  text: string;
  cleared: boolean;
  author: string;
  authorCanonical: string;
  replaces: string | null;
  createdAt: string;
  docId: string;
}

export interface WIPItem {
  project: string;
  evaluatorId: string;
  wipId: string;
  description: string;
  status: WipStatus;
  author: string;
  authorCanonical: string;
  replaces: string | null;
  createdAt: string;
  docId: string;
}

export type TopFiveStatus = 'open' | 'done' | 'removed';

export interface TopFiveItem {
  project: string;
  itemId: string;
  text: string;
  status: TopFiveStatus;
  author: string;
  authorCanonical: string;
  replaces: string | null;
  createdAt: string;
  docId: string;
}

export interface ProjectSummary {
  slug: string;
  name: string;
  leaderEmail: string | null;
  allowedUsers: string[];
  collaborators: string[];
  status: ProjectStatus;
  killCriteria: string | null;
  archiveReason?: string | null;
  parentSlug: string | null;
  order: number;
  goal: string | null;
  bottleneck: Bottleneck | null;
  evaluators: Evaluator[];
  lastPush: string | null;
  lastAuthor: string | null;
  clickCount?: number;
  lastClickedAt?: string | null;
}

export interface ProjectTreeRollup {
  projectCount: number;
  childCount: number;
  statusCounts: Record<ProjectStatus, number>;
  staleCount: number;
  openBottleneckCount: number;
  latestPush: string | null;
}

export interface ProjectTreeNode {
  project: ProjectSummary;
  slug: string;
  name: string;
  parentSlug: string | null;
  path: string[];
  depth: number;
  children: ProjectTreeNode[];
  rollup: ProjectTreeRollup;
}

export interface T5TEntry {
  entryId: string;
  docId: string;
  author: string;
  authorCanonical: string;
  project: string;
  date: string;
  items: string[];
  retracts: string | null;
  createdAt: string;
}

export interface FeedbackEntry {
  feedbackId: string;
  docId: string;
  onEntry: string;
  from: string;
  fromCanonical: string;
  mentions: string[];
  comment: string;
  createdAt: string;
}

export interface AnomalyItem {
  project: string;
  reason: AnomalyReason;
  detail: string;
  lastPush: string | null;
}

export interface BoardResponse {
  generatedAt: string;
  projects: ProjectSummary[];
  recentEntries: T5TEntry[];
  anomalies: AnomalyItem[];
}

export interface ProjectTreeResponse {
  generatedAt: string;
  roots: ProjectTreeNode[];
  projects: ProjectSummary[];
}

export interface WIPBoardColumn {
  evaluator: Evaluator;
  items: WIPItem[];
}

export interface ProjectDetailResponse {
  project: ProjectSummary;
  entries: T5TEntry[];
  feedback: FeedbackEntry[];
  wipBoard: WIPBoardColumn[];
  topFive: TopFiveItem[];
  /** Present when the read was paginated: total entries + next-page cursor. */
  entriesTotal?: number;
  nextEntriesCursor?: string | null;
}

/** One timeline page from GET /api/t5t/projects/:slug/entries. */
export interface ProjectEntriesPage {
  entries: T5TEntry[];
  feedback: FeedbackEntry[];
  total: number;
  nextCursor: string | null;
}

/** Default timeline page size — the detail view lazy-loads older entries. */
export const T5T_ENTRIES_PAGE_SIZE = 10;

export interface TopFiveRequest {
  project: string;
  text?: string;
  itemId?: string;
  status?: TopFiveStatus;
}

export interface FeedbackRequest {
  onEntry: string;
  comment: string;
  mentions: string[];
}

// ---- agents (mirror of packages/server/src/agents/agent-routes.ts public shape) ----

export interface AgentSummary {
  botName: string;
  url: string;
  description?: string;
  host: string;
  visible: boolean;
  ownerName?: string;
  lastSeenAt: string;
}

export interface WhoamiResponse {
  botName: string;
  ownerName: string;
  role: string;
  authSource: string;
  credentialId: string;
  memoryPublic: boolean;
}

// ---- chat ----

export type ChatConversationKind = 'dm' | 'group';
export type ChatParticipantKind = 'user' | 'agent';
export type ChatMessageKind = 'user' | 'assistant' | 'system';
export type ChatRunStatus = 'queued' | 'running' | 'waiting_user' | 'completed' | 'failed' | 'canceled';

export interface ChatParticipant {
  conversationId: string;
  kind: ChatParticipantKind;
  ref: string;
  displayName: string;
  addedBy: string;
  addedAt: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  kind: ChatMessageKind;
  senderKind: ChatParticipantKind;
  senderRef: string;
  senderDisplayName: string;
  content: string;
  mentionedAgentRefs: string[];
  runId: string | null;
  toolSummary?: ChatToolSummary;
  createdAt: string;
}

export interface ChatToolSummary {
  total: number;
  items: Array<{
    name: string;
    count: number;
  }>;
}

export interface ChatRunEvent {
  id?: string;
  runId: string;
  seq: number;
  kind?: 'state' | 'question' | 'file' | 'complete' | 'error' | 'log' | 'canceled' | string;
  type?: 'state' | 'question' | 'file' | 'complete' | 'error' | 'log' | 'canceled' | string;
  payload?: unknown;
  payloadJson?: unknown;
  createdAt: string;
}

export interface ChatFile {
  id: string;
  conversationId: string;
  messageId: string | null;
  runId: string | null;
  name: string;
  mimeType: string;
  sizeBytes: number | null;
  storageKey: string;
  createdBy: string;
  createdAt: string;
}

export interface ChatRun {
  id: string;
  conversationId: string;
  triggerMessageId: string | null;
  targetAgentRef: string;
  engine?: string | null;
  model?: string | null;
  status: ChatRunStatus;
  updatedAt: string;
  createdAt?: string;
  completedAt?: string | null;
  error?: string | null;
  events?: ChatRunEvent[];
}

export interface ChatConversation {
  id: string;
  kind: ChatConversationKind;
  title: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string | null;
  participants: ChatParticipant[];
  lastMessage: ChatMessage | null;
  unreadCount: number;
}

export interface PostChatMessageResponse {
  message: ChatMessage;
  agentTriggers: string[];
  runsCreated: number;
  runs?: ChatRun[];
  runEvents?: ChatRunEvent[];
}

export interface ChatParticipantInput {
  kind: ChatParticipantKind;
  ref: string;
  displayName?: string;
}

export interface ChatParticipantSearchResult {
  kind: ChatParticipantKind;
  ref: string;
  displayName: string;
  source: 'exact' | 'known' | 'agent' | string;
}

export interface VoiceTranscribeResponse {
  success: boolean;
  transcript: string;
  error?: string;
}

// ---- self-service web token (mirror of packages/server/src/web/web-routes.ts) ----

export interface IssueTokenResponse {
  token: string;
  botName: string;
  credentialId: string;
  rotatedFrom: number;
}

export interface WebTokenSummary {
  credentialId: string;
  maskedToken: string;
  note: string;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
  revealable: boolean;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    public detail?: string,
  ) {
    super(`${status} ${code}${detail ? ` — ${detail}` : ''}`);
  }
}

function redirectToSignIn(): never {
  clearApiToken(true);
  throw new ApiError(401, 'unauthenticated');
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  const token = getApiToken();
  if (token && !headers.Authorization) headers.Authorization = `Bearer ${token}`;
  if (init?.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';

  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const text = await res.text();
  let body: unknown = undefined;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  if (!res.ok) {
    if (res.status === 401) redirectToSignIn();
    const code =
      body && typeof body === 'object' && 'error' in body
        ? String((body as { error: unknown }).error)
        : res.statusText || 'request_failed';
    throw new ApiError(res.status, code);
  }
  return body as T;
}

// Memory routes accept either a UUID id or a slash-prefixed path. UUIDs never
// contain `/`, so we can branch on that. Paths are encoded per-segment so the
// `/` separators remain literal — single-segment encodeURIComponent would
// emit `%2F`, which oauth2-proxy v7 silently decodes back to `/` upstream,
// stripping the leading `/` and turning the lookup into an id-miss.
//
// `encodePathSegment` then un-encodes characters that are RFC-3986-safe in
// path segments (pchar sub-delims + `@` + `:`). The cookie-auth chain
// (Caddy → oauth2-proxy v7 → backend) re-encodes every `%XX` it sees to
// `%25XX` (Caddy sends pre-escaped Path without RawPath; downstream
// re-escapes the literal `%`). Audit-log evidence: only `%25` ever reaches
// the backend over cookie auth, no other `%XX`. Sending literal `@` for
// emails dodges the mangle entirely; Bearer-bypass path is unaffected.
function encodePathSegment(seg: string): string {
  return encodeURIComponent(seg)
    .replace(/%40/g, '@')
    .replace(/%3A/g, ':')
    .replace(/%24/g, '$')
    .replace(/%26/g, '&')
    .replace(/%2B/g, '+')
    .replace(/%2C/g, ',')
    .replace(/%3B/g, ';')
    .replace(/%3D/g, '=')
    .replace(/%21/g, '!')
    .replace(/%27/g, "'")
    .replace(/%28/g, '(')
    .replace(/%29/g, ')')
    .replace(/%2A/g, '*');
}

function encodeIdOrPath(idOrPath: string): string {
  if (idOrPath.includes('/')) {
    return idOrPath.split('/').map(encodePathSegment).join('/');
  }
  return encodePathSegment(idOrPath);
}

/**
 * Raw (CSP-sandboxed) HTML content URL for a memory document. The reader
 * loads it with iframe.src — streaming parse + HTTP cache — instead of
 * fetching the whole document JSON and re-parsing it via srcDoc.
 */
export function documentContentHtmlUrl(idOrPath: string): string {
  return `/api/memory/documents/${encodeIdOrPath(idOrPath)}/content.html`;
}

/**
 * Memoize a GET with a TTL + in-flight dedup. Failures are not cached.
 */
interface MemoizedGet<T> {
  (): Promise<T>;
  invalidate(): void;
}

function memoGet<T>(path: string, ttlMs: number): MemoizedGet<T> {
  let inflight: Promise<T> | null = null;
  let expiresAt = 0;
  let cached: T | null = null;
  let generation = 0;
  const get = (() => {
    const now = Date.now();
    if (cached !== null && now < expiresAt) return Promise.resolve(cached);
    if (inflight) return inflight;
    const requestGeneration = generation;
    const pending = request<T>(path)
      .then((v) => {
        if (generation === requestGeneration) {
          cached = v;
          expiresAt = Date.now() + ttlMs;
        }
        return v;
      })
      .finally(() => {
        if (inflight === pending) inflight = null;
      });
    inflight = pending;
    return inflight;
  }) as MemoizedGet<T>;
  get.invalidate = () => {
    generation += 1;
    cached = null;
    expiresAt = 0;
    inflight = null;
  };
  return get;
}

const getT5tBoard = memoGet<BoardResponse>('/api/t5t/board', 15 * 1000);
const getT5tTree = memoGet<ProjectTreeResponse>('/api/t5t/tree', 15 * 1000);
const invalidateT5tSummaries = () => {
  getT5tBoard.invalidate();
  getT5tTree.invalidate();
};

const MEMORY_PAGE_SIZE = 500;

async function listAllDocumentPages(
  folderId?: string,
  onFirstPage?: (page: { documents: DocumentSummary[] }) => void,
  prefix?: string,
): Promise<{ documents: DocumentSummary[] }> {
  const documents: DocumentSummary[] = [];
  const seen = new Set<string>();
  let beforeUpdatedAt: string | undefined;
  let beforeId: string | undefined;

  while (true) {
    const params = new URLSearchParams({
      limit: String(MEMORY_PAGE_SIZE),
      offset: '0',
    });
    if (beforeUpdatedAt && beforeId) {
      params.set('before_updated_at', beforeUpdatedAt);
      params.set('before_id', beforeId);
    }
    if (folderId) params.set('folder_id', folderId);
    if (prefix) params.set('prefix', prefix);
    const page = await request<{ documents: DocumentSummary[] }>(`/api/memory/documents?${params.toString()}`);
    for (const doc of page.documents) {
      if (seen.has(doc.id)) continue;
      seen.add(doc.id);
      documents.push(doc);
    }
    if (!beforeUpdatedAt && !beforeId) onFirstPage?.({ documents: [...documents] });
    if (page.documents.length < MEMORY_PAGE_SIZE) break;
    const last = page.documents[page.documents.length - 1];
    beforeUpdatedAt = last.updated_at;
    beforeId = last.id;
  }

  return { documents };
}

export const api = {
  // Manifest is near-static (schema/instance); cache 5 min.
  manifest: memoGet<Manifest>('/api/manifest', 5 * 60 * 1000),
  health: () => request<{ ok: true; uptime: number; version: string }>('/health'),

  // Folder tree changes rarely in a session; cache 30s.
  folderTree: memoGet<FolderTreeNode>('/api/memory/folders/tree', 30 * 1000),
  listDocuments: (limit = 50, offset = 0) =>
    request<{ documents: DocumentSummary[] }>(`/api/memory/documents?limit=${limit}&offset=${offset}`),
  listAllDocuments: (onFirstPage?: (page: { documents: DocumentSummary[] }) => void) =>
    listAllDocumentPages(undefined, onFirstPage),
  listFavoriteDocuments: (limit = 200) =>
    request<{ documents: DocumentSummary[] }>(`/api/memory/favorites?limit=${limit}`),
  listDocumentsByFolder: (folderId: string, limit = 200, offset = 0) =>
    request<{ documents: DocumentSummary[] }>(
      `/api/memory/documents?folder_id=${encodeURIComponent(folderId)}&limit=${limit}&offset=${offset}`,
    ),
  listProjectDocuments: (slug: string, limit = 100, offset = 0) =>
    request<{ documents: DocumentSummary[] }>(
      `/api/memory/documents?project=${encodeURIComponent(slug)}&limit=${limit}${offset > 0 ? `&offset=${offset}` : ''}`,
    ),
  listAllDocumentsByFolder: (folderId: string) => listAllDocumentPages(folderId),
  listAllDocumentsByPrefix: (prefix: string) => listAllDocumentPages(undefined, undefined, prefix),
  getDocument: (idOrPath: string) => request<DocumentFull>(`/api/memory/documents/${encodeIdOrPath(idOrPath)}`),
  /**
   * Metadata + collaborators without the heavy content payload
   * (?content=0 server-side). Used for HTML documents whose content loads
   * directly through documentContentHtmlUrl.
   */
  getDocumentMeta: (idOrPath: string) =>
    request<Omit<DocumentFull, 'content'> & { content?: string }>(
      `/api/memory/documents/${encodeIdOrPath(idOrPath)}?content=0`,
    ),
  starDocument: (idOrPath: string) =>
    request<DocumentSummary>(`/api/memory/documents/${encodeIdOrPath(idOrPath)}/star`, {
      method: 'PUT',
    }),
  unstarDocument: (idOrPath: string) =>
    request<DocumentSummary>(`/api/memory/documents/${encodeIdOrPath(idOrPath)}/star`, {
      method: 'DELETE',
    }),
  // Thin wrapper over the existing POST /api/memory/documents endpoint (same
  // path the CLI `metabot memory create` uses). The server ACL-checks `path`
  // against the caller's namespace, so members must pass an explicit path.
  createDocument: (body: {
    title: string;
    content: string;
    path?: string;
    folder_id?: string;
    content_type?: ContentType;
    tags?: string[];
    shared?: boolean;
  }) =>
    request<DocumentFull>('/api/memory/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  getFolder: (idOrPath: string) =>
    request<{ id: string; name: string; path: string; parent_id: string | null }>(
      `/api/memory/folders/${encodeIdOrPath(idOrPath)}`,
    ),
  searchMemory: (q: string, limit = 20, offset = 0) =>
    request<{ results: SearchResult[] }>(
      `/api/memory/search?q=${encodeURIComponent(q)}&limit=${limit}&offset=${offset}`,
    ),

  listSkills: () => request<{ skills: SkillSummary[] }>('/api/skills'),
  getSkill: (name: string) => request<SkillRecord>(`/api/skills/${encodeURIComponent(name)}`),
  searchSkills: (q: string) =>
    request<{ skills: SkillSearchResult[] }>(`/api/skills/search?q=${encodeURIComponent(q)}`),

  // The Console is a registry view, not an online-discovery primitive. Keep
  // stale rows so offline agents remain visible; CLI/Bus callers that use the
  // bare endpoint retain the server's short heartbeat TTL.
  listAgents: () => request<{ agents: AgentSummary[] }>('/api/agents?includeStale=1'),
  whoami: () => request<WhoamiResponse>('/api/whoami'),

  listChatConversations: () => request<{ conversations: ChatConversation[] }>('/api/chat/conversations'),
  getChatConversation: (id: string) => request<ChatConversation>(`/api/chat/conversations/${encodeURIComponent(id)}`),
  createChatConversation: (
    kind: ChatConversationKind,
    title: string | undefined,
    participants: ChatParticipantInput[],
  ) =>
    request<ChatConversation>('/api/chat/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, title, participants }),
    }),
  findOrCreateAgentDm: (botName: string) =>
    request<ChatConversation>('/api/chat/conversations/agent-dm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botName }),
    }),
  addChatParticipant: (conversationId: string, participant: ChatParticipantInput) =>
    request<ChatParticipant>(`/api/chat/conversations/${encodeURIComponent(conversationId)}/participants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(participant),
    }),
  searchChatParticipants: (q: string, limit = 12) =>
    request<{ participants: ChatParticipantSearchResult[] }>(
      `/api/chat/participants/search?q=${encodeURIComponent(q)}&limit=${limit}`,
    ),
  listChatRuns: (conversationId: string) =>
    request<{ runs: ChatRun[] }>(`/api/chat/conversations/${encodeURIComponent(conversationId)}/runs`),
  listChatRunEvents: (runId: string) =>
    request<{ events: ChatRunEvent[] }>(`/api/chat/runs/${encodeURIComponent(runId)}/events`),
  answerChatRun: (runId: string, toolUseId: string, answer: string) =>
    request<{ runId: string; status: string }>(`/api/chat/runs/${encodeURIComponent(runId)}/answer`, {
      method: 'POST',
      body: JSON.stringify({ toolUseId, answer }),
    }),
  cancelChatRun: (runId: string) =>
    request<{ runId: string; status: string; queued?: boolean }>(`/api/chat/runs/${encodeURIComponent(runId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  listChatFiles: (conversationId: string) =>
    request<{ files: ChatFile[] }>(`/api/chat/conversations/${encodeURIComponent(conversationId)}/files`),
  listChatMessages: (conversationId: string, limit = 80) =>
    request<{ messages: ChatMessage[] }>(
      `/api/chat/conversations/${encodeURIComponent(conversationId)}/messages?limit=${limit}`,
    ),
  postChatMessage: (
    conversationId: string,
    content: string,
    mentionedAgentRefs: string[],
    options?: { engine?: string; model?: string },
  ) =>
    request<PostChatMessageResponse>(`/api/chat/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, mentionedAgentRefs, ...options }),
    }),
  transcribeChatVoice: (audio: Blob, options?: { stt?: string; language?: string }) => {
    const qs = new URLSearchParams();
    qs.set('stt', options?.stt || 'doubao');
    qs.set('language', options?.language || 'zh');
    return request<VoiceTranscribeResponse>(`/api/chat/voice/transcribe?${qs.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': audio.type || 'audio/webm' },
      body: audio,
    });
  },
  markChatRead: (conversationId: string, messageId: string | null) =>
    request<{ conversationId: string; userRef: string; lastReadMessageId: string | null; lastReadAt: string }>(
      `/api/chat/conversations/${encodeURIComponent(conversationId)}/read`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId }),
      },
    ),

  issueWebToken: (note = '') =>
    request<IssueTokenResponse>('/api/web/issue-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    }),
  listWebTokens: () => request<{ tokens: WebTokenSummary[] }>('/api/web/tokens').then((body) => body.tokens),
  revealWebToken: (credentialId: string) =>
    request<{ token: string }>(`/api/web/tokens/${encodeURIComponent(credentialId)}/reveal`, {
      method: 'POST',
    }),
  revokeWebToken: (credentialId: string) =>
    request<{ credentialId: string; revokedAt: number }>(`/api/web/tokens/${encodeURIComponent(credentialId)}/revoke`, {
      method: 'POST',
    }),

  // T5T reads parse the same append-only corpus. Keep a short session cache so
  // returning from a project detail does not rebuild and transfer both views.
  getT5tBoard,
  getT5tTree,
  getT5tProject: (slug: string) =>
    request<ProjectDetailResponse>(`/api/t5t/projects/${encodeURIComponent(slug)}?limit=${T5T_ENTRIES_PAGE_SIZE}`),
  getT5tProjectEntries: (slug: string, before: string, limit: number = T5T_ENTRIES_PAGE_SIZE) =>
    request<ProjectEntriesPage>(
      `/api/t5t/projects/${encodeURIComponent(slug)}/entries?limit=${limit}&before=${encodeURIComponent(before)}`,
    ),
  postT5tFeedback: (body: FeedbackRequest) =>
    request<FeedbackEntry>('/api/t5t/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  killT5tProject: (slug: string) =>
    request<ProjectSummary>(`/api/t5t/projects/${encodeURIComponent(slug)}/kill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }).then((project) => {
      invalidateT5tSummaries();
      return project;
    }),
  postT5tTopFive: (body: TopFiveRequest) =>
    request<TopFiveItem>('/api/t5t/topfive', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
};
