/* ============================================================
   chat-api.ts — chat-only API client for the rebuilt chat route
   (redesign §5.3, contract docs/metabot-core/internal/web-redesign-api-contract.md).

   Self-contained on purpose: the legacy lib/api.ts keeps serving the
   untouched routes; everything the chat rebuild needs — including the
   M4 endpoints (rename / archive / delete / remove participant) and
   the SSE stream URL — lives here so the chat partition ships (and
   can later be deleted) as one unit.

   Endpoint inventory (all referenced from the contract):
   - GET    /api/chat/conversations?archived=          listConversations
   - POST   /api/chat/conversations                    createConversation
   - POST   /api/chat/conversations/agent-dm           findOrCreateAgentDm
   - GET    /api/chat/conversations/:id                getConversation
   - PATCH  /api/chat/conversations/:id                renameConversation
   - DELETE /api/chat/conversations/:id                deleteConversation
   - POST   /api/chat/conversations/:id/archive        setConversationArchived
   - POST   /api/chat/conversations/:id/participants   addParticipant
   - DELETE /api/chat/conversations/:id/participants/:ref  removeParticipant
   - GET    /api/chat/participants/search              searchParticipants
   - GET    /api/chat/conversations/:id/messages       listMessages (limit/before)
   - POST   /api/chat/conversations/:id/messages       postMessage
   - POST   /api/chat/conversations/:id/read           markRead
   - GET    /api/chat/conversations/:id/runs           listRuns
   - GET    /api/chat/runs/:id/events                  listRunEvents
   - POST   /api/chat/runs/:id/answer                  answerRun
   - POST   /api/chat/runs/:id/cancel                  cancelRun
   - GET    /api/chat/conversations/:id/files          listFiles
   - GET    /api/chat/conversations/:id/stream         streamUrl (SSE)
   ============================================================ */

import { clearApiToken, getApiToken } from './auth';
import { ApiError } from './api';
import type {
  ChatConversation,
  ChatConversationKind,
  ChatFile,
  ChatMessage,
  ChatParticipant,
  ChatParticipantInput,
  ChatParticipantSearchResult,
  ChatRun,
  ChatRunEvent,
} from './api';

export type {
  ChatConversationKind,
  ChatFile,
  ChatMessage,
  ChatMessageKind,
  ChatParticipant,
  ChatParticipantInput,
  ChatParticipantKind,
  ChatParticipantSearchResult,
  ChatRun,
  ChatRunEvent,
  ChatRunStatus,
  ChatToolSummary,
} from './api';

/** Conversation rows as served after M4: the legacy shape plus `archived`. */
export interface ChatConversationSummary extends ChatConversation {
  archived: boolean;
}

export interface PostChatMessageResult {
  message: ChatMessage;
  agentTriggers: string[];
  runsCreated: number;
  runs?: ChatRun[];
  runEvents?: ChatRunEvent[];
}

export type ArchivedFilter = 'exclude' | 'include' | 'only';

/** Agent Bus session as served by GET /api/messages/sessions. */
export interface MessageSession {
  id: string;
  agentId: string;
  agentName: string;
  provider?: string;
  status: 'online' | 'resumable' | 'offline' | 'provisioning';
  roomId?: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ListAgentSessionsResult {
  agentId: string;
  agentName: string;
  sessions: MessageSession[];
  total: number;
  hasMore: boolean;
  nextOffset: number | null;
}

export interface SessionHistoryResult {
  sessionId: string;
  agentId: string;
  agentName: string;
  roomId: string | null;
  sessionStatus: MessageSession['status'];
  sessionTitle: string | null;
  messages: ChatMessage[];
  hasMore: boolean;
  oldestMessageId: string | null;
}

/** Accepted response of POST /api/messages (202). */
export interface SendSessionMessageResult {
  ok: boolean;
  messageId: string;
  sessionId: string;
  runId: string;
  correlationId: string;
  agentId: string;
  agentName: string;
  idempotentReplay?: boolean;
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

function enc(value: string): string {
  return encodeURIComponent(value);
}

/**
 * Participant refs in DELETE .../participants/:ref — the contract allows a
 * literal `@` (email refs dodge the oauth2-proxy %-re-encode entirely; see
 * the audit-log note in lib/api.ts encodePathSegment). Bot names pass
 * through plain encodeURIComponent.
 */
function encRef(ref: string): string {
  return encodeURIComponent(ref).replace(/%40/g, '@');
}

export const chatApi = {
  listConversations: (archived: ArchivedFilter = 'exclude') => {
    const qs = archived === 'include' ? '?archived=1' : archived === 'only' ? '?archived=only' : '';
    return request<{ conversations: ChatConversationSummary[] }>(`/api/chat/conversations${qs}`);
  },

  getConversation: (id: string) => request<ChatConversationSummary>(`/api/chat/conversations/${enc(id)}`),

  createConversation: (kind: ChatConversationKind, title: string | undefined, participants: ChatParticipantInput[]) =>
    request<ChatConversationSummary>('/api/chat/conversations', {
      method: 'POST',
      body: JSON.stringify({ kind, title, participants }),
    }),

  findOrCreateAgentDm: (botName: string) =>
    request<ChatConversationSummary>('/api/chat/conversations/agent-dm', {
      method: 'POST',
      body: JSON.stringify({ botName }),
    }),

  renameConversation: (id: string, title: string) =>
    request<ChatConversationSummary>(`/api/chat/conversations/${enc(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),

  setConversationArchived: (id: string, archived: boolean) =>
    request<ChatConversationSummary>(`/api/chat/conversations/${enc(id)}/archive`, {
      method: 'POST',
      body: JSON.stringify({ archived }),
    }),

  deleteConversation: (id: string) =>
    request<{ deleted: true; id: string }>(`/api/chat/conversations/${enc(id)}`, {
      method: 'DELETE',
    }),

  addParticipant: (conversationId: string, participant: ChatParticipantInput) =>
    request<ChatParticipant>(`/api/chat/conversations/${enc(conversationId)}/participants`, {
      method: 'POST',
      body: JSON.stringify(participant),
    }),

  removeParticipant: (conversationId: string, ref: string) =>
    request<{ removed: true; participant: ChatParticipant }>(
      `/api/chat/conversations/${enc(conversationId)}/participants/${encRef(ref)}`,
      { method: 'DELETE' },
    ),

  searchParticipants: (q: string, limit = 12) =>
    request<{ participants: ChatParticipantSearchResult[] }>(
      `/api/chat/participants/search?q=${encodeURIComponent(q)}&limit=${limit}`,
    ),

  listMessages: (conversationId: string, options: { limit?: number; before?: string } = {}) => {
    const params = new URLSearchParams();
    if (options.limit) params.set('limit', String(options.limit));
    if (options.before) params.set('before', options.before);
    const qs = params.toString();
    return request<{ messages: ChatMessage[] }>(
      `/api/chat/conversations/${enc(conversationId)}/messages${qs ? `?${qs}` : ''}`,
    );
  },

  postMessage: (
    conversationId: string,
    content: string,
    mentionedAgentRefs: string[],
    options?: { engine?: string; model?: string },
  ) =>
    request<PostChatMessageResult>(`/api/chat/conversations/${enc(conversationId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content, mentionedAgentRefs, ...options }),
    }),

  markRead: (conversationId: string, messageId: string | null) =>
    request<{ conversationId: string; userRef: string; lastReadMessageId: string | null }>(
      `/api/chat/conversations/${enc(conversationId)}/read`,
      { method: 'POST', body: JSON.stringify({ messageId }) },
    ),

  listRuns: (conversationId: string) =>
    request<{ runs: ChatRun[] }>(`/api/chat/conversations/${enc(conversationId)}/runs`),

  listRunEvents: (runId: string) => request<{ events: ChatRunEvent[] }>(`/api/chat/runs/${enc(runId)}/events`),

  answerRun: (runId: string, toolUseId: string, answer: string) =>
    request<{ runId: string; status: string }>(`/api/chat/runs/${enc(runId)}/answer`, {
      method: 'POST',
      body: JSON.stringify({ toolUseId, answer }),
    }),

  cancelRun: (runId: string) =>
    request<{ runId: string; status: string }>(`/api/chat/runs/${enc(runId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  listFiles: (conversationId: string) =>
    request<{ files: ChatFile[] }>(`/api/chat/conversations/${enc(conversationId)}/files`),

  /** SSE live stream (contract §C) — feed to `new EventSource(...)`. */
  streamUrl: (conversationId: string) => `/api/chat/conversations/${enc(conversationId)}/stream`,

  /** Agent Bus sessions for one agent (GET /api/messages/sessions). */
  listAgentSessions: (agentRef: string, options: { limit?: number; offset?: number } = {}) => {
    const params = new URLSearchParams({ agentId: agentRef });
    if (options.limit) params.set('limit', String(options.limit));
    if (options.offset) params.set('offset', String(options.offset));
    return request<ListAgentSessionsResult>(`/api/messages/sessions?${params.toString()}`);
  },

  /** Read-only history of one Bus session (GET /api/messages/history). */
  listSessionHistory: (sessionId: string, options: { limit?: number; before?: string } = {}) => {
    const params = new URLSearchParams({ sessionId });
    if (options.limit) params.set('limit', String(options.limit));
    if (options.before) params.set('before', options.before);
    return request<SessionHistoryResult>(`/api/messages/history?${params.toString()}`);
  },

  /** Send a message into a Bus session (POST /api/messages). */
  sendSessionMessage: (input: { agentId: string; sessionId: string; message: string }) =>
    request<SendSessionMessageResult>('/api/messages', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
};
