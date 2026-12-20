/* ============================================================
   chat-stream.ts — live conversation channel (redesign §5.3, contract §C).

   Primary transport: EventSource on GET /api/chat/conversations/:id/stream
   (events: snapshot / message.created / run.updated / run.event /
   file.created). When the stream errors more than twice in a row the
   client silently degrades to the legacy polling endpoints — SAME
   handlers interface, so the UI never knows. Degradation is reported via
   console.warn + onModeChange only; nothing in the DOM (§5.3 pin rule).

   The consumer applies `onSnapshot` as a whole-window replace and every
   other event as an incremental upsert; because chat messages/files are
   append-only and runs only mutate forward, one merge path covers both.
   ============================================================ */

import type { ChatFile, ChatMessage, ChatRun, ChatRunEvent } from './api';
import { chatApi } from './chat-api';

export interface ChatStreamSnapshot {
  messages: ChatMessage[];
  runs: ChatRun[];
  files: ChatFile[];
}

export interface ChatStreamHandlers {
  onSnapshot: (snapshot: ChatStreamSnapshot) => void;
  onMessageCreated?: (message: ChatMessage) => void;
  onRunUpdated?: (run: ChatRun) => void;
  onRunEvent?: (runId: string, event: ChatRunEvent) => void;
  onFileCreated?: (file: ChatFile) => void;
  /** Transport-level failures (JSON parse, fetch) that did not degrade us. */
  onError?: (error: unknown) => void;
  /** Fires once if the channel slips from SSE to polling. */
  onModeChange?: (mode: ChatStreamMode) => void;
}

export type ChatStreamMode = 'sse' | 'polling';

export interface ChatStreamSubscription {
  close: () => void;
  mode: () => ChatStreamMode;
}

/** Minimal structural type so tests can inject a MockEventSource. */
export interface EventSourceLike {
  addEventListener: (type: string, listener: (event: MessageEvent<string>) => void) => void;
  close: () => void;
}

export interface ChatStreamDeps {
  createEventSource?: (url: string) => EventSourceLike;
  client?: Pick<typeof chatApi, 'listMessages' | 'listRuns' | 'listRunEvents' | 'listFiles'>;
  /** Polling cadence once degraded (legacy UI used 1200ms with N+1 events). */
  pollMs?: number;
  /** Window size for the polling message fetch — mirrors the SSE snapshot. */
  messageLimit?: number;
}

/** Consecutive transport errors tolerated before degrading to polling. */
const MAX_SSE_ERRORS = 2;

const ACTIVE_RUN_STATUSES = new Set(['queued', 'running', 'waiting_user']);

function parseFrame<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * One polling round: recent messages + files + all runs, with run events
 * fetched only for ACTIVE runs (the legacy client refetched events for
 * every run every 1.2s — the N+1 anti-pattern this rebuild removes;
   historical run events are fetched lazily when a tools section expands).
 */
async function fetchPollingSnapshot(
  client: Pick<typeof chatApi, 'listMessages' | 'listRuns' | 'listRunEvents' | 'listFiles'>,
  conversationId: string,
  messageLimit: number,
): Promise<ChatStreamSnapshot> {
  const [{ messages }, { runs }, { files }] = await Promise.all([
    client.listMessages(conversationId, { limit: messageLimit }),
    client.listRuns(conversationId),
    client.listFiles(conversationId),
  ]);
  const active = runs.filter((run) => ACTIVE_RUN_STATUSES.has(run.status));
  const withEvents = await Promise.all(
    active.map(async (run) => {
      try {
        const { events } = await client.listRunEvents(run.id);
        return { ...run, events };
      } catch {
        return run;
      }
    }),
  );
  const eventsById = new Map(withEvents.map((run) => [run.id, run.events]));
  return {
    messages,
    files,
    runs: runs.map((run) => (eventsById.has(run.id) ? { ...run, events: eventsById.get(run.id) } : run)),
  };
}

export function subscribeConversation(
  conversationId: string,
  handlers: ChatStreamHandlers,
  deps: ChatStreamDeps = {},
): ChatStreamSubscription {
  const client = deps.client ?? chatApi;
  const pollMs = deps.pollMs ?? 2500;
  const messageLimit = deps.messageLimit ?? 50;
  const createEventSource =
    deps.createEventSource ??
    ((url: string) => new EventSource(url) as unknown as EventSourceLike);

  let mode: ChatStreamMode = 'sse';
  let closed = false;
  let es: EventSourceLike | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let sseErrors = 0;
  let pollInFlight = false;

  const setMode = (next: ChatStreamMode) => {
    if (mode === next) return;
    mode = next;
    handlers.onModeChange?.(next);
  };

  const pollOnce = async () => {
    if (closed || pollInFlight) return;
    pollInFlight = true;
    try {
      const snapshot = await fetchPollingSnapshot(client, conversationId, messageLimit);
      if (!closed) handlers.onSnapshot(snapshot);
    } catch (error) {
      if (!closed) handlers.onError?.(error);
    } finally {
      pollInFlight = false;
    }
  };

  const degradeToPolling = () => {
    if (closed || mode === 'polling') return;
    // Silent by design (contract §C: legacy polling stays fully supported) —
    // the only trace is console + onModeChange, never the DOM.
    console.warn(
      `[chat-stream] SSE for conversation ${conversationId} failed repeatedly; falling back to polling`,
    );
    es?.close();
    es = null;
    setMode('polling');
    void pollOnce();
    timer = setInterval(() => void pollOnce(), pollMs);
  };

  const handleSseError = () => {
    sseErrors += 1;
    if (sseErrors > MAX_SSE_ERRORS) degradeToPolling();
  };

  try {
    es = createEventSource(chatApi.streamUrl(conversationId));
  } catch (error) {
    // EventSource constructor itself blew up (stub envs, hard network fail):
    // straight to polling, one console line.
    console.warn(`[chat-stream] EventSource unavailable (${String(error)}); using polling`);
    setMode('polling');
    void pollOnce();
    timer = setInterval(() => void pollOnce(), pollMs);
    return {
      close: () => {
        closed = true;
        if (timer) clearInterval(timer);
      },
      mode: () => mode,
    };
  }

  es.addEventListener('open', () => {
    sseErrors = 0;
  });

  es.addEventListener('snapshot', (event) => {
    const data = parseFrame<ChatStreamSnapshot>(event.data);
    if (data && Array.isArray(data.messages) && Array.isArray(data.runs)) {
      handlers.onSnapshot({
        messages: data.messages,
        runs: data.runs,
        files: Array.isArray(data.files) ? data.files : [],
      });
    }
  });

  es.addEventListener('message.created', (event) => {
    const data = parseFrame<{ message: ChatMessage }>(event.data);
    if (data?.message) handlers.onMessageCreated?.(data.message);
  });

  es.addEventListener('run.updated', (event) => {
    const data = parseFrame<{ run: ChatRun }>(event.data);
    if (data?.run) handlers.onRunUpdated?.(data.run);
  });

  es.addEventListener('run.event', (event) => {
    const data = parseFrame<{ runId: string; event: ChatRunEvent }>(event.data);
    if (data?.runId && data.event) handlers.onRunEvent?.(data.runId, data.event);
  });

  es.addEventListener('file.created', (event) => {
    const data = parseFrame<{ file: ChatFile }>(event.data);
    if (data?.file) handlers.onFileCreated?.(data.file);
  });

  es.addEventListener('error', handleSseError as (event: MessageEvent<string>) => void);

  return {
    close: () => {
      closed = true;
      es?.close();
      if (timer) clearInterval(timer);
    },
    mode: () => mode,
  };
}
