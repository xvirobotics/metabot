import { afterEach, describe, expect, it } from 'vitest';
import { call, rawRequest, startTestServer, type ServerKit } from './helpers.js';

let kit: ServerKit | undefined;

afterEach(async () => {
  await kit?.cleanup();
  kit = undefined;
});

const ALICE = 'alice@xvirobotics.com';
const BOB = 'bob@xvirobotics.com';
const CAROL = 'carol@xvirobotics.com';

async function issueMember(
  k: ServerKit,
  botName: string,
  ownerName = botName,
): Promise<{
  token: string;
  credentialId: string;
}> {
  const res = await call(k.baseUrl, 'POST', '/admin/credentials/issue', k.adminToken, {
    botName,
    ownerName,
    role: 'member',
  });
  expect(res.status).toBe(201);
  return {
    token: res.body.token as string,
    credentialId: res.body.credential.id as string,
  };
}

function webJson(k: ServerKit, method: string, pathname: string, email: string, body?: unknown) {
  return rawRequest(
    k.port,
    method,
    pathname,
    {
      'X-Forwarded-Email': email,
      'Content-Type': 'application/json',
    },
    body === undefined ? undefined : JSON.stringify(body),
  );
}

async function registerVisibleAgent(k: ServerKit, botName = 'metabot', ownerName = BOB) {
  const owner = await issueMember(k, `${botName}-owner`, ownerName);
  k.handle.agentStore.register({
    botName,
    url: 'inbox:',
    visible: true,
    ownerCredentialId: owner.credentialId,
    ownerName,
  });
  return owner;
}

describe('bus routes', () => {
  it('validates required send payload fields', async () => {
    kit = await startTestServer('bus-validation');
    const sender = await issueMember(kit, 'alice-cli', ALICE);

    const missingText = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
    });
    expect(missingText.status).toBe(400);
    expect(missingText.body.error).toBe('text_required');

    const missingTarget = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      text: 'hello',
    });
    expect(missingTarget.status).toBe(400);
    expect(missingTarget.body.error).toBe('target_agent_required');
  });

  it('sends to a visible agent, stamps sender identity, and returns durable run correlation', async () => {
    kit = await startTestServer('bus-send-visible');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await issueMember(kit, 'metabot-owner', BOB);
    kit.handle.agentStore.register({
      botName: 'metabot',
      url: 'inbox:',
      visible: true,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });

    const res = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'hello bus',
      from: { kind: 'agent', ref: 'forged' },
    });

    expect(res.status).toBe(202);
    expect(res.body).toMatchObject({
      ok: true,
      mode: 'async',
      runId: expect.any(String),
      correlationId: expect.any(String),
    });
    expect(res.body.correlationId).toBe(res.body.runId);

    const messages = kit.handle.chatStore.listMessages(res.body.roomId as string, ALICE);
    expect(messages[0]).toMatchObject({
      content: 'hello bus',
      senderKind: 'user',
      senderRef: ALICE,
      runId: null,
    });
  });

  it('durably queues and acknowledges hard natural-language input without creating another run', async () => {
    kit = await startTestServer('bus-active-run-input');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');

    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: '/goal ship the site',
    });
    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      max: 1,
      leaseMs: 60_000,
    });
    expect(leased.status).toBe(200);
    const attempt = leased.body.runs[0].lease.attempt as number;

    const abort = new AbortController();
    const stream = await fetch(`${kit.baseUrl}/api/bus/agents/metabot/events`, {
      headers: { Authorization: `Bearer ${owner.token}`, Accept: 'text/event-stream' },
      signal: abort.signal,
    });
    const reader = stream.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toContain('event: ready');

    const input = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'stop the current approach and prioritize login instead',
      runId: sent.body.runId,
    });

    expect(input.status).toBe(202);
    expect(input.body).toMatchObject({
      ok: true,
      mode: 'run-input',
      roomId: sent.body.roomId,
      runId: sent.body.runId,
      correlationId: sent.body.runId,
      inputId: expect.any(String),
      messageId: expect.any(String),
      attempt,
    });
    const wake = new TextDecoder().decode((await reader.read()).value);
    abort.abort();
    expect(wake).toContain('event: run.input');
    expect(wake).toContain(`"attempt":${attempt}`);
    expect(wake).not.toContain('stop the current approach');
    expect(wake).not.toContain(ALICE);

    const pending = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/runs/${sent.body.runId}/inputs?attempt=${attempt}`,
      owner.token,
    );
    expect(pending.status).toBe(200);
    expect(pending.body).toMatchObject({
      runId: sent.body.runId,
      attempt,
      inputs: [
        {
          inputId: input.body.inputId,
          messageId: input.body.messageId,
          runId: sent.body.runId,
          senderRef: ALICE,
          text: 'stop the current approach and prioritize login instead',
          status: 'pending',
          attempt,
        },
      ],
    });
    const acked = await call(
      kit.baseUrl,
      'POST',
      `/api/bus/runs/${sent.body.runId}/inputs/${input.body.inputId}/ack`,
      owner.token,
      { attempt },
    );
    expect(acked.status).toBe(200);
    expect(acked.body.input).toMatchObject({
      inputId: input.body.inputId,
      status: 'acked',
      attempt,
    });
    const drained = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/runs/${sent.body.runId}/inputs?attempt=${attempt}`,
      owner.token,
    );
    expect(drained.body.inputs).toEqual([]);
    expect(kit.handle.chatStore.listRuns(sent.body.roomId as string, ALICE)).toHaveLength(1);
    const messages = kit.handle.chatStore.listMessages(sent.body.roomId as string, ALICE);
    expect(messages).toHaveLength(2);
    expect(messages[1]).toMatchObject({
      content: 'stop the current approach and prioritize login instead',
      senderRef: ALICE,
      runId: sent.body.runId,
    });
  });

  it('rejects targeted input for the wrong, queued, or terminal run', async () => {
    kit = await startTestServer('bus-run-input-guards');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    await registerVisibleAgent(kit, 'goku', CAROL);
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: '/goal guarded work',
    });

    const queued = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'too early',
      runId: sent.body.runId,
    });
    expect(queued.status).toBe(409);
    expect(queued.body.error).toBe('run_not_active');

    await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      max: 1,
      leaseMs: 60_000,
    });
    const slash = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: '/stop',
      runId: sent.body.runId,
    });
    expect(slash.status).toBe(400);
    expect(slash.body.error).toBe('run_input_slash_command_not_allowed');
    const mismatch = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'goku',
      text: 'wrong target',
      runId: sent.body.runId,
    });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error).toBe('run_target_mismatch');

    const pending = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'retain this input for terminal audit',
      runId: sent.body.runId,
    });
    expect(pending.status).toBe(202);
    await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/cancel`, sender.token);
    expect(kit.handle.chatStore.getRunInput(pending.body.inputId as string)).toMatchObject({
      status: 'rejected',
      reason: 'run_terminal:canceled',
      runId: sent.body.runId,
      messageId: pending.body.messageId,
    });
    const terminal = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'too late',
      runId: sent.body.runId,
    });
    expect(terminal.status).toBe(409);
    expect(terminal.body.error).toBe('run_terminal');
  });

  it('persists a validated child-direct presentation contract through the run lease', async () => {
    kit = await startTestServer('bus-child-direct-presentation');
    const owner = await issueMember(kit, 'goku-owner', BOB);
    kit.handle.agentStore.register({
      botName: 'goku',
      url: 'inbox:',
      visible: true,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });

    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', kit.adminToken, {
      agent: 'goku',
      text: 'work in the original group',
      metadata: {
        source: 'agent-teams',
        teamName: 'demo',
        presentation: { mode: 'child-direct', chatId: 'oc_group123', botName: 'goku' },
      },
    });
    expect(sent.status).toBe(202);
    expect(kit.handle.chatStore.getRun(sent.body.runId as string)?.presentation).toEqual({
      mode: 'child-direct',
      chatId: 'oc_group123',
      targetAgentRef: 'goku',
      requestedBy: expect.any(String),
      teamName: 'demo',
    });

    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'goku',
      max: 1,
      leaseMs: 60_000,
    });
    expect(leased.status).toBe(200);
    expect(leased.body.runs[0]).toMatchObject({
      runId: sent.body.runId,
      targetAgentRef: 'goku',
      presentation: {
        mode: 'child-direct',
        chatId: 'oc_group123',
        targetAgentRef: 'goku',
        requestedBy: expect.any(String),
        teamName: 'demo',
      },
    });

    const attempt = leased.body.runs[0].lease.attempt as number;
    const completed = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/events`, owner.token, {
      seq: leased.body.runs[0].eventSeqStart,
      kind: 'complete',
      attempt,
      payload: {
        content: 'child done',
        presentation: { requested: true, active: true, mode: 'child-direct' },
      },
    });
    expect(completed.status).toBe(200);
    const waited = await call(kit.baseUrl, 'GET', `/api/bus/wait/${sent.body.runId}?timeoutMs=1`, kit.adminToken);
    expect(waited.body.presentation).toEqual({ requested: true, active: true, mode: 'child-direct' });
  });

  it('rejects child-direct presentation attempts that do not bind the requested target bot', async () => {
    kit = await startTestServer('bus-child-direct-presentation-spoof', { uiAllowedEmails: ['@xvirobotics.com'] });
    const sender = await issueMember(kit, 'origin-bridge', ALICE);
    await registerVisibleAgent(kit, 'goku');

    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'goku',
      text: 'spoof target',
      metadata: {
        source: 'agent-teams',
        teamName: 'demo',
        presentation: { mode: 'child-direct', chatId: 'oc_group123', botName: 'trunks' },
      },
    });
    expect(sent.status).toBe(400);
    expect(sent.body.error).toBe('invalid_child_direct_presentation');

    const memberAttempt = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'goku',
      text: 'member presentation attempt',
      metadata: {
        source: 'agent-teams',
        teamName: 'demo',
        presentation: { mode: 'child-direct', chatId: 'oc_group123', botName: 'goku' },
      },
    });
    expect(memberAttempt.status).toBe(400);
    expect(memberAttempt.body.error).toBe('invalid_child_direct_presentation');

    const webAttempt = await webJson(kit, 'POST', '/api/bus/messages', ALICE, {
      agent: 'goku',
      text: 'browser presentation attempt',
      metadata: {
        source: 'agent-teams',
        teamName: 'demo',
        presentation: { mode: 'child-direct', chatId: 'oc_group123', botName: 'goku' },
      },
    });
    expect(webAttempt.status).toBe(400);
    expect(JSON.parse(webAttempt.body).error).toBe('invalid_child_direct_presentation');
  });

  it('preserves a child presentation fallback outcome through cancel without SSE replay', async () => {
    kit = await startTestServer('bus-child-direct-fallback-cancel');
    const owner = await issueMember(kit, 'goku-owner', BOB);
    kit.handle.agentStore.register({
      botName: 'goku',
      url: 'inbox:',
      visible: true,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', kit.adminToken, {
      agent: 'goku',
      text: 'fallback then cancel',
      metadata: {
        source: 'agent-teams',
        teamName: 'demo',
        presentation: { mode: 'child-direct', chatId: 'oc_group123', botName: 'goku' },
      },
    });
    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'goku',
      leaseMs: 60_000,
    });
    const fallback = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/events`, owner.token, {
      seq: leased.body.runs[0].eventSeqStart,
      kind: 'log',
      attempt: leased.body.runs[0].lease.attempt,
      payload: { kind: 'presentation_fallback', reason: 'child_card_delivery_failed' },
    });
    expect(fallback.status).toBe(200);
    const canceled = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/cancel`, kit.adminToken);
    expect(canceled.body.run.status).toBe('canceled');
    const waited = await call(kit.baseUrl, 'GET', `/api/bus/wait/${sent.body.runId}?timeoutMs=1`, kit.adminToken);
    expect(waited.body).toMatchObject({
      status: 'canceled',
      presentation: { requested: true, active: false, mode: 'origin-proxy' },
    });
  });

  it('deduplicates repeated bus POSTs by sender-scoped idempotency key', async () => {
    kit = await startTestServer('bus-idempotency');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    await registerVisibleAgent(kit, 'metabot');
    const body = {
      agent: 'metabot',
      text: 'execute exactly once',
      idempotencyKey: 'agent-team:infra:run-1',
    };

    const first = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, body);
    const replay = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, body);

    expect(first.status).toBe(202);
    expect(replay.status).toBe(202);
    expect(replay.body).toMatchObject({
      idempotentReplay: true,
      runId: first.body.runId,
      messageId: first.body.messageId,
      roomId: first.body.roomId,
    });
    expect(kit.handle.chatStore.listRuns(first.body.roomId as string, ALICE)).toHaveLength(1);
    expect(kit.handle.chatStore.listMessages(first.body.roomId as string, ALICE)).toHaveLength(1);
  });

  it('records aggregate-only legacy agents talk bus usage for cleanup evidence', async () => {
    const previousDelivery = process.env.METABOT_CORE_CHAT_DELIVERY;
    delete process.env.METABOT_CORE_CHAT_DELIVERY;
    try {
      kit = await startTestServer('bus-legacy-usage');
      const sender = await issueMember(kit, 'alice-cli', ALICE);
      await registerVisibleAgent(kit, 'metabot');

      const sent = await rawRequest(
        kit.port,
        'POST',
        '/api/bus/messages',
        {
          Authorization: `Bearer ${sender.token}`,
          'Content-Type': 'application/json',
          'X-Metabot-Legacy-Usage-Category': 'smoke',
        },
        JSON.stringify({
          agent: 'metabot',
          text: 'secret agents talk prompt',
          metadata: {
            legacyCommand: 'agents talk',
            chatId: 'secret-chat-id',
          },
        }),
      );
      expect(sent.status).toBe(202);

      const denied = await call(kit.baseUrl, 'GET', '/api/bus/legacy-usage/summary?days=14', sender.token);
      expect(denied.status).toBe(403);
      expect(denied.body.error).toBe('admin_required');

      const summary = await call(kit.baseUrl, 'GET', '/api/bus/legacy-usage/summary?days=14', kit.adminToken);
      expect(summary.status).toBe(200);
      expect(summary.body.totals.agents_talk_bus_send).toBe(1);
      expect(summary.body.totals.core_chat_inbox_enqueue).toBe(1);
      expect(summary.body.byCategory.user.agents_talk_bus_send).toBe(1);
      expect(summary.body.byCategory.system.core_chat_inbox_enqueue).toBe(1);
      expect(summary.body.byCategory.smoke).toBeUndefined();
      expect(summary.body.coreChatDelivery).toMatchObject({
        mode: 'inbox-fallback',
        source: 'default',
        envConfigured: false,
        envRecognized: true,
        overrideConfigured: false,
        overrideRecognized: true,
      });
      expect(summary.body.privacy).toMatchObject({
        aggregateOnly: true,
        noPromptBody: true,
        noToken: true,
        noCredentialId: true,
        noAgentIdentity: true,
        noChatId: true,
      });
      const serialized = JSON.stringify(summary.body);
      expect(serialized).not.toContain('secret agents talk prompt');
      expect(serialized).not.toContain('secret-chat-id');
      expect(serialized).not.toContain('metabot');
      expect(serialized).not.toContain(ALICE);

      const hourly = await call(kit.baseUrl, 'GET', '/api/bus/legacy-usage/summary?hours=1', kit.adminToken);
      expect(hourly.status).toBe(200);
      expect(hourly.body.hours).toBe(1);
      expect(hourly.body.totals.agents_talk_bus_send).toBe(1);
      expect(hourly.body.totals.core_chat_inbox_enqueue).toBe(1);
      expect(Object.values(hourly.body.byHour ?? {})).toContainEqual(
        expect.objectContaining({
          agents_talk_bus_send: 1,
          core_chat_inbox_enqueue: 1,
        }),
      );
      expect(Object.values(hourly.body.byHourCategory ?? {})).toContainEqual(
        expect.objectContaining({
          user: expect.objectContaining({ agents_talk_bus_send: 1 }),
          system: expect.objectContaining({ core_chat_inbox_enqueue: 1 }),
        }),
      );
      expect(JSON.stringify(hourly.body)).not.toContain('secret agents talk prompt');
    } finally {
      if (previousDelivery === undefined) {
        delete process.env.METABOT_CORE_CHAT_DELIVERY;
      } else {
        process.env.METABOT_CORE_CHAT_DELIVERY = previousDelivery;
      }
    }
  });

  it('does not leak hidden agents to non-owners', async () => {
    kit = await startTestServer('bus-hidden');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await issueMember(kit, 'hidden-owner', BOB);
    kit.handle.agentStore.register({
      botName: 'hiddenbot',
      url: 'inbox:',
      visible: false,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });

    const res = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'hiddenbot',
      text: 'hello?',
    });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('agent_not_found');
  });

  it('allows web identity send but stamps the SSO user, not request body spoofing', async () => {
    kit = await startTestServer('bus-web-send', { uiAllowedEmails: ['@xvirobotics.com'] });
    const owner = await issueMember(kit, 'metabot-owner', BOB);
    kit.handle.agentStore.register({
      botName: 'metabot',
      url: 'inbox:',
      visible: true,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });

    const sent = await webJson(kit, 'POST', '/api/bus/messages', ALICE, {
      agent: 'metabot',
      text: 'from web',
      from: { kind: 'agent', ref: 'forged' },
    });
    expect(sent.status).toBe(202);
    const body = JSON.parse(sent.body);
    const messages = await webJson(kit, 'GET', `/api/chat/conversations/${body.roomId}/messages`, ALICE);
    expect(messages.status).toBe(200);
    expect(JSON.parse(messages.body).messages[0].senderRef).toBe(ALICE);
  });

  it('wait returns pending on timeout without deleting the queued run', async () => {
    kit = await startTestServer('bus-wait-pending');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await issueMember(kit, 'metabot-owner', BOB);
    kit.handle.agentStore.register({
      botName: 'metabot',
      url: 'inbox:',
      visible: true,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      kind: 'ask',
      agent: 'metabot',
      text: 'slow answer',
      delivery: { mode: 'wait' },
    });
    expect(sent.status).toBe(202);

    const waited = await call(kit.baseUrl, 'GET', `/api/bus/wait/${sent.body.correlationId}?timeoutMs=1`, sender.token);
    expect(waited.status).toBe(202);
    expect(waited.body).toMatchObject({
      status: 'pending',
      roomId: sent.body.roomId,
      runId: sent.body.runId,
      targetAgentRef: 'metabot',
      runStatus: 'queued',
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      lease: {
        leasedUntil: null,
        attempt: 0,
        lastHeartbeatAt: null,
      },
    });
    expect(JSON.stringify(waited.body)).not.toContain('leasedBy');

    expect(kit.handle.chatStore.getRun(sent.body.runId as string)).toMatchObject({
      id: sent.body.runId,
      status: 'queued',
    });
  });

  it('wait returns the completed response after a run event callback', async () => {
    kit = await startTestServer('bus-wait-success');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await issueMember(kit, 'metabot-owner', BOB);
    kit.handle.agentStore.register({
      botName: 'metabot',
      url: 'inbox:',
      visible: true,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      kind: 'ask',
      agent: 'metabot',
      text: 'answer me',
      delivery: { mode: 'wait' },
    });
    expect(sent.status).toBe(202);

    const complete = await call(kit.baseUrl, 'POST', `/api/chat/runs/${sent.body.runId}/events`, owner.token, {
      seq: 1,
      kind: 'complete',
      payload: { content: 'done' },
    });
    expect(complete.status).toBe(200);

    const waited = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/wait/${sent.body.correlationId}?timeoutMs=100`,
      sender.token,
    );
    expect(waited.status).toBe(200);
    expect(waited.body.status).toBe('completed');
    expect(waited.body.response).toMatchObject({
      senderKind: 'agent',
      senderRef: 'metabot',
      content: 'done',
    });
  });

  it('does not expose hidden, visible foreign, or nonexistent agent stream targets to non-owners', async () => {
    kit = await startTestServer('bus-agent-stream-oracle');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await issueMember(kit, 'metabot-owner', BOB);
    kit.handle.agentStore.register({
      botName: 'hiddenbot',
      url: 'inbox:',
      visible: false,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });
    kit.handle.agentStore.register({
      botName: 'publicbot',
      url: 'inbox:',
      visible: true,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });

    for (const botName of ['hiddenbot', 'publicbot', 'missingbot']) {
      const res = await fetch(`${kit.baseUrl}/api/bus/agents/${botName}/events`, {
        headers: { Authorization: `Bearer ${sender.token}` },
      });
      expect(res.status, botName).toBe(404);
      expect(await res.json()).toMatchObject({ error: 'agent_not_found' });
    }
  });

  it('allows the owning credential to open an agent event stream', async () => {
    kit = await startTestServer('bus-agent-stream-owner');
    const owner = await issueMember(kit, 'metabot-owner', BOB);
    kit.handle.agentStore.register({
      botName: 'metabot',
      url: 'inbox:',
      visible: false,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });

    const abort = new AbortController();
    const res = await fetch(`${kit.baseUrl}/api/bus/agents/metabot/events`, {
      headers: { Authorization: `Bearer ${owner.token}`, Accept: 'text/event-stream' },
      signal: abort.signal,
    });
    expect(res.status).toBe(200);
    const reader = res.body?.getReader();
    expect(reader).toBeTruthy();
    const first = await reader!.read();
    abort.abort();
    expect(new TextDecoder().decode(first.value)).toContain('event: ready');
  });

  it('leases queued runs to the owning agent credential', async () => {
    kit = await startTestServer('bus-lease-run');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'lease me',
    });
    expect(sent.status).toBe(202);

    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 5_000,
    });
    expect(leased.status).toBe(200);
    expect(leased.body.runs).toHaveLength(1);
    expect(leased.body.runs[0]).toMatchObject({
      runId: sent.body.runId,
      correlationId: sent.body.correlationId,
      roomId: sent.body.roomId,
      targetAgentRef: 'metabot',
      prompt: 'lease me',
      lease: {
        leasedBy: owner.credentialId,
        attempt: 1,
      },
    });
    expect(kit.handle.chatStore.getRun(sent.body.runId as string)).toMatchObject({
      status: 'running',
      leasedBy: owner.credentialId,
      attempt: 1,
    });
  });

  it('leases queued runs to another credential owned by the same user', async () => {
    kit = await startTestServer('bus-lease-run-same-owner');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    await registerVisibleAgent(kit, 'metabot', BOB);
    const otherMachine = await issueMember(kit, 'bob-other-machine', BOB);
    const crossOwner = await issueMember(kit, 'carol-machine', CAROL);
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'lease across machines',
    });
    expect(sent.status).toBe(202);

    const denied = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', crossOwner.token, {
      agent: 'metabot',
    });
    expect(denied.status).toBe(404);
    expect(denied.body.error).toBe('agent_not_found');

    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', otherMachine.token, {
      agent: 'metabot',
      leaseMs: 5_000,
    });
    expect(leased.status).toBe(200);
    expect(leased.body.runs).toHaveLength(1);
    expect(leased.body.runs[0]).toMatchObject({
      runId: sent.body.runId,
      targetAgentRef: 'metabot',
      prompt: 'lease across machines',
      lease: { leasedBy: otherMachine.credentialId, attempt: 1 },
    });
  });

  it('can leave core chat runs on the bus without legacy inbox enqueue when bus-only delivery is enabled', async () => {
    const previousDelivery = process.env.METABOT_CORE_CHAT_DELIVERY;
    process.env.METABOT_CORE_CHAT_DELIVERY = 'bus-only';
    try {
      kit = await startTestServer('bus-only-delivery');
      const sender = await issueMember(kit, 'alice-cli', ALICE);
      const owner = await registerVisibleAgent(kit, 'metabot');

      const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
        agent: 'metabot',
        text: 'lease through bus only',
      });
      expect(sent.status).toBe(202);

      expect(kit.handle.inboxStore.count('metabot')).toBe(0);

      const summary = await call(kit.baseUrl, 'GET', '/api/bus/legacy-usage/summary?days=14', kit.adminToken);
      expect(summary.status).toBe(200);
      expect(summary.body.totals.core_chat_inbox_enqueue).toBeUndefined();
      expect(summary.body.coreChatDelivery).toMatchObject({
        mode: 'bus-only',
        source: 'env',
        envConfigured: true,
        envRecognized: true,
        overrideConfigured: false,
        overrideRecognized: true,
      });

      const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
        agent: 'metabot',
        leaseMs: 5_000,
      });
      expect(leased.status).toBe(200);
      expect(leased.body.runs).toHaveLength(1);
      expect(leased.body.runs[0]).toMatchObject({
        runId: sent.body.runId,
        correlationId: sent.body.correlationId,
        targetAgentRef: 'metabot',
        prompt: 'lease through bus only',
      });
    } finally {
      if (previousDelivery === undefined) {
        delete process.env.METABOT_CORE_CHAT_DELIVERY;
      } else {
        process.env.METABOT_CORE_CHAT_DELIVERY = previousDelivery;
      }
    }
  });

  it('allows admins to control central core chat delivery override without exposing env values', async () => {
    const previousDelivery = process.env.METABOT_CORE_CHAT_DELIVERY;
    delete process.env.METABOT_CORE_CHAT_DELIVERY;
    try {
      kit = await startTestServer('bus-delivery-control');
      const sender = await issueMember(kit, 'alice-cli', ALICE);
      const owner = await registerVisibleAgent(kit, 'metabot');

      const deniedGet = await call(kit.baseUrl, 'GET', '/api/bus/core-chat-delivery', sender.token);
      expect(deniedGet.status).toBe(403);
      expect(deniedGet.body.error).toBe('admin_required');

      const deniedPost = await call(kit.baseUrl, 'POST', '/api/bus/core-chat-delivery', sender.token, {
        mode: 'bus-only',
      });
      expect(deniedPost.status).toBe(403);
      expect(deniedPost.body.error).toBe('admin_required');

      const invalid = await call(kit.baseUrl, 'POST', '/api/bus/core-chat-delivery', kit.adminToken, {
        mode: 'relay-everything',
      });
      expect(invalid.status).toBe(400);
      expect(invalid.body.error).toBe('mode_required');

      const initial = await call(kit.baseUrl, 'GET', '/api/bus/core-chat-delivery', kit.adminToken);
      expect(initial.status).toBe(200);
      expect(initial.body).toMatchObject({
        coreChatDelivery: {
          mode: 'inbox-fallback',
          source: 'default',
          envConfigured: false,
          envRecognized: true,
          overrideConfigured: false,
          overrideRecognized: true,
        },
        allowedModes: ['bus-only', 'inbox-fallback', 'default'],
      });

      const enabled = await call(kit.baseUrl, 'POST', '/api/bus/core-chat-delivery', kit.adminToken, {
        mode: 'bus-only',
      });
      expect(enabled.status).toBe(200);
      expect(enabled.body.coreChatDelivery).toMatchObject({
        mode: 'bus-only',
        source: 'override',
        envConfigured: false,
        envRecognized: true,
        overrideConfigured: true,
        overrideRecognized: true,
      });

      const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
        agent: 'metabot',
        text: 'lease through central override',
      });
      expect(sent.status).toBe(202);
      expect(kit.handle.inboxStore.count('metabot')).toBe(0);

      const summary = await call(kit.baseUrl, 'GET', '/api/bus/legacy-usage/summary?days=14', kit.adminToken);
      expect(summary.status).toBe(200);
      expect(summary.body.totals.core_chat_inbox_enqueue).toBeUndefined();
      expect(summary.body.coreChatDelivery).toMatchObject({
        mode: 'bus-only',
        source: 'override',
        envConfigured: false,
        envRecognized: true,
        overrideConfigured: true,
        overrideRecognized: true,
      });
      const serialized = JSON.stringify(summary.body);
      expect(serialized).not.toContain('METABOT_CORE_CHAT_DELIVERY');
      expect(serialized).not.toContain('lease through central override');

      const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
        agent: 'metabot',
        leaseMs: 5_000,
      });
      expect(leased.status).toBe(200);
      expect(leased.body.runs).toHaveLength(1);
      expect(leased.body.runs[0]).toMatchObject({
        runId: sent.body.runId,
        prompt: 'lease through central override',
      });

      const cleared = await call(kit.baseUrl, 'POST', '/api/bus/core-chat-delivery', kit.adminToken, {
        mode: 'default',
      });
      expect(cleared.status).toBe(200);
      expect(cleared.body.coreChatDelivery).toMatchObject({
        mode: 'inbox-fallback',
        source: 'default',
        overrideConfigured: false,
      });

      const fallback = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
        agent: 'metabot',
        text: 'fallback enqueue',
      });
      expect(fallback.status).toBe(202);
      expect(kit.handle.inboxStore.count('metabot')).toBe(1);
    } finally {
      if (previousDelivery === undefined) {
        delete process.env.METABOT_CORE_CHAT_DELIVERY;
      } else {
        process.env.METABOT_CORE_CHAT_DELIVERY = previousDelivery;
      }
    }
  });

  it('keeps explicit env core chat delivery mode higher priority than admin override', async () => {
    const previousDelivery = process.env.METABOT_CORE_CHAT_DELIVERY;
    process.env.METABOT_CORE_CHAT_DELIVERY = 'bus-only';
    try {
      kit = await startTestServer('bus-delivery-env-priority');
      const fallbackOverride = await call(kit.baseUrl, 'POST', '/api/bus/core-chat-delivery', kit.adminToken, {
        mode: 'inbox-fallback',
      });
      expect(fallbackOverride.status).toBe(200);
      expect(fallbackOverride.body.coreChatDelivery).toMatchObject({
        mode: 'bus-only',
        source: 'env',
        envConfigured: true,
        envRecognized: true,
        overrideConfigured: true,
        overrideRecognized: true,
      });

      const summary = await call(kit.baseUrl, 'GET', '/api/bus/legacy-usage/summary?days=14', kit.adminToken);
      expect(summary.status).toBe(200);
      expect(summary.body.coreChatDelivery).toMatchObject({
        mode: 'bus-only',
        source: 'env',
        envConfigured: true,
        envRecognized: true,
        overrideConfigured: true,
        overrideRecognized: true,
      });
    } finally {
      if (previousDelivery === undefined) {
        delete process.env.METABOT_CORE_CHAT_DELIVERY;
      } else {
        process.env.METABOT_CORE_CHAT_DELIVERY = previousDelivery;
      }
    }
  });

  it('reports owned-agent backlog without leasing or exposing prompt content', async () => {
    kit = await startTestServer('bus-backlog');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const stranger = await issueMember(kit, 'carol-cli', CAROL);
    const queued = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'queued secret prompt',
    });
    expect(queued.status).toBe(202);
    const running = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'running secret prompt',
    });
    expect(running.status).toBe(202);
    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      max: 1,
      leaseMs: 5_000,
    });
    expect(leased.status).toBe(200);

    const denied = await call(kit.baseUrl, 'GET', '/api/bus/agents/metabot/backlog', stranger.token);
    expect(denied.status).toBe(404);
    expect(denied.body.error).toBe('agent_not_found');

    const before = kit.handle.chatStore.getRun(running.body.runId as string);
    const backlog = await call(kit.baseUrl, 'GET', '/api/bus/agents/metabot/backlog?limit=10', owner.token);
    const after = kit.handle.chatStore.getRun(running.body.runId as string);
    expect(backlog.status).toBe(200);
    expect(backlog.body).toMatchObject({
      agentRef: 'metabot',
      summary: {
        queued: 1,
        running: 1,
        expiredLeases: 0,
        deadLettered: 0,
        oldestCreatedAt: expect.any(String),
      },
    });
    expect(backlog.body.runs).toHaveLength(2);
    expect(backlog.body.runs.map((run: { runId: string }) => run.runId)).toContain(queued.body.runId);
    expect(backlog.body.runs.map((run: { runId: string }) => run.runId)).toContain(running.body.runId);
    expect(JSON.stringify(backlog.body)).not.toContain('secret prompt');
    expect(after).toMatchObject({
      id: before?.id,
      status: before?.status,
      attempt: before?.attempt,
      leasedBy: before?.leasedBy,
      leasedUntil: before?.leasedUntil,
    });

    const badLimit = await call(kit.baseUrl, 'GET', '/api/bus/agents/metabot/backlog?limit=bad', owner.token);
    expect(badLimit.status).toBe(200);
    expect(badLimit.body.summary).toMatchObject({ queued: 1, running: 1 });
  });

  it('keeps hidden-agent backlog private to owners and admins', async () => {
    kit = await startTestServer('bus-backlog-hidden-admin');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await issueMember(kit, 'hidden-owner', BOB);
    const stranger = await issueMember(kit, 'carol-cli', CAROL);
    kit.handle.agentStore.register({
      botName: 'hiddenbot',
      url: 'inbox:',
      visible: false,
      ownerCredentialId: owner.credentialId,
      ownerName: BOB,
    });
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', owner.token, {
      agent: 'hiddenbot',
      text: 'owner queued hidden run',
    });
    expect(sent.status).toBe(202);

    const senderDenied = await call(kit.baseUrl, 'GET', '/api/bus/agents/hiddenbot/backlog', sender.token);
    expect(senderDenied.status).toBe(404);
    expect(senderDenied.body.error).toBe('agent_not_found');

    const strangerDenied = await call(kit.baseUrl, 'GET', '/api/bus/agents/hiddenbot/backlog', stranger.token);
    expect(strangerDenied.status).toBe(404);
    expect(strangerDenied.body.error).toBe('agent_not_found');

    const ownerBacklog = await call(kit.baseUrl, 'GET', '/api/bus/agents/hiddenbot/backlog', owner.token);
    expect(ownerBacklog.status).toBe(200);
    expect(ownerBacklog.body).toMatchObject({
      agentRef: 'hiddenbot',
      summary: { queued: 1, running: 0, deadLettered: 0 },
    });
    expect(JSON.stringify(ownerBacklog.body)).not.toContain('owner queued hidden run');

    const adminBacklog = await call(kit.baseUrl, 'GET', '/api/bus/agents/hiddenbot/backlog', kit.adminToken);
    expect(adminBacklog.status).toBe(200);
    expect(adminBacklog.body).toMatchObject({
      agentRef: 'hiddenbot',
      summary: { queued: 1, running: 0, deadLettered: 0 },
    });
  });

  it('does not let non-owner credentials lease or heartbeat another agent run', async () => {
    kit = await startTestServer('bus-lease-acl');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const stranger = await issueMember(kit, 'carol-cli', CAROL);
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'owner only',
    });
    expect(sent.status).toBe(202);

    const deniedLease = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', stranger.token, {
      agent: 'metabot',
    });
    expect(deniedLease.status).toBe(404);
    expect(deniedLease.body.error).toBe('agent_not_found');

    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, { agent: 'metabot' });
    expect(leased.status).toBe(200);
    const attempt = leased.body.runs[0].lease.attempt as number;
    const deniedHeartbeat = await call(
      kit.baseUrl,
      'POST',
      `/api/bus/runs/${sent.body.runId}/heartbeat`,
      stranger.token,
      { attempt, leaseMs: 5_000 },
    );
    expect(deniedHeartbeat.status).toBe(404);
    expect(deniedHeartbeat.body.error).toBe('run_not_found');
  });

  it('accepts heartbeat and run events only from the lease holder', async () => {
    kit = await startTestServer('bus-lease-events');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      kind: 'ask',
      agent: 'metabot',
      text: 'complete via bus event',
    });
    expect(sent.status).toBe(202);
    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 1_000,
    });
    expect(leased.status).toBe(200);
    const attempt = leased.body.runs[0].lease.attempt as number;

    const heartbeat = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/heartbeat`, owner.token, {
      attempt,
      leaseMs: 2_000,
    });
    expect(heartbeat.status).toBe(200);
    expect(heartbeat.body.run).toMatchObject({
      id: sent.body.runId,
      leasedBy: owner.credentialId,
      status: 'running',
    });

    const event = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/events`, owner.token, {
      seq: 1,
      kind: 'complete',
      attempt,
      payload: { content: 'bus done' },
    });
    expect(event.status).toBe(200);
    const waited = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/wait/${sent.body.correlationId}?timeoutMs=100`,
      sender.token,
    );
    expect(waited.status).toBe(200);
    expect(waited.body).toMatchObject({
      status: 'completed',
      response: { content: 'bus done', senderRef: 'metabot' },
    });
  });

  it('lets an expired lease be reclaimed without dropping the run', async () => {
    kit = await startTestServer('bus-lease-expired');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'retry later',
    });
    expect(sent.status).toBe(202);

    const first = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 20,
    });
    expect(first.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const second = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 1_000,
    });
    expect(second.status).toBe(200);
    expect(second.body.runs).toHaveLength(1);
    expect(second.body.runs[0]).toMatchObject({
      runId: sent.body.runId,
      lease: { attempt: 2 },
    });
  });

  it('restricts input consumption to the current lease and lets a new attempt reclaim pending input', async () => {
    kit = await startTestServer('bus-run-input-reclaim');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const firstOwner = await registerVisibleAgent(kit, 'metabot', BOB);
    const secondOwner = await issueMember(kit, 'metabot-owner-2', BOB);
    const stranger = await issueMember(kit, 'carol-cli', CAROL);
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'reclaim pending input',
    });
    const first = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', firstOwner.token, {
      agent: 'metabot',
      leaseMs: 20,
    });
    const firstAttempt = first.body.runs[0].lease.attempt as number;
    const queued = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'pending across worker restart',
      runId: sent.body.runId,
    });
    expect(queued.status).toBe(202);

    const denied = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/runs/${sent.body.runId}/inputs?attempt=${firstAttempt}`,
      stranger.token,
    );
    expect(denied.status).toBe(404);
    const wrongHolder = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/runs/${sent.body.runId}/inputs?attempt=${firstAttempt}`,
      secondOwner.token,
    );
    expect(wrongHolder.status).toBe(409);
    expect(wrongHolder.body.error).toBe('lease_required');

    await new Promise((resolve) => setTimeout(resolve, 30));
    const second = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', secondOwner.token, {
      agent: 'metabot',
      leaseMs: 1_000,
    });
    expect(second.body.runs[0]).toMatchObject({ runId: sent.body.runId, lease: { attempt: 2 } });

    const staleList = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/runs/${sent.body.runId}/inputs?attempt=${firstAttempt}`,
      secondOwner.token,
    );
    expect(staleList.status).toBe(409);
    expect(staleList.body.error).toBe('lease_stale');
    const reclaimed = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/runs/${sent.body.runId}/inputs?attempt=2`,
      secondOwner.token,
    );
    expect(reclaimed.status).toBe(200);
    expect(reclaimed.body.inputs).toMatchObject([
      {
        inputId: queued.body.inputId,
        runId: sent.body.runId,
        messageId: queued.body.messageId,
        text: 'pending across worker restart',
        senderRef: ALICE,
        status: 'pending',
        attempt: 2,
      },
    ]);
    const staleAck = await call(
      kit.baseUrl,
      'POST',
      `/api/bus/runs/${sent.body.runId}/inputs/${queued.body.inputId}/ack`,
      secondOwner.token,
      { attempt: firstAttempt },
    );
    expect(staleAck.status).toBe(409);
    expect(staleAck.body.error).toBe('lease_stale');
    const rejected = await call(
      kit.baseUrl,
      'POST',
      `/api/bus/runs/${sent.body.runId}/inputs/${queued.body.inputId}/reject`,
      secondOwner.token,
      { attempt: 2, reason: 'cannot_apply_safely' },
    );
    expect(rejected.status).toBe(200);
    expect(rejected.body.input).toMatchObject({
      status: 'rejected',
      attempt: 2,
      reason: 'cannot_apply_safely',
    });
  });

  it('releases a waiting-user child run after its crashed worker lease expires', async () => {
    kit = await startTestServer('bus-waiting-user-release');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'ask before continuing',
    });
    const first = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 20,
    });
    const attempt = first.body.runs[0].lease.attempt as number;
    const question = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/events`, owner.token, {
      seq: 1,
      kind: 'question',
      attempt,
      payload: { toolUseId: 'q1' },
    });
    expect(question.status).toBe(200);
    expect(kit.handle.chatStore.getRun(sent.body.runId as string)?.status).toBe('waiting_user');

    await new Promise((resolve) => setTimeout(resolve, 30));
    const second = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 1_000,
    });
    expect(second.body.runs[0]).toMatchObject({ runId: sent.body.runId, lease: { attempt: 2 } });
    expect(second.body.runs[0].eventSeqStart).toBe(2);
    expect(kit.handle.chatStore.getRun(sent.body.runId as string)?.status).toBe('running');

    const resumed = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/events`, owner.token, {
      seq: 2,
      kind: 'state',
      attempt: 2,
      payload: { status: 'running' },
    });
    expect(resumed.status).toBe(200);
  });

  it('dead-letters repeatedly expired runs after maxAttempts without exposing prompt content', async () => {
    kit = await startTestServer('bus-lease-dead-letter');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'dead letter secret prompt',
    });
    expect(sent.status).toBe(202);

    const first = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 1,
      maxAttempts: 2,
    });
    expect(first.status).toBe(200);
    expect(first.body.runs[0].lease.attempt).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 5));

    const second = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 1,
      maxAttempts: 2,
    });
    expect(second.status).toBe(200);
    expect(second.body.runs[0].lease.attempt).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 5));

    const third = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 1_000,
      maxAttempts: 2,
    });
    expect(third.status).toBe(200);
    expect(third.body.runs).toHaveLength(0);
    expect(kit.handle.chatStore.getRun(sent.body.runId as string)).toMatchObject({
      status: 'failed',
      error: 'bus_dead_letter:max_attempts',
      attempt: 2,
    });

    const waited = await call(kit.baseUrl, 'GET', `/api/bus/wait/${sent.body.correlationId}?timeoutMs=1`, sender.token);
    expect(waited.status).toBe(200);
    expect(waited.body).toMatchObject({
      status: 'failed',
      runId: sent.body.runId,
      error: 'bus_dead_letter:max_attempts',
    });

    const backlog = await call(kit.baseUrl, 'GET', '/api/bus/agents/metabot/backlog?limit=10', owner.token);
    expect(backlog.status).toBe(200);
    expect(backlog.body.summary).toMatchObject({
      queued: 0,
      running: 0,
      expiredLeases: 0,
      deadLettered: 1,
    });
    expect(backlog.body.runs).toHaveLength(0);
    expect(JSON.stringify(backlog.body)).not.toContain('dead letter secret prompt');
  });

  it('continues scanning after more than 50 dead-letter cleanups and leases later queued work', async () => {
    kit = await startTestServer('bus-lease-dead-letter-scan');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const staleRunIds: string[] = [];
    for (let i = 0; i < 55; i++) {
      const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
        agent: 'metabot',
        text: `stale secret prompt ${i}`,
      });
      expect(sent.status).toBe(202);
      staleRunIds.push(sent.body.runId as string);
    }
    const expiredAt = new Date(Date.now() - 1_000).toISOString();
    for (const runId of staleRunIds) {
      (kit.handle.chatStore as any).db
        .prepare(
          `
          UPDATE chat_runs
             SET status = 'running',
                 leased_by = ?,
                 leased_until = ?,
                 attempt = 1,
                 last_heartbeat_at = ?,
                 updated_at = ?
           WHERE id = ?
        `,
        )
        .run(owner.credentialId, expiredAt, expiredAt, expiredAt, runId);
    }

    const fresh = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'fresh queued work after cleanup',
    });
    expect(fresh.status).toBe(202);

    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      max: 1,
      leaseMs: 1_000,
      maxAttempts: 1,
    });
    expect(leased.status).toBe(200);
    expect(leased.body.deadLettered).toBe(55);
    expect(leased.body.runs).toHaveLength(1);
    expect(leased.body.runs[0]).toMatchObject({
      runId: fresh.body.runId,
      prompt: 'fresh queued work after cleanup',
      lease: { attempt: 1 },
    });
    for (const runId of staleRunIds) {
      expect(kit.handle.chatStore.getRun(runId)).toMatchObject({
        status: 'failed',
        error: 'bus_dead_letter:max_attempts',
      });
    }

    const backlog = await call(kit.baseUrl, 'GET', '/api/bus/agents/metabot/backlog?limit=10', owner.token);
    expect(backlog.status).toBe(200);
    expect(backlog.body.summary).toMatchObject({
      queued: 0,
      running: 1,
      deadLettered: 55,
    });
    expect(JSON.stringify(backlog.body)).not.toContain('stale secret prompt');
  });

  it('rejects heartbeat after a lease expires', async () => {
    kit = await startTestServer('bus-lease-expired-heartbeat');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'expire heartbeat',
    });
    expect(sent.status).toBe(202);

    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 1,
    });
    expect(leased.status).toBe(200);
    const attempt = leased.body.runs[0].lease.attempt as number;
    await new Promise((resolve) => setTimeout(resolve, 5));

    const heartbeat = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/heartbeat`, owner.token, {
      attempt,
      leaseMs: 1_000,
    });
    expect(heartbeat.status).toBe(409);
    expect(heartbeat.body.error).toBe('lease_expired');
  });

  it('rejects stale same-credential events after a later lease attempt reclaims the run', async () => {
    kit = await startTestServer('bus-lease-stale-event');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      kind: 'ask',
      agent: 'metabot',
      text: 'stale complete should lose',
    });
    expect(sent.status).toBe(202);

    const first = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 1,
    });
    expect(first.status).toBe(200);
    const firstAttempt = first.body.runs[0].lease.attempt as number;
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 1_000,
    });
    expect(second.status).toBe(200);
    const secondAttempt = second.body.runs[0].lease.attempt as number;
    expect(secondAttempt).toBe(2);

    const stale = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/events`, owner.token, {
      seq: 1,
      kind: 'complete',
      attempt: firstAttempt,
      payload: { content: 'stale done' },
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe('lease_stale');

    const current = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/events`, owner.token, {
      seq: 1,
      kind: 'complete',
      attempt: secondAttempt,
      payload: { content: 'fresh done' },
    });
    expect(current.status).toBe(200);
    const waited = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/wait/${sent.body.correlationId}?timeoutMs=100`,
      sender.token,
    );
    expect(waited.status).toBe(200);
    expect(waited.body.response).toMatchObject({ content: 'fresh done' });
  });

  it('allows the sender to cancel a bus run and wait observes cancellation', async () => {
    kit = await startTestServer('bus-cancel');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    await registerVisibleAgent(kit, 'metabot');
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      kind: 'ask',
      agent: 'metabot',
      text: 'cancel me',
    });
    expect(sent.status).toBe(202);

    const canceled = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/cancel`, sender.token);
    expect(canceled.status).toBe(200);
    expect(canceled.body.run).toMatchObject({
      id: sent.body.runId,
      status: 'canceled',
      cancelRequestedAt: expect.any(String),
    });

    const waited = await call(kit.baseUrl, 'GET', `/api/bus/wait/${sent.body.correlationId}?timeoutMs=1`, sender.token);
    expect(waited.status).toBe(200);
    expect(waited.body).toMatchObject({
      status: 'canceled',
      runId: sent.body.runId,
    });
  });

  it('returns the existing terminal status when cancel loses to completion', async () => {
    kit = await startTestServer('bus-cancel-terminal-race');
    const sender = await issueMember(kit, 'alice-cli', ALICE);
    const owner = await registerVisibleAgent(kit, 'metabot');
    const sent = await call(kit.baseUrl, 'POST', '/api/bus/messages', sender.token, {
      agent: 'metabot',
      text: 'finish before cancel',
    });
    const leased = await call(kit.baseUrl, 'POST', '/api/bus/runs/lease', owner.token, {
      agent: 'metabot',
      leaseMs: 1_000,
    });
    const attempt = leased.body.runs[0].lease.attempt as number;
    await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/events`, owner.token, {
      seq: 1,
      kind: 'complete',
      attempt,
      payload: { content: 'already complete' },
    });

    const cancel = await call(kit.baseUrl, 'POST', `/api/bus/runs/${sent.body.runId}/cancel`, sender.token);
    expect(cancel.status).toBe(200);
    expect(cancel.body.run).toMatchObject({ status: 'completed', cancelRequestedAt: null });
    const waited = await call(kit.baseUrl, 'GET', `/api/bus/wait/${sent.body.runId}?timeoutMs=1`, sender.token);
    expect(waited.body).toMatchObject({ status: 'completed', response: { content: 'already complete' } });
  });

  it('stores sanitized agent-team projection audit snapshots without creating executable bus work', async () => {
    kit = await startTestServer('bus-projection-audit');
    const bridge = await issueMember(kit, 'metabot-bridge', BOB);

    const created = await call(kit.baseUrl, 'POST', '/api/bus/projections/agent-teams/snapshots', bridge.token, {
      source: 'agent-teams',
      teamName: 'metabot-core-chat',
      roomId: 'team:metabot-core-chat',
      mode: 'snapshot',
      readiness: {
        teamName: 'metabot-core-chat',
        roomId: 'team:metabot-core-chat',
        counts: { tasks: 1, messages: 1, runs: 1 },
        warnings: [{ code: 'agent_addressed_message_without_referenced_task', count: 1 }],
      },
      records: [
        {
          roomId: 'team:metabot-core-chat',
          kind: 'task.assign',
          metadata: { source: 'agent-teams', teamName: 'metabot-core-chat', localTaskId: 1 },
          hasText: true,
        },
        {
          roomId: 'team:metabot-core-chat',
          type: 'team.run.updated',
          runId: 'run-1',
          metadata: { source: 'agent-teams', teamName: 'metabot-core-chat', localRunId: 'run-1' },
          runStatus: 'completed',
          hasOutput: true,
          hasError: false,
        },
      ],
    });

    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      source: 'agent-teams',
      teamName: 'metabot-core-chat',
      roomId: 'team:metabot-core-chat',
      mode: 'snapshot',
      createdByOwner: BOB,
      createdByBot: 'metabot-bridge',
      records: expect.any(Array),
    });
    expect(created.body.createdByCredentialId).toBeUndefined();

    const tableCounts = kit.handle.db
      .prepare(
        `
        SELECT
          (SELECT COUNT(*) FROM chat_conversations) AS conversations,
          (SELECT COUNT(*) FROM chat_messages) AS messages,
          (SELECT COUNT(*) FROM chat_runs) AS runs,
          (SELECT COUNT(*) FROM bus_projection_audit_snapshots) AS snapshots
      `,
      )
      .get() as { conversations: number; messages: number; runs: number; snapshots: number };
    expect(tableCounts).toEqual({ conversations: 0, messages: 0, runs: 0, snapshots: 1 });

    const listed = await call(
      kit.baseUrl,
      'GET',
      '/api/bus/projections/agent-teams/snapshots?teamName=metabot-core-chat',
      bridge.token,
    );
    expect(listed.status).toBe(200);
    expect(listed.body.snapshots).toHaveLength(1);
    expect(listed.body.snapshots[0]).toMatchObject({
      id: created.body.id,
      teamName: 'metabot-core-chat',
    });
    expect(listed.body.snapshots[0].records).toBeUndefined();
    expect(listed.body.snapshots[0].createdByCredentialId).toBeUndefined();

    const fetched = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/projections/agent-teams/snapshots/${created.body.id}`,
      bridge.token,
    );
    expect(fetched.status).toBe(200);
    expect(fetched.body.records).toHaveLength(2);
    expect(fetched.body.createdByCredentialId).toBeUndefined();
  });

  it('rejects projection audit snapshots that include sensitive body fields', async () => {
    kit = await startTestServer('bus-projection-audit-unsafe');
    const bridge = await issueMember(kit, 'metabot-bridge', BOB);

    const rejected = await call(kit.baseUrl, 'POST', '/api/bus/projections/agent-teams/snapshots', bridge.token, {
      source: 'agent-teams',
      teamName: 'demo',
      roomId: 'team:demo',
      mode: 'snapshot',
      readiness: {
        teamName: 'demo',
        counts: { tasks: 1 },
      },
      records: [
        {
          roomId: 'team:demo',
          kind: 'task.assign',
          metadata: { source: 'agent-teams', teamName: 'demo' },
          body: 'must not be accepted',
        },
      ],
    });

    expect(rejected.status).toBe(400);
    expect(rejected.body.error).toBe('unsafe_projection_payload');
    const count = kit.handle.db.prepare('SELECT COUNT(*) AS count FROM bus_projection_audit_snapshots').get() as {
      count: number;
    };
    expect(count.count).toBe(0);
  });

  it('rejects compound projection audit fields that would leak sensitive bodies', async () => {
    kit = await startTestServer('bus-projection-audit-compound-unsafe');
    const bridge = await issueMember(kit, 'metabot-bridge', BOB);
    for (const key of ['runOutput', 'runError', 'messageBody', 'taskDescription', 'promptText', 'responseContent']) {
      const rejected = await call(kit.baseUrl, 'POST', '/api/bus/projections/agent-teams/snapshots', bridge.token, {
        source: 'agent-teams',
        teamName: 'demo',
        roomId: 'team:demo',
        mode: 'snapshot',
        readiness: { teamName: 'demo', counts: { tasks: 1 } },
        records: [
          {
            roomId: 'team:demo',
            kind: 'task.assign',
            metadata: { source: 'agent-teams', teamName: 'demo' },
            [key]: 'must not be accepted',
          },
        ],
      });
      expect(rejected.status, key).toBe(400);
      expect(rejected.body.error, key).toBe('unsafe_projection_payload');
    }
    const count = kit.handle.db.prepare('SELECT COUNT(*) AS count FROM bus_projection_audit_snapshots').get() as {
      count: number;
    };
    expect(count.count).toBe(0);
  });

  it('scopes projection audit snapshot reads to the creating credential unless admin', async () => {
    kit = await startTestServer('bus-projection-audit-acl');
    const bridge = await issueMember(kit, 'metabot-bridge', BOB);
    const stranger = await issueMember(kit, 'stranger-cli', CAROL);

    const created = await call(kit.baseUrl, 'POST', '/api/bus/projections/agent-teams/snapshots', bridge.token, {
      source: 'agent-teams',
      teamName: 'demo',
      roomId: 'team:demo',
      mode: 'snapshot',
      readiness: { teamName: 'demo', counts: { tasks: 0 } },
      records: [],
    });
    expect(created.status).toBe(201);

    const strangerList = await call(kit.baseUrl, 'GET', '/api/bus/projections/agent-teams/snapshots', stranger.token);
    expect(strangerList.status).toBe(200);
    expect(strangerList.body.snapshots).toEqual([]);

    const strangerGet = await call(
      kit.baseUrl,
      'GET',
      `/api/bus/projections/agent-teams/snapshots/${created.body.id}`,
      stranger.token,
    );
    expect(strangerGet.status).toBe(404);

    const adminList = await call(kit.baseUrl, 'GET', '/api/bus/projections/agent-teams/snapshots', kit.adminToken);
    expect(adminList.status).toBe(200);
    expect(adminList.body.snapshots.map((snapshot: { id: string }) => snapshot.id)).toContain(created.body.id);
  });
});
