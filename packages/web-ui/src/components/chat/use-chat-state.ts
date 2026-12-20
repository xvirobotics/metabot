/* ============================================================
   use-chat-state.ts — React state layer for the chat rebuild.

   Two hooks, both dependency-injectable (client / subscribe / clocks)
   so tests run without a network:

   - useConversationList: conversation list + periodic refresh + total
     unread publication (lib/unread) + optimistic mutations (rename /
     archive / delete / remove participant) with rollback on failure.
   - useConversationStream: one open conversation — messages / runs /
     files fed by lib/chat-stream (SSE, polling fallback), Load-earlier
     paging, lazy historical run events, optimistic send with retry.
   ============================================================ */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError } from '../../lib/api';
import {
  chatApi,
  type ArchivedFilter,
  type ChatConversationSummary,
  type ChatFile,
  type ChatMessage,
  type ChatParticipantInput,
} from '../../lib/chat-api';
import { subscribeConversation, type ChatStreamMode } from '../../lib/chat-stream';
import { setUnread } from '../../lib/unread';
import {
  applyRunEvent,
  createLocalRun,
  eventPayloadText,
  groupRunsByTrigger,
  markRunsCompletedByMessages,
  mergeAppendOnly,
  mergeRun,
  normalizeRun,
  type TimelineRun,
} from './chat-types';
import {
  applyModelCommand,
  defaultModelChoice,
  loadModelChoice,
  saveModelChoice,
  type ChatEngine,
  type ModelChoice,
} from './model-command';

export interface ConversationListClient {
  listConversations: typeof chatApi.listConversations;
  getConversation: typeof chatApi.getConversation;
  renameConversation: typeof chatApi.renameConversation;
  setConversationArchived: typeof chatApi.setConversationArchived;
  deleteConversation: typeof chatApi.deleteConversation;
  addParticipant: typeof chatApi.addParticipant;
  removeParticipant: typeof chatApi.removeParticipant;
}

export interface ConversationStreamClient {
  listMessages: typeof chatApi.listMessages;
  postMessage: typeof chatApi.postMessage;
  markRead: typeof chatApi.markRead;
  listRunEvents: typeof chatApi.listRunEvents;
  answerRun: typeof chatApi.answerRun;
  cancelRun: typeof chatApi.cancelRun;
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'unknown error';
}

/* ================= conversation list ================= */

export interface UseConversationListOptions {
  archived?: ArchivedFilter;
  client?: ConversationListClient;
  /** 0 disables the periodic refresh (tests). Default 15s. */
  pollMs?: number;
  /** Toast sink for rollback messages (what went wrong, why, what to do). */
  onMutationError?: (message: string) => void;
}

export interface ConversationListState {
  conversations: ChatConversationSummary[] | null;
  error: string | null;
  refresh: () => Promise<ChatConversationSummary[]>;
  /** Local zero-out after the stream marks a conversation read. */
  markConversationRead: (id: string) => void;
  /** Upsert a freshly created / fetched conversation into the list. */
  upsertConversation: (conv: ChatConversationSummary) => void;
  renameConversation: (id: string, title: string) => Promise<boolean>;
  setArchived: (id: string, archived: boolean) => Promise<boolean>;
  deleteConversation: (id: string) => Promise<boolean>;
  addParticipant: (id: string, participant: ChatParticipantInput) => Promise<boolean>;
  removeParticipant: (id: string, ref: string) => Promise<boolean>;
}

export function useConversationList(options: UseConversationListOptions = {}): ConversationListState {
  const client = options.client ?? chatApi;
  const archived = options.archived ?? 'exclude';
  const pollMs = options.pollMs ?? 15_000;
  const onMutationError = options.onMutationError;
  const [conversations, setConversations] = useState<ChatConversationSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const conversationsRef = useRef<ChatConversationSummary[] | null>(null);
  conversationsRef.current = conversations;

  const refresh = useCallback(async () => {
    const { conversations: rows } = await client.listConversations(archived);
    setConversations(rows);
    setError(null);
    return rows;
  }, [client, archived]);

  useEffect(() => {
    let live = true;
    refresh().catch((e) => {
      if (e instanceof ApiError && e.status === 401) return;
      if (live) setError(describeError(e));
    });
    if (pollMs > 0) {
      const timer = setInterval(() => {
        refresh().catch((e) => {
          if (e instanceof ApiError && e.status === 401) return;
          if (live) setError(describeError(e));
        });
      }, pollMs);
      return () => {
        live = false;
        clearInterval(timer);
      };
    }
    return () => {
      live = false;
    };
  }, [refresh, pollMs]);

  // Publish the total unread count for the shell sidebar badge (§4.1).
  useEffect(() => {
    const total = (conversations || []).reduce(
      (sum, conv) => sum + Math.max(0, conv.unreadCount || 0),
      0,
    );
    setUnread('chat', total);
  }, [conversations]);

  const markConversationRead = useCallback((id: string) => {
    setConversations((current) =>
      current
        ? current.map((conv) => (conv.id === id && conv.unreadCount !== 0 ? { ...conv, unreadCount: 0 } : conv))
        : current,
    );
  }, []);

  const upsertConversation = useCallback((conv: ChatConversationSummary) => {
    setConversations((current) => {
      if (!current) return [conv];
      const index = current.findIndex((row) => row.id === conv.id);
      if (index === -1) return [conv, ...current];
      const next = [...current];
      next[index] = conv;
      return next;
    });
  }, []);

  /** Does this conversation still belong in the current filtered list? */
  const visibleInFilter = useCallback(
    (conv: ChatConversationSummary): boolean => {
      if (archived === 'only') return conv.archived;
      if (archived === 'exclude') return !conv.archived;
      return true;
    },
    [archived],
  );

  const renameConversation = useCallback(
    async (id: string, title: string): Promise<boolean> => {
      const before = conversationsRef.current;
      const target = before?.find((conv) => conv.id === id);
      if (!before || !target) return false;
      setConversations(before.map((conv) => (conv.id === id ? { ...conv, title } : conv)));
      try {
        const updated = await client.renameConversation(id, title);
        setConversations((current) =>
          current ? current.map((conv) => (conv.id === id ? updated : conv)) : current,
        );
        return true;
      } catch (error) {
        setConversations((current) =>
          current ? current.map((conv) => (conv.id === id ? target : conv)) : current,
        );
        onMutationError?.(
          `Could not rename the conversation (${describeError(error)}). The previous title was restored — try again.`,
        );
        return false;
      }
    },
    [client, onMutationError],
  );

  const setArchived = useCallback(
    async (id: string, nextArchived: boolean): Promise<boolean> => {
      const before = conversationsRef.current;
      const target = before?.find((conv) => conv.id === id);
      if (!before || !target) return false;
      setConversations(
        before
          .map((conv) => (conv.id === id ? { ...conv, archived: nextArchived } : conv))
          .filter((conv) => conv.id !== id || visibleInFilter({ ...conv, archived: nextArchived })),
      );
      try {
        const updated = await client.setConversationArchived(id, nextArchived);
        setConversations((current) =>
          current
            ? current
                .map((conv) => (conv.id === id ? updated : conv))
                .filter((conv) => visibleInFilter(conv))
            : current,
        );
        return true;
      } catch (error) {
        setConversations((current) => {
          if (!current) return current;
          return current.some((conv) => conv.id === id)
            ? current.map((conv) => (conv.id === id ? target : conv))
            : [target, ...current];
        });
        onMutationError?.(
          `Could not ${nextArchived ? 'archive' : 'unarchive'} the conversation (${describeError(error)}). The change was undone — try again.`,
        );
        return false;
      }
    },
    [client, onMutationError, visibleInFilter],
  );

  const deleteConversation = useCallback(
    async (id: string): Promise<boolean> => {
      const before = conversationsRef.current;
      const target = before?.find((conv) => conv.id === id);
      if (!before || !target) return false;
      setConversations(before.filter((conv) => conv.id !== id));
      try {
        await client.deleteConversation(id);
        return true;
      } catch (error) {
        setConversations((current) =>
          current && !current.some((conv) => conv.id === id) ? [target, ...current] : current,
        );
        onMutationError?.(
          `Could not delete the conversation (${describeError(error)}). It was restored — try again.`,
        );
        return false;
      }
    },
    [client, onMutationError],
  );

  const addParticipant = useCallback(
    async (id: string, participant: ChatParticipantInput): Promise<boolean> => {
      try {
        await client.addParticipant(id, participant);
        const updated = await client.getConversation(id);
        upsertConversation(updated);
        return true;
      } catch (error) {
        onMutationError?.(
          `Could not add ${participant.ref} (${describeError(error)}). No participants were changed — try again.`,
        );
        return false;
      }
    },
    [client, onMutationError, upsertConversation],
  );

  const removeParticipant = useCallback(
    async (id: string, ref: string): Promise<boolean> => {
      const before = conversationsRef.current;
      const target = before?.find((conv) => conv.id === id);
      if (!before || !target) return false;
      const removed = target.participants.find((p) => p.ref === ref);
      if (!removed) return false;
      const optimistic = {
        ...target,
        participants: target.participants.filter((p) => p.ref !== ref),
      };
      setConversations(before.map((conv) => (conv.id === id ? optimistic : conv)));
      try {
        await client.removeParticipant(id, ref);
        return true;
      } catch (error) {
        setConversations((current) =>
          current ? current.map((conv) => (conv.id === id ? target : conv)) : current,
        );
        onMutationError?.(
          `Could not remove ${ref} (${describeError(error)}). The participant list was restored — try again.`,
        );
        return false;
      }
    },
    [client, onMutationError],
  );

  return useMemo(
    () => ({
      conversations,
      error,
      refresh,
      markConversationRead,
      upsertConversation,
      renameConversation,
      setArchived,
      deleteConversation,
      addParticipant,
      removeParticipant,
    }),
    [
      conversations,
      error,
      refresh,
      markConversationRead,
      upsertConversation,
      renameConversation,
      setArchived,
      deleteConversation,
      addParticipant,
      removeParticipant,
    ],
  );
}

/* ================= open conversation stream ================= */

/** Local (optimistic) outgoing message lifecycle. */
export type OutgoingStatus = 'sending' | 'failed';

export interface OutgoingState {
  localId: string;
  status: OutgoingStatus;
}

export interface UseConversationStreamOptions {
  client?: ConversationStreamClient;
  subscribe?: typeof subscribeConversation;
  /** Paging window (server default 50, SSE snapshot ≤50). */
  pageSize?: number;
  /** Called when a fresh message lands — the list hook zeroes unread. */
  onConversationRead?: (conversationId: string) => void;
  onActionError?: (message: string) => void;
}

export interface ConversationStreamState {
  messages: ChatMessage[] | null;
  /** localId → lifecycle for optimistic bubbles */
  outgoing: Map<string, OutgoingStatus>;
  runsByTrigger: Map<string, TimelineRun[]>;
  files: ChatFile[];
  hasMore: boolean;
  loadingEarlier: boolean;
  streamMode: ChatStreamMode;
  error: string | null;
  engine: ChatEngine;
  model: string;
  setEngineModel: (engine: ChatEngine, model: string) => void;
  loadEarlier: () => Promise<void>;
  ensureRunEvents: (runId: string) => Promise<void>;
  send: (content: string, mentionedAgentRefs: string[]) => Promise<void>;
  retryOutgoing: (localId: string) => Promise<void>;
  dismissOutgoing: (localId: string) => void;
  answer: (runId: string, toolUseId: string, answer: string) => Promise<void>;
  cancel: (runId: string) => Promise<void>;
}

export function useConversationStream(
  conversationId: string | null,
  options: UseConversationStreamOptions = {},
): ConversationStreamState {
  const client = options.client ?? chatApi;
  const subscribe = options.subscribe ?? subscribeConversation;
  const pageSize = options.pageSize ?? 50;
  const onConversationRead = options.onConversationRead;
  const onActionError = options.onActionError;

  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [outgoing, setOutgoing] = useState<Map<string, OutgoingStatus>>(new Map());
  const [runs, setRuns] = useState<Map<string, TimelineRun>>(new Map());
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [streamMode, setStreamMode] = useState<ChatStreamMode>('sse');
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<ModelChoice>(defaultModelChoice);

  const messagesRef = useRef<ChatMessage[] | null>(null);
  messagesRef.current = messages;
  const lastReadIdRef = useRef<string | null>(null);

  const markRead = useCallback(() => {
    if (!conversationId) return;
    const rows = messagesRef.current;
    if (!rows || rows.length === 0) return;
    const last = rows[rows.length - 1];
    if (!last || last.id === lastReadIdRef.current) return;
    lastReadIdRef.current = last.id;
    void client.markRead(conversationId, last.id).catch(() => undefined);
    onConversationRead?.(conversationId);
  }, [client, conversationId, onConversationRead]);

  useEffect(() => {
    if (!conversationId) {
      setMessages(null);
      setRuns(new Map());
      setFiles([]);
      setHasMore(false);
      setOutgoing(new Map());
      setError(null);
      return undefined;
    }
    setMessages(null);
    setRuns(new Map());
    setFiles([]);
    setHasMore(false);
    setOutgoing(new Map());
    setError(null);
    setStreamMode('sse');
    lastReadIdRef.current = null;
    setChoice(loadModelChoice(conversationId));

    const subscription = subscribe(conversationId, {
      onSnapshot: (snapshot) => {
        setMessages((current) => mergeAppendOnly(current || [], snapshot.messages));
        setRuns((current) => {
          const next = new Map(current);
          for (const run of snapshot.runs) {
            next.set(run.id, mergeRun(next.get(run.id), run));
          }
          return next;
        });
        setFiles((current) => mergeAppendOnly(current, snapshot.files));
        setHasMore(snapshot.messages.length >= pageSize);
        setError(null);
      },
      onMessageCreated: (message) => {
        setMessages((current) => mergeAppendOnly(current || [], [message]));
        setRuns((current) => {
          const next = new Map(current);
          markRunsCompletedByMessages(next, message);
          return next;
        });
      },
      onRunUpdated: (run) => {
        setRuns((current) => {
          const next = new Map(current);
          next.set(run.id, mergeRun(next.get(run.id), run));
          return next;
        });
      },
      onRunEvent: (runId, event) => {
        setRuns((current) => {
          const existing = current.get(runId);
          const updated = applyRunEvent(existing, event);
          if (!updated) return current;
          const next = new Map(current);
          next.set(runId, updated);
          return next;
        });
      },
      onFileCreated: (file) => {
        setFiles((current) => mergeAppendOnly(current, [file]));
      },
      onError: () => {
        // Transport hiccups surface only if we have no data at all yet;
        // with content on screen the next tick/stream event self-heals.
        setError((current) => (messagesRef.current ? current : 'The live connection dropped. Retrying in the background.'));
      },
      onModeChange: (mode) => setStreamMode(mode),
    });
    return () => subscription.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  // Mark the conversation read as fresh messages land (legacy parity).
  useEffect(() => {
    if (messages && messages.length > 0) markRead();
  }, [messages, markRead]);

  const setEngineModel = useCallback(
    (engine: ChatEngine, model: string) => {
      setChoice({ engine, model });
      if (conversationId) saveModelChoice(conversationId, { engine, model });
    },
    [conversationId],
  );

  const loadEarlier = useCallback(async () => {
    if (!conversationId) return;
    const rows = messagesRef.current;
    const oldest = rows?.find((row) => !row.id.startsWith('local-'));
    if (!oldest) return;
    setLoadingEarlier(true);
    try {
      const { messages: older } = await client.listMessages(conversationId, {
        limit: pageSize,
        before: oldest.id,
      });
      setMessages((current) => mergeAppendOnly(older, current || []));
      setHasMore(older.length >= pageSize);
    } catch (e) {
      onActionError?.(`Could not load earlier messages (${describeError(e)}). Try again.`);
    } finally {
      setLoadingEarlier(false);
    }
  }, [client, conversationId, pageSize, onActionError]);

  /** Historical runs ship without events — fetch on first tools expand. */
  const ensureRunEvents = useCallback(
    async (runId: string) => {
      const run = runs.get(runId);
      if (!run || run.events.length > 0 || run.localOnly) return;
      try {
        const { events } = await client.listRunEvents(runId);
        setRuns((current) => {
          const existing = current.get(runId);
          if (!existing || existing.events.length > 0) return current;
          const next = new Map(current);
          next.set(runId, {
            ...existing,
            events,
            latestText: existing.latestText || (events.length > 0 ? eventPayloadText(events[events.length - 1]) : ''),
          });
          return next;
        });
      } catch {
        /* tools section stays collapsed-empty; next expand retries */
      }
    },
    [client, runs],
  );

  const commitSendResult = useCallback(
    (localId: string, result: Awaited<ReturnType<ConversationStreamClient['postMessage']>>) => {
      setOutgoing((current) => {
        const next = new Map(current);
        next.delete(localId);
        return next;
      });
      setMessages((current) => {
        const withoutLocal = (current || []).filter((row) => row.id !== localId);
        return mergeAppendOnly(withoutLocal, [result.message]);
      });
      setRuns((current) => {
        const next = new Map(current);
        for (const run of result.runs || []) {
          next.set(run.id, normalizeRun(run, result.message.id));
        }
        for (const event of result.runEvents || []) {
          const existing = next.get(event.runId);
          const updated = applyRunEvent(existing, event);
          if (updated) next.set(event.runId, updated);
        }
        if ((!result.runs || result.runs.length === 0) && (result.runsCreated > 0 || result.agentTriggers.length > 0)) {
          for (const ref of result.agentTriggers) {
            const local = createLocalRun(result.message.conversationId, result.message.id, ref);
            if (!next.has(local.id)) next.set(local.id, local);
          }
        }
        return next;
      });
    },
    [],
  );

  const send = useCallback(
    async (content: string, mentionedAgentRefs: string[]) => {
      if (!conversationId) return;
      // `/model …` slash command resolves locally — no server round-trip.
      const nextChoice = applyModelCommand(choice, content);
      if (nextChoice) {
        setEngineModel(nextChoice.engine, nextChoice.model);
        return;
      }
      const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const localMessage: ChatMessage = {
        id: localId,
        conversationId,
        kind: 'user',
        senderKind: 'user',
        senderRef: 'me',
        senderDisplayName: 'You',
        content,
        mentionedAgentRefs,
        runId: null,
        createdAt: new Date().toISOString(),
      };
      setMessages((current) => [...(current || []), localMessage]);
      setOutgoing((current) => new Map(current).set(localId, 'sending'));
      const cleanModel = choice.model.trim();
      try {
        const result = await client.postMessage(conversationId, content, mentionedAgentRefs, {
          engine: choice.engine,
          ...(cleanModel ? { model: cleanModel } : {}),
        });
        commitSendResult(localId, result);
      } catch {
        setOutgoing((current) => new Map(current).set(localId, 'failed'));
      }
    },
    [client, choice, commitSendResult, conversationId, setEngineModel],
  );

  const retryOutgoing = useCallback(
    async (localId: string) => {
      if (!conversationId) return;
      const local = (messagesRef.current || []).find((row) => row.id === localId);
      if (!local) return;
      setOutgoing((current) => new Map(current).set(localId, 'sending'));
      const cleanModel = choice.model.trim();
      try {
        const result = await client.postMessage(
          conversationId,
          local.content,
          local.mentionedAgentRefs,
          { engine: choice.engine, ...(cleanModel ? { model: cleanModel } : {}) },
        );
        commitSendResult(localId, result);
      } catch {
        setOutgoing((current) => new Map(current).set(localId, 'failed'));
      }
    },
    [client, choice, commitSendResult, conversationId],
  );

  const dismissOutgoing = useCallback((localId: string) => {
    setOutgoing((current) => {
      const next = new Map(current);
      next.delete(localId);
      return next;
    });
    setMessages((current) => (current || []).filter((row) => row.id !== localId));
  }, []);

  const answer = useCallback(
    async (runId: string, toolUseId: string, answerText: string) => {
      await client.answerRun(runId, toolUseId, answerText);
    },
    [client],
  );

  const cancel = useCallback(
    async (runId: string) => {
      try {
        await client.cancelRun(runId);
      } catch (error) {
        onActionError?.(`Could not cancel the run (${describeError(error)}). Try again.`);
      }
    },
    [client, onActionError],
  );

  const runsByTrigger = useMemo(() => groupRunsByTrigger(runs.values()), [runs]);

  return useMemo(
    () => ({
      messages,
      outgoing,
      runsByTrigger,
      files,
      hasMore,
      loadingEarlier,
      streamMode,
      error,
      engine: choice.engine,
      model: choice.model,
      setEngineModel,
      loadEarlier,
      ensureRunEvents,
      send,
      retryOutgoing,
      dismissOutgoing,
      answer,
      cancel,
    }),
    [
      messages,
      outgoing,
      runsByTrigger,
      files,
      hasMore,
      loadingEarlier,
      streamMode,
      error,
      choice,
      setEngineModel,
      loadEarlier,
      ensureRunEvents,
      send,
      retryOutgoing,
      dismissOutgoing,
      answer,
      cancel,
    ],
  );
}
