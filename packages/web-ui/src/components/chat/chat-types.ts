/* ============================================================
   chat-types.ts — timeline model + pure helpers for the chat rebuild.
   Everything here is a straight port of the legacy routes/chat.tsx
   reductions (run events → live text / tools / waiting_user questions),
   kept pure so the stream reducer and tests can share them.
   ============================================================ */

import type {
  ChatConversationSummary,
  ChatFile,
  ChatMessage,
  ChatParticipant,
  ChatRun,
  ChatRunEvent,
  ChatRunStatus,
} from '../../lib/chat-api';

/** A run as rendered on the timeline: ChatRun + derived live text/events. */
export interface TimelineRun {
  id: string;
  conversationId: string;
  triggerMessageId: string;
  targetAgentRef: string;
  engine?: string | null;
  model?: string | null;
  status: ChatRunStatus;
  updatedAt: string;
  latestText: string;
  events: ChatRunEvent[];
  /** True for locally synthesized runs (POST acknowledged triggers but the
      runs payload raced behind it) — hidden from the Stop button. */
  localOnly?: boolean;
}

export interface LiveToolCall {
  name: string;
  detail: string;
  status: string;
}

export interface LiveQuestionOption {
  label: string;
  description: string;
}

export interface LiveQuestion {
  toolUseId: string;
  header: string;
  question: string;
  options: LiveQuestionOption[];
}

/* ---- participants ---- */

export function participantLabel(p: ChatParticipant): string {
  return p.displayName || p.ref;
}

export function agentRefs(conv: Pick<ChatConversationSummary, 'participants'> | null): string[] {
  if (!conv) return [];
  return conv.participants.filter((p) => p.kind === 'agent').map((p) => p.ref);
}

export function knownUserRefs(conversations: ChatConversationSummary[] | null): string[] {
  const refs = new Set<string>();
  for (const conv of conversations || []) {
    for (const p of conv.participants) {
      if (p.kind === 'user') refs.add(p.ref);
    }
  }
  return [...refs].sort((a, b) => a.localeCompare(b));
}

/** @mentions resolve only against agents known to this conversation/page. */
export function parseMentionedAgents(content: string, knownAgents: string[]): string[] {
  const out: string[] = [];
  for (const ref of knownAgents) {
    const escaped = ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|\\s)@${escaped}(?=\\s|$|[,.!?;:])`, 'i');
    if (re.test(content)) out.push(ref);
  }
  return out;
}

/* ---- run status ---- */

export function runIsActive(run: Pick<TimelineRun, 'status'>): boolean {
  return run.status === 'queued' || run.status === 'running' || run.status === 'waiting_user';
}

export function runStatusLabel(status: ChatRunStatus): string {
  if (status === 'waiting_user') return 'waiting for input';
  return status.replace('_', ' ');
}

/* ---- run event reduction ---- */

export function eventType(event: ChatRunEvent): string {
  return event.type || event.kind || 'event';
}

export function eventPayloadText(event: ChatRunEvent): string {
  const payload = event.payload ?? event.payloadJson;
  if (!payload || typeof payload !== 'object') return eventType(event);
  const obj = payload as Record<string, unknown>;
  if (typeof obj.error === 'string') return obj.error;
  if (typeof obj.text === 'string') return obj.text;
  if (typeof obj.message === 'string') return obj.message;
  const state = obj.state;
  if (state && typeof state === 'object') {
    const s = state as Record<string, unknown>;
    if (typeof s.errorMessage === 'string') return s.errorMessage;
    if (typeof s.responseText === 'string' && s.responseText.trim()) return s.responseText.trim();
    if (typeof s.status === 'string') return s.status;
  }
  return eventType(event);
}

export function eventObject(event: ChatRunEvent): Record<string, unknown> {
  const payload = event.payload ?? event.payloadJson;
  return payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : {};
}

function latestRunState(run: Pick<TimelineRun, 'events'>): Record<string, unknown> | null {
  for (let i = run.events.length - 1; i >= 0; i--) {
    const payload = eventObject(run.events[i]);
    if (payload.state && typeof payload.state === 'object' && !Array.isArray(payload.state)) {
      return payload.state as Record<string, unknown>;
    }
  }
  return null;
}

export function liveRunText(run: TimelineRun): string {
  const state = latestRunState(run);
  if (state && typeof state.responseText === 'string' && state.responseText.trim()) {
    return state.responseText.trim();
  }
  return run.latestText === 'running' ? '' : run.latestText;
}

export function liveRunTools(run: TimelineRun): LiveToolCall[] {
  const state = latestRunState(run);
  const raw = state && Array.isArray(state.toolCalls) ? state.toolCalls : [];
  return raw.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const tool = item as Record<string, unknown>;
    const name = typeof tool.name === 'string'
      ? tool.name
      : typeof tool.toolName === 'string'
        ? tool.toolName
        : 'tool';
    return [{
      name,
      detail: typeof tool.detail === 'string' ? tool.detail : '',
      status: typeof tool.status === 'string' ? tool.status : 'running',
    }];
  });
}

/** waiting_user runs surface the newest question event as an answer form. */
export function pendingRunQuestions(run: TimelineRun): LiveQuestion[] {
  if (run.status !== 'waiting_user') return [];
  const event = [...run.events].reverse().find((item) => eventType(item) === 'question');
  if (!event) return [];
  const payload = eventObject(event);
  if (payload.presentationMode === 'child-direct') return [];
  const questionRoot = payload.question && typeof payload.question === 'object'
    ? (payload.question as Record<string, unknown>)
    : payload;
  const toolUseId = typeof questionRoot.toolUseId === 'string'
    ? questionRoot.toolUseId
    : typeof payload.toolUseId === 'string'
      ? payload.toolUseId
      : '';
  const questions = Array.isArray(questionRoot.questions) ? questionRoot.questions : [];
  return questions.flatMap((item) => {
    if (!toolUseId || !item || typeof item !== 'object') return [];
    const question = item as Record<string, unknown>;
    const text = typeof question.question === 'string' ? question.question : '';
    if (!text) return [];
    const options = Array.isArray(question.options)
      ? question.options.flatMap((raw) => {
          if (!raw || typeof raw !== 'object') return [];
          const option = raw as Record<string, unknown>;
          const label = typeof option.label === 'string' ? option.label : '';
          return label ? [{
            label,
            description: typeof option.description === 'string' ? option.description : '',
          }] : [];
        })
      : [];
    return [{
      toolUseId,
      header: typeof question.header === 'string' ? question.header : 'Agent needs your input',
      question: text,
      options,
    }];
  });
}

/* ---- run / message assembly ---- */

export function normalizeRun(input: ChatRun, fallbackTriggerMessageId: string): TimelineRun {
  const events = input.events || [];
  const lastEvent = events[events.length - 1];
  return {
    id: input.id,
    conversationId: input.conversationId,
    triggerMessageId: input.triggerMessageId || fallbackTriggerMessageId,
    targetAgentRef: input.targetAgentRef,
    engine: input.engine,
    model: input.model,
    status: input.status,
    updatedAt: input.updatedAt || lastEvent?.createdAt || new Date().toISOString(),
    latestText: input.error || (lastEvent ? eventPayloadText(lastEvent) : ''),
    events,
  };
}

/** POST acknowledged agent triggers but the runs payload lagged behind. */
export function createLocalRun(
  conversationId: string,
  triggerMessageId: string,
  targetAgentRef: string,
): TimelineRun {
  return {
    id: `local-${triggerMessageId}-${targetAgentRef}`,
    conversationId,
    triggerMessageId,
    targetAgentRef,
    status: 'queued',
    updatedAt: new Date().toISOString(),
    latestText: 'waiting for backend run delivery',
    events: [],
    localOnly: true,
  };
}

/** Terminal event kinds fold back onto the run status (legacy behavior). */
export function statusFromTerminalEvent(event: ChatRunEvent): ChatRunStatus | null {
  const kind = eventType(event);
  if (kind === 'complete') return 'completed';
  if (kind === 'error') return 'failed';
  if (kind === 'canceled') return 'canceled';
  return null;
}

/** An assistant completion message implies its run finished (race shield). */
export function markRunsCompletedByMessages(
  runs: Map<string, TimelineRun>,
  message: ChatMessage,
): boolean {
  if (message.kind !== 'assistant' || !message.runId) return false;
  const run = runs.get(message.runId);
  if (!run || run.status === 'completed') return false;
  runs.set(run.id, {
    ...run,
    status: 'completed',
    latestText: run.latestText || 'final response received',
    updatedAt: new Date().toISOString(),
  });
  return true;
}

export function formatFileSize(size: number | null): string {
  if (size === null || !Number.isFinite(size)) return 'output file';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

/* ---- ordered-append-only collection merge (snapshot + increments) ---- */

function byCreatedAt(a: { createdAt: string }, b: { createdAt: string }): number {
  return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
}

/**
 * Upsert append-only items (messages, files) by id, keep ascending order.
 * One path serves both the SSE snapshot and live increments — nothing
 * flickers because we never clear and refill.
 */
export function mergeAppendOnly<T extends { id: string; createdAt: string }>(
  existing: T[],
  incoming: T[],
): T[] {
  if (incoming.length === 0) return existing;
  const byId = new Map(existing.map((item) => [item.id, item]));
  let changed = false;
  for (const item of incoming) {
    const prev = byId.get(item.id);
    if (!prev || prev.createdAt !== item.createdAt || JSON.stringify(prev) !== JSON.stringify(item)) {
      byId.set(item.id, item);
      changed = true;
    }
  }
  if (!changed) return existing;
  return [...byId.values()].sort(byCreatedAt);
}

/** Upsert a run by id; fields replace, events are preserved if absent. */
export function mergeRun(existing: TimelineRun | undefined, run: ChatRun): TimelineRun {
  const normalized = normalizeRun(run, existing?.triggerMessageId || '');
  if (!existing) return normalized;
  return {
    ...normalized,
    // run.updated frames carry no events — keep what the stream accumulated.
    events: run.events && run.events.length > 0 ? normalized.events : existing.events,
    latestText: normalized.latestText || existing.latestText,
  };
}

/** run.event frame: append (dedup by seq), fold terminal status, refresh text. */
export function applyRunEvent(existing: TimelineRun | undefined, event: ChatRunEvent): TimelineRun | null {
  if (!existing) return null;
  const events = [...existing.events.filter((item) => item.seq !== event.seq), event].sort(
    (a, b) => a.seq - b.seq,
  );
  return {
    ...existing,
    status: statusFromTerminalEvent(event) ?? existing.status,
    latestText: eventPayloadText(event),
    updatedAt: event.createdAt,
    events,
  };
}

export function groupRunsByTrigger(runs: Iterable<TimelineRun>): Map<string, TimelineRun[]> {
  const map = new Map<string, TimelineRun[]>();
  for (const run of runs) {
    if (!run.triggerMessageId) continue;
    const bucket = map.get(run.triggerMessageId) || [];
    bucket.push(run);
    map.set(run.triggerMessageId, bucket);
  }
  return map;
}

export function filesForRun(files: ChatFile[], runId: string): ChatFile[] {
  return files.filter((file) => file.runId === runId);
}
