import type * as http from 'node:http';
import type { Credential } from '../auth/credentials.js';
import type { AgentRecord, AgentStore } from '../agents/agent-store.js';
import type { ChatStore } from '../chat/chat-store.js';
import { ChatForbiddenError, ChatNotFoundError } from '../chat/chat-store.js';
import type { ChatRun, ChatRunEvent, ChatRunEventKind, ChatRunPresentation } from '../chat/chat-types.js';
import type { BusEventHub } from './event-hub.js';
import type { LegacyUsageCategory, LegacyUsageStore } from './legacy-usage-store.js';
import type { ProjectionAuditStore, ProjectionAuditSnapshotInput } from './projection-audit-store.js';
import { type CoreChatDeliveryControl, type CoreChatDeliveryMode } from './core-chat-delivery.js';

export interface RouteResult {
  status: number;
  body: unknown;
}

export interface BusRouteDeps {
  chat: ChatStore;
  agents: AgentStore;
  events: BusEventHub;
  coreChatDelivery: CoreChatDeliveryControl;
  legacyUsage?: LegacyUsageStore;
  projectionAudit?: ProjectionAuditStore;
  deliverRun?: (run: {
    id: string;
    conversationId: string;
    triggerMessageId: string;
    targetAgentRef: string;
    prompt: string;
    engine?: string | null;
    model?: string | null;
  }) => void;
  onRunEvent?: (run: ChatRun, event: ChatRunEvent) => void;
}

function err(status: number, error: string): RouteResult {
  return { status, body: { error } };
}

function userRef(cred: Credential): string {
  return (cred.ownerName || cred.botName).toLowerCase();
}

function visibleAgent(store: AgentStore, botName: string, cred: Credential): AgentRecord | null {
  const agent = store.getByName(botName);
  if (!agent) return null;
  if (cred.role === 'admin') return agent;
  if (agent.visible) return agent;
  if (cred.ownerName && agent.ownerName === cred.ownerName) return agent;
  if (cred.ownerName && agent.visibleToOwners.includes(cred.ownerName)) return agent;
  return null;
}

function ownedAgent(store: AgentStore, botName: string, cred: Credential): AgentRecord | null {
  const agent = store.getByName(botName);
  if (!agent) return null;
  if (cred.role === 'admin') return agent;
  if (agent.ownerCredentialId === cred.id) return agent;
  if (cred.ownerName && agent.ownerName && agent.ownerName === cred.ownerName) return agent;
  return null;
}

function targetAgentFromBody(body: Record<string, unknown>): string {
  const direct = typeof body.agent === 'string' ? body.agent : '';
  const named = typeof body.targetAgent === 'string' ? body.targetAgent : '';
  const to = Array.isArray(body.to) ? body.to : [];
  const firstAgent = to.find((item) => {
    if (typeof item === 'string') return item.trim();
    if (!item || typeof item !== 'object') return false;
    const obj = item as Record<string, unknown>;
    return obj.kind === 'agent' && typeof obj.ref === 'string' && obj.ref.trim();
  });
  if (direct.trim()) return direct.trim();
  if (named.trim()) return named.trim();
  if (typeof firstAgent === 'string') return firstAgent.trim();
  if (firstAgent && typeof firstAgent === 'object') return String((firstAgent as Record<string, unknown>).ref).trim();
  return '';
}

function withChatErrors(fn: () => RouteResult): RouteResult {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ChatNotFoundError) return err(404, 'conversation_not_found');
    if (e instanceof ChatForbiddenError) return err(403, 'chat_participant_required');
    const sc = (e as { statusCode?: number }).statusCode;
    if (typeof sc === 'number') return err(sc, (e as Error).message || 'error');
    throw e;
  }
}

function isRunEventKind(value: unknown): value is ChatRunEventKind {
  return (
    value === 'state' ||
    value === 'complete' ||
    value === 'question' ||
    value === 'file' ||
    value === 'log' ||
    value === 'error'
  );
}

function leaseAttempt(body: Record<string, unknown>): number | null {
  const value =
    typeof body.attempt !== 'undefined'
      ? body.attempt
      : body.lease && typeof body.lease === 'object'
        ? (body.lease as Record<string, unknown>).attempt
        : undefined;
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function publicPresentationOutcome(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const input = value as Record<string, unknown>;
  if (typeof input.active !== 'boolean') return undefined;
  const mode = input.mode === 'child-direct' || input.mode === 'origin-proxy' ? input.mode : undefined;
  if (!mode) return undefined;
  return {
    requested: input.requested === true,
    active: input.active,
    mode,
  };
}

function terminalPresentation(deps: BusRouteDeps, run: ChatRun): Record<string, unknown> | undefined {
  const events = deps.chat.listRunEvents(run.id);
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!;
    const terminal = publicPresentationOutcome(event.payload.presentation);
    if (terminal) return terminal;
    if (event.kind === 'log' && event.payload.kind === 'presentation_fallback') {
      return { requested: true, active: false, mode: 'origin-proxy' };
    }
  }
  return run.presentation ? { requested: true, active: true, mode: run.presentation.mode } : undefined;
}

function parseChildDirectPresentation(
  body: Record<string, unknown>,
  targetAgentRef: string,
  cred: Credential,
): { presentation?: ChatRunPresentation; error?: string } {
  const metadata =
    body.metadata && typeof body.metadata === 'object' ? (body.metadata as Record<string, unknown>) : null;
  const raw = metadata?.presentation;
  if (raw === undefined) return {};
  if (
    cred.role !== 'admin' ||
    cred.synthetic ||
    cred.authSource === 'web' ||
    metadata?.source !== 'agent-teams' ||
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw)
  ) {
    return { error: 'invalid_child_direct_presentation' };
  }
  const input = raw as Record<string, unknown>;
  const chatId = typeof input.chatId === 'string' ? input.chatId.trim() : '';
  const botName = typeof input.botName === 'string' ? input.botName.trim() : '';
  const teamName = typeof metadata.teamName === 'string' ? metadata.teamName.trim().slice(0, 160) : '';
  if (
    input.mode !== 'child-direct' ||
    !/^oc_[A-Za-z0-9_-]{3,240}$/.test(chatId) ||
    botName.toLowerCase() !== targetAgentRef.toLowerCase()
  ) {
    return { error: 'invalid_child_direct_presentation' };
  }
  return {
    presentation: {
      mode: 'child-direct',
      chatId,
      targetAgentRef,
      requestedBy: cred.botName,
      ...(teamName ? { teamName } : {}),
    },
  };
}

export function postMessage(
  deps: BusRouteDeps,
  body: Record<string, unknown>,
  cred: Credential,
  usageCategory: LegacyUsageCategory = 'user',
): RouteResult {
  const text = typeof body.text === 'string' ? body.text : typeof body.message === 'string' ? body.message : '';
  if (!text.trim()) return err(400, 'text_required');
  const targetAgent = targetAgentFromBody(body);
  if (!targetAgent) return err(400, 'target_agent_required');
  const agent = visibleAgent(deps.agents, targetAgent, cred);
  if (!agent) return err(404, 'agent_not_found');
  const delivery = body.delivery && typeof body.delivery === 'object' ? (body.delivery as Record<string, unknown>) : {};
  const mode = body.kind === 'ask' || delivery.mode === 'wait' ? 'wait' : 'async';
  const engine =
    body.engine === 'claude' || body.engine === 'kimi' || body.engine === 'codex' || body.engine === 'cursor'
      ? body.engine
      : undefined;
  const model = typeof body.model === 'string' ? body.model.trim() : undefined;
  const sender = userRef(cred);
  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
      ? body.idempotencyKey.trim().slice(0, 240)
      : undefined;
  const parsedPresentation = parseChildDirectPresentation(body, agent.botName, cred);
  if (parsedPresentation.error) return err(400, parsedPresentation.error);
  const presentation = parsedPresentation.presentation;
  const requestedRunId = typeof body.runId === 'string' ? body.runId.trim() : '';

  // A targeted input stays inside the existing active run. The message and
  // durable queue row are committed atomically; SSE is only a wake-up hint.
  if (requestedRunId) {
    if (text.trim().startsWith('/')) return err(400, 'run_input_slash_command_not_allowed');
    return withChatErrors(() => {
      const run = deps.chat.getRunForUser(requestedRunId, sender);
      if (run.targetAgentRef !== agent.botName) return err(409, 'run_target_mismatch');
      const queued = deps.chat.appendMessageAndQueueRunInput({
        runId: run.id,
        senderRef: sender,
        senderDisplayName: sender,
        content: text,
      });
      deps.events.publish({
        type: 'run.input',
        roomId: run.conversationId,
        agentRef: run.targetAgentRef,
        messageId: queued.message.id,
        runId: run.id,
        correlationId: run.id,
        payload: { attempt: queued.input.attempt },
      });
      return {
        status: 202,
        body: {
          ok: true,
          mode: 'run-input',
          roomId: run.conversationId,
          inputId: queued.input.inputId,
          messageId: queued.message.id,
          runId: run.id,
          correlationId: run.id,
          attempt: queued.input.attempt,
        },
      };
    });
  }

  return withChatErrors(() => {
    const room = deps.chat.findOrCreateAgentDm({
      userRef: sender,
      agentRef: agent.botName,
      agentDisplayName: agent.botName,
    });
    const existing = idempotencyKey ? deps.chat.getRunByIdempotency(sender, idempotencyKey) : null;
    if (existing) {
      if (existing.targetAgentRef !== agent.botName) return err(409, 'idempotency_key_target_mismatch');
      if (JSON.stringify(existing.presentation) !== JSON.stringify(presentation ?? null)) {
        return err(409, 'idempotency_key_presentation_mismatch');
      }
      return {
        status: 202,
        body: {
          ok: true,
          mode,
          roomId: existing.conversationId,
          messageId: existing.triggerMessageId,
          runId: existing.id,
          correlationId: existing.id,
          idempotentReplay: true,
        },
      };
    }
    const { message, run, idempotentReplay } = deps.chat.appendMessageAndCreateRun(
      {
        conversationId: room.id,
        kind: 'user',
        senderKind: 'user',
        senderRef: sender,
        senderDisplayName: sender,
        content: text,
        mentionedAgentRefs: [],
        runId: null,
      },
      {
        conversationId: room.id,
        targetAgentRef: agent.botName,
        engine,
        model,
        idempotencyOwner: idempotencyKey ? sender : undefined,
        idempotencyKey,
        presentation,
      },
    );
    if (idempotentReplay) {
      return {
        status: 202,
        body: {
          ok: true,
          mode,
          roomId: run.conversationId,
          messageId: message.id,
          runId: run.id,
          correlationId: run.id,
          idempotentReplay: true,
        },
      };
    }
    deps.events.publish({
      type: 'message.created',
      roomId: room.id,
      agentRef: agent.botName,
      messageId: message.id,
      runId: run.id,
      correlationId: run.id,
      payload: { mode },
    });
    deps.events.publish({
      type: 'run.available',
      roomId: room.id,
      agentRef: agent.botName,
      messageId: message.id,
      runId: run.id,
      correlationId: run.id,
      payload: { targetAgentRef: agent.botName },
    });
    deps.deliverRun?.({
      id: run.id,
      conversationId: room.id,
      triggerMessageId: message.id,
      targetAgentRef: run.targetAgentRef,
      prompt: text,
      engine: run.engine,
      model: run.model,
    });
    const metadata =
      body.metadata && typeof body.metadata === 'object' ? (body.metadata as Record<string, unknown>) : {};
    if (metadata.legacyCommand === 'agents talk') {
      deps.legacyUsage?.record('bus', 'agents_talk_bus_send', usageCategory);
    }
    return {
      status: 202,
      body: {
        ok: true,
        mode,
        roomId: room.id,
        messageId: message.id,
        runId: run.id,
        correlationId: run.id,
      },
    };
  });
}

function isCoreChatDeliveryMode(value: unknown): value is CoreChatDeliveryMode | 'default' {
  return value === 'bus-only' || value === 'inbox-fallback' || value === 'default';
}

export function getCoreChatDelivery(deps: BusRouteDeps, cred: Credential): RouteResult {
  if (cred.role !== 'admin') return err(403, 'admin_required');
  return {
    status: 200,
    body: {
      coreChatDelivery: deps.coreChatDelivery.diagnostics(),
      allowedModes: ['bus-only', 'inbox-fallback', 'default'],
    },
  };
}

export function setCoreChatDelivery(deps: BusRouteDeps, body: Record<string, unknown>, cred: Credential): RouteResult {
  if (cred.role !== 'admin') return err(403, 'admin_required');
  if (!isCoreChatDeliveryMode(body.mode)) return err(400, 'mode_required');
  try {
    return {
      status: 200,
      body: {
        coreChatDelivery: deps.coreChatDelivery.setOverride(body.mode),
      },
    };
  } catch (e) {
    const sc = (e as { statusCode?: number }).statusCode;
    if (typeof sc === 'number') return err(sc, (e as Error).message || 'error');
    throw e;
  }
}

export function getLegacyUsageSummary(deps: BusRouteDeps, query: URLSearchParams, cred: Credential): RouteResult {
  if (cred.role !== 'admin') return err(403, 'admin_required');
  if (!deps.legacyUsage) return err(503, 'legacy_usage_unavailable');
  const rawDays = query.get('days');
  const rawHours = query.get('hours');
  const parsedDays = rawDays ? Number.parseInt(rawDays, 10) : 14;
  const days = Number.isFinite(parsedDays) ? parsedDays : 14;
  const safeDays = Math.max(1, Math.min(366, Math.floor(days)));
  const parsedHours = rawHours ? Number.parseInt(rawHours, 10) : NaN;
  const useHours = rawHours !== null && Number.isFinite(parsedHours);
  const safeHours = useHours ? Math.max(1, Math.min(8784, Math.floor(parsedHours))) : null;
  const rows = safeHours ? deps.legacyUsage.summaryHours(safeHours) : deps.legacyUsage.summary(safeDays);
  const categoryRows = safeHours
    ? deps.legacyUsage.summaryHoursByCategory(safeHours)
    : deps.legacyUsage.summaryByCategory(safeDays);
  const totals: Record<string, number> = {};
  const byDay: Record<string, Record<string, number>> = {};
  const byHour: Record<string, Record<string, number>> = {};
  for (const row of rows) {
    totals[row.action] = (totals[row.action] ?? 0) + row.count;
    byDay[row.day] ??= {};
    byDay[row.day][row.action] = (byDay[row.day][row.action] ?? 0) + row.count;
    if (row.hour) {
      byHour[row.hour] ??= {};
      byHour[row.hour][row.action] = (byHour[row.hour][row.action] ?? 0) + row.count;
    }
  }
  const byCategory: Record<string, Record<string, number>> = {};
  const byDayCategory: Record<string, Record<string, Record<string, number>>> = {};
  const byHourCategory: Record<string, Record<string, Record<string, number>>> = {};
  for (const row of categoryRows) {
    byCategory[row.category] ??= {};
    byCategory[row.category][row.action] = (byCategory[row.category][row.action] ?? 0) + row.count;
    byDayCategory[row.day] ??= {};
    byDayCategory[row.day][row.category] ??= {};
    byDayCategory[row.day][row.category][row.action] =
      (byDayCategory[row.day][row.category][row.action] ?? 0) + row.count;
    if (row.hour) {
      byHourCategory[row.hour] ??= {};
      byHourCategory[row.hour][row.category] ??= {};
      byHourCategory[row.hour][row.category][row.action] =
        (byHourCategory[row.hour][row.category][row.action] ?? 0) + row.count;
    }
  }
  return {
    status: 200,
    body: {
      days: safeDays,
      hours: safeHours,
      rows,
      totals,
      byDay,
      byHour,
      categoryRows,
      byCategory,
      byDayCategory,
      byHourCategory,
      coreChatDelivery: deps.coreChatDelivery.diagnostics(),
      privacy: {
        aggregateOnly: true,
        noPromptBody: true,
        noToken: true,
        noCredentialId: true,
        noAgentIdentity: true,
        noChatId: true,
      },
    },
  };
}

export function createAgentTeamProjectionSnapshot(
  deps: BusRouteDeps,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  if (!deps.projectionAudit) return err(503, 'projection_audit_unavailable');
  const parsed = parseProjectionSnapshotInput(body);
  if ('error' in parsed) return err(400, parsed.error);
  const snapshot = deps.projectionAudit.createSnapshot(parsed.input, {
    credentialId: cred.id,
    owner: cred.ownerName || cred.botName,
    bot: cred.botName,
  });
  return { status: 201, body: publicProjectionSnapshot(snapshot) };
}

export function listAgentTeamProjectionSnapshots(
  deps: BusRouteDeps,
  query: URLSearchParams,
  cred: Credential,
): RouteResult {
  if (!deps.projectionAudit) return err(503, 'projection_audit_unavailable');
  const teamName = query.get('teamName')?.trim() || undefined;
  const limit = Number(query.get('limit') ?? 20);
  return {
    status: 200,
    body: {
      snapshots: deps.projectionAudit
        .listSnapshots({
          credentialId: cred.role === 'admin' ? undefined : cred.id,
          teamName,
          limit,
        })
        .map(publicProjectionSnapshot),
    },
  };
}

export function getAgentTeamProjectionSnapshot(deps: BusRouteDeps, snapshotId: string, cred: Credential): RouteResult {
  if (!deps.projectionAudit) return err(503, 'projection_audit_unavailable');
  const snapshot = deps.projectionAudit.getSnapshot(snapshotId);
  if (!snapshot) return err(404, 'projection_snapshot_not_found');
  if (cred.role !== 'admin' && snapshot.createdByCredentialId !== cred.id) {
    return err(404, 'projection_snapshot_not_found');
  }
  return { status: 200, body: publicProjectionSnapshot(snapshot) };
}

export async function waitForCorrelation(
  deps: BusRouteDeps,
  correlationId: string,
  query: URLSearchParams,
  cred: Credential,
): Promise<RouteResult> {
  const timeoutMs = clampTimeout(query.get('timeoutMs') || query.get('timeout'), 30_000);
  const deadline = Date.now() + timeoutMs;
  const sender = userRef(cred);
  let run: ChatRun | null = null;
  while (Date.now() <= deadline) {
    try {
      run = deps.chat.getRunForUser(correlationId, sender);
    } catch (e) {
      if (e instanceof ChatNotFoundError) return err(404, 'run_not_found');
      if (e instanceof ChatForbiddenError) return err(403, 'chat_participant_required');
      const sc = (e as { statusCode?: number }).statusCode;
      if (typeof sc === 'number') return err(sc, (e as Error).message || 'error');
      throw e;
    }
    if (run.status === 'completed' && run.finalMessageId) {
      const response = deps.chat.getMessageForUser(run.finalMessageId, sender);
      deps.events.publish({
        type: 'wait.completed',
        roomId: run.conversationId,
        agentRef: run.targetAgentRef,
        runId: run.id,
        correlationId,
        messageId: response.id,
      });
      return {
        status: 200,
        body: {
          status: 'completed',
          roomId: run.conversationId,
          runId: run.id,
          correlationId,
          response,
          presentation: terminalPresentation(deps, run),
        },
      };
    }
    if (run.status === 'failed' || run.status === 'canceled') {
      return {
        status: 200,
        body: {
          status: run.status,
          roomId: run.conversationId,
          runId: run.id,
          correlationId,
          error: run.error,
          presentation: terminalPresentation(deps, run),
        },
      };
    }
    await sleep(100);
  }
  deps.events.publish({
    type: 'wait.pending',
    roomId: run?.conversationId,
    agentRef: run?.targetAgentRef,
    runId: run?.id,
    correlationId,
  });
  return {
    status: 202,
    body: {
      status: 'pending',
      roomId: run?.conversationId,
      runId: run?.id || correlationId,
      correlationId,
      targetAgentRef: run?.targetAgentRef,
      runStatus: run?.status,
      createdAt: run?.createdAt,
      updatedAt: run?.updatedAt,
      lease: run
        ? {
            leasedUntil: run.leasedUntil,
            attempt: run.attempt,
            lastHeartbeatAt: run.lastHeartbeatAt,
          }
        : undefined,
    },
  };
}

export function leaseRuns(deps: BusRouteDeps, body: Record<string, unknown>, cred: Credential): RouteResult {
  const agentRef =
    typeof body.agent === 'string'
      ? body.agent.trim()
      : typeof body.agentRef === 'string'
        ? body.agentRef.trim()
        : cred.botName;
  if (!agentRef) return err(400, 'agent_required');
  const agent = ownedAgent(deps.agents, agentRef, cred);
  if (!agent) return err(404, 'agent_not_found');
  return withChatErrors(() => {
    const leaseResult = deps.chat.leaseRunsForAgent({
      agentRef: agent.botName,
      leaseHolder: cred.id,
      max: typeof body.max === 'number' ? body.max : Number(body.max ?? 1),
      leaseMs: typeof body.leaseMs === 'number' ? body.leaseMs : Number(body.leaseMs ?? 60_000),
      maxAttempts:
        typeof body.maxAttempts === 'number'
          ? body.maxAttempts
          : Number(body.maxAttempts ?? process.env.METABOT_BUS_MAX_ATTEMPTS ?? 5),
    });
    if (leaseResult.deadLettered > 0) {
      deps.events.publish({
        type: 'run.event',
        agentRef: agent.botName,
        payload: { kind: 'dead_letter.cleanup', deadLettered: leaseResult.deadLettered },
      });
    }
    for (const item of leaseResult.leased) {
      deps.events.publish({
        type: 'run.leased',
        roomId: item.run.conversationId,
        agentRef: item.run.targetAgentRef,
        messageId: item.run.triggerMessageId,
        runId: item.run.id,
        correlationId: item.run.id,
        payload: { leasedBy: cred.id, leasedUntil: item.run.leasedUntil, attempt: item.run.attempt },
      });
    }
    return {
      status: 200,
      body: {
        deadLettered: leaseResult.deadLettered,
        runs: leaseResult.leased.map((item) => ({
          runId: item.run.id,
          correlationId: item.run.id,
          roomId: item.run.conversationId,
          triggerMessageId: item.run.triggerMessageId,
          targetAgentRef: item.run.targetAgentRef,
          prompt: item.triggerMessage.content,
          engine: item.run.engine,
          model: item.run.model,
          presentation: item.run.presentation,
          eventSeqStart: deps.chat.nextRunEventSeq(item.run.id),
          lease: {
            leasedBy: item.run.leasedBy,
            leasedUntil: item.run.leasedUntil,
            attempt: item.run.attempt,
            lastHeartbeatAt: item.run.lastHeartbeatAt,
          },
        })),
      },
    };
  });
}

export function inspectAgentBacklog(
  deps: BusRouteDeps,
  agentRef: string,
  query: URLSearchParams,
  cred: Credential,
): RouteResult {
  const agent = ownedAgent(deps.agents, agentRef, cred);
  if (!agent) return err(404, 'agent_not_found');
  return withChatErrors(() => {
    const backlog = deps.chat.inspectRunBacklogForAgent({
      agentRef: agent.botName,
      limit: Number(query.get('limit') ?? 10),
    });
    return {
      status: 200,
      body: {
        agentRef: agent.botName,
        summary: backlog.summary,
        runs: backlog.runs.map((run) => ({
          runId: run.id,
          correlationId: run.id,
          roomId: run.conversationId,
          triggerMessageId: run.triggerMessageId,
          targetAgentRef: run.targetAgentRef,
          status: run.status,
          createdAt: run.createdAt,
          updatedAt: run.updatedAt,
          lease: {
            leasedBy: run.leasedBy,
            leasedUntil: run.leasedUntil,
            attempt: run.attempt,
            lastHeartbeatAt: run.lastHeartbeatAt,
          },
        })),
      },
    };
  });
}

export function heartbeatRun(
  deps: BusRouteDeps,
  runId: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const attempt = leaseAttempt(body);
  if (attempt === null) return err(400, 'lease_attempt_required');
  return withChatErrors(() => {
    const run = deps.chat.getRun(runId);
    if (!run) return err(404, 'run_not_found');
    const agent = ownedAgent(deps.agents, run.targetAgentRef, cred);
    if (!agent) return err(404, 'run_not_found');
    const next = deps.chat.heartbeatRunLease(
      runId,
      cred.id,
      attempt,
      typeof body.leaseMs === 'number' ? body.leaseMs : Number(body.leaseMs ?? 60_000),
    );
    deps.events.publish({
      type: 'run.heartbeat',
      roomId: next.conversationId,
      agentRef: next.targetAgentRef,
      messageId: next.triggerMessageId,
      runId: next.id,
      correlationId: next.id,
      payload: { leasedUntil: next.leasedUntil, lastHeartbeatAt: next.lastHeartbeatAt },
    });
    return { status: 200, body: { ok: true, run: next } };
  });
}

export function listRunInputs(
  deps: BusRouteDeps,
  runId: string,
  query: URLSearchParams,
  cred: Credential,
): RouteResult {
  const attempt = leaseAttempt({ attempt: query.get('attempt') ?? undefined });
  if (attempt === null) return err(400, 'lease_attempt_required');
  return withChatErrors(() => {
    const run = deps.chat.getRun(runId);
    if (!run) return err(404, 'run_not_found');
    const agent = ownedAgent(deps.agents, run.targetAgentRef, cred);
    if (!agent) return err(404, 'run_not_found');
    const inputs = deps.chat.listPendingRunInputsForLease({
      runId,
      leaseHolder: cred.id,
      attempt,
      limit: Number(query.get('limit') ?? 50),
    });
    return { status: 200, body: { runId, attempt, inputs } };
  });
}

function settleRunInput(
  deps: BusRouteDeps,
  runId: string,
  inputId: string,
  disposition: 'acked' | 'rejected',
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const attempt = leaseAttempt(body);
  if (attempt === null) return err(400, 'lease_attempt_required');
  return withChatErrors(() => {
    const run = deps.chat.getRun(runId);
    if (!run) return err(404, 'run_not_found');
    const agent = ownedAgent(deps.agents, run.targetAgentRef, cred);
    if (!agent) return err(404, 'run_not_found');
    const input = deps.chat.settleRunInputForLease({
      runId,
      inputId,
      leaseHolder: cred.id,
      attempt,
      disposition,
      reason: disposition === 'rejected' && typeof body.reason === 'string' ? body.reason : undefined,
    });
    return { status: 200, body: { ok: true, input } };
  });
}

export function ackRunInput(
  deps: BusRouteDeps,
  runId: string,
  inputId: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  return settleRunInput(deps, runId, inputId, 'acked', body, cred);
}

export function rejectRunInput(
  deps: BusRouteDeps,
  runId: string,
  inputId: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  return settleRunInput(deps, runId, inputId, 'rejected', body, cred);
}

export function postRunEvent(
  deps: BusRouteDeps,
  runId: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const seq = Number(body.seq);
  if (!Number.isInteger(seq) || seq < 0) return err(400, 'seq_required');
  const kind = body.kind;
  if (!isRunEventKind(kind)) return err(400, 'kind_required');
  const attempt = leaseAttempt(body);
  if (attempt === null) return err(400, 'lease_attempt_required');
  const payload = body.payload && typeof body.payload === 'object' ? (body.payload as Record<string, unknown>) : {};
  return withChatErrors(() => {
    const run = deps.chat.getRun(runId);
    if (!run) return err(404, 'run_not_found');
    const agent = ownedAgent(deps.agents, run.targetAgentRef, cred);
    if (!agent) return err(404, 'run_not_found');
    const event = deps.chat.appendRunEventForLease({ runId, seq, kind, payload }, cred.id, attempt);
    const next = deps.chat.getRun(runId);
    deps.events.publish({
      type: 'run.event',
      roomId: run.conversationId,
      agentRef: run.targetAgentRef,
      messageId: run.triggerMessageId,
      runId,
      correlationId: runId,
      payload: { event, status: next?.status },
    });
    if (next) deps.onRunEvent?.(next, event);
    return { status: 200, body: event };
  });
}

export function cancelRun(deps: BusRouteDeps, runId: string, cred: Credential): RouteResult {
  return withChatErrors(() => {
    const run = deps.chat.getRun(runId);
    if (!run) return err(404, 'run_not_found');
    const sender = userRef(cred);
    const agent = deps.agents.getByName(run.targetAgentRef);
    const canCancelAsAgent = !!agent && (cred.role === 'admin' || agent.ownerCredentialId === cred.id);
    if (!canCancelAsAgent) {
      deps.chat.getRunForUser(runId, sender);
    }
    const canceled = deps.chat.cancelRun(runId);
    if (canceled.status === 'canceled') {
      deps.events.publish({
        type: 'run.canceled',
        roomId: canceled.conversationId,
        agentRef: canceled.targetAgentRef,
        messageId: canceled.triggerMessageId,
        runId: canceled.id,
        correlationId: canceled.id,
        payload: { cancelRequestedAt: canceled.cancelRequestedAt },
      });
    }
    return { status: 200, body: { ok: true, run: canceled } };
  });
}

export function streamRoomEvents(
  deps: BusRouteDeps,
  roomId: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  cred: Credential,
): RouteResult | null {
  const sender = userRef(cred);
  const acl = withChatErrors(() => {
    deps.chat.getConversationForUser(roomId, sender);
    return { status: 200, body: { ok: true } };
  });
  if (acl.status !== 200) return acl;
  deps.events.subscribe(req, res, (event) => event.roomId === roomId);
  return null;
}

export function streamAgentEvents(
  deps: BusRouteDeps,
  agentRef: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
  cred: Credential,
): RouteResult | null {
  const agent = deps.agents.getByName(agentRef);
  if (!agent) return err(404, 'agent_not_found');
  if (cred.role !== 'admin' && agent.ownerCredentialId !== cred.id) {
    return err(404, 'agent_not_found');
  }
  deps.events.subscribe(req, res, (event) => event.agentRef === agentRef);
  return null;
}

function clampTimeout(raw: string | null, fallback: number): number {
  const parsed = raw ? Number.parseInt(raw, 10) : fallback;
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(parsed, 0), 30_000);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const SAFE_PROJECTION_FLAG_KEYS = new Set(['hastext', 'hasoutput', 'haserror']);
const UNSAFE_PROJECTION_KEY_PARTS = ['text', 'body', 'description', 'output', 'error', 'prompt', 'content'];

function parseProjectionSnapshotInput(
  body: Record<string, unknown>,
): { input: ProjectionAuditSnapshotInput } | { error: string } {
  if (body.source !== 'agent-teams') return { error: 'source_required' };
  const teamName = typeof body.teamName === 'string' ? body.teamName.trim() : '';
  if (!teamName) return { error: 'team_name_required' };
  const roomId = typeof body.roomId === 'string' ? body.roomId.trim() : '';
  if (!roomId || !roomId.startsWith('team:')) return { error: 'room_id_required' };
  if (body.mode !== 'snapshot') return { error: 'mode_required' };
  const readiness = body.readiness;
  if (!readiness || typeof readiness !== 'object' || Array.isArray(readiness)) {
    return { error: 'readiness_required' };
  }
  const records = body.records;
  if (!Array.isArray(records)) return { error: 'records_required' };
  if (records.length > 5_000) return { error: 'records_too_large' };
  const candidate = { readiness, records };
  if (containsUnsafeProjectionField(candidate)) return { error: 'unsafe_projection_payload' };
  return {
    input: {
      source: 'agent-teams',
      teamName,
      roomId,
      mode: 'snapshot',
      readiness: readiness as Record<string, unknown>,
      records: records as Array<Record<string, unknown>>,
    },
  };
}

function containsUnsafeProjectionField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((item) => containsUnsafeProjectionField(item));
  if (!value || typeof value !== 'object') return false;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const lower = key.toLowerCase();
    const compact = lower.replace(/[^a-z0-9]/g, '');
    const allowedFlag = SAFE_PROJECTION_FLAG_KEYS.has(compact);
    if (
      !allowedFlag &&
      (UNSAFE_PROJECTION_KEY_PARTS.some((part) => compact.includes(part)) ||
        compact.includes('token') ||
        compact.includes('credential') ||
        compact.includes('secret'))
    ) {
      return true;
    }
    if (containsUnsafeProjectionField(child)) return true;
  }
  return false;
}

function publicProjectionSnapshot<T extends { createdByCredentialId: string }>(
  snapshot: T,
): Omit<T, 'createdByCredentialId'> {
  const { createdByCredentialId: _createdByCredentialId, ...publicSnapshot } = snapshot;
  return publicSnapshot;
}
