import { afterEach, describe, expect, it } from 'vitest';
import { call, startTestServer, type ServerKit } from './helpers.js';

let kit: ServerKit | undefined;
afterEach(async () => {
  await kit?.cleanup();
  kit = undefined;
});

async function issue(k: ServerKit, botName: string, ownerName = botName) {
  const r = await call(k.baseUrl, 'POST', '/admin/credentials/issue', k.adminToken, {
    botName,
    ownerName,
    role: 'member',
  });
  expect(r.status).toBe(201);
  return { token: r.body.token as string, credentialId: r.body.credential.id as string };
}

describe('minimal message protocol', () => {
  it('creates a logical session on first send and reuses it', async () => {
    kit = await startTestServer('minimal-message');
    const sender = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });
    const first = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, { agentId: rec.id, message: 'hello' });
    expect(first.status).toBe(202);
    expect(first.body.sessionId).toEqual(expect.any(String));
    const listed = await call(kit.baseUrl, 'GET', `/api/agents/${encodeURIComponent(rec.id)}/sessions`, sender.token);
    expect(listed.status).toBe(200);
    expect(listed.body.sessions).toHaveLength(1);
    const logicalSession = listed.body.sessions[0] as { id: string; roomId: string };
    const providerMirror = await call(kit.baseUrl, 'POST', '/api/messages/sessions', owner.token, {
      agentId: rec.id,
      sessionId: 'bridge-local-session-id',
      roomId: logicalSession.roomId,
      provider: 'codex',
      providerSessionId: 'codex-thread-id',
      status: 'resumable',
      transportChatId: 'oc_target_chat',
      transportPlatform: 'feishu',
    });
    expect(providerMirror.status).toBe(201);
    expect(providerMirror.body.session).toMatchObject({
      id: first.body.sessionId,
      provider: 'codex',
      providerSessionId: 'codex-thread-id',
      status: 'resumable',
      transportChatId: 'oc_target_chat',
      transportPlatform: 'feishu',
    });
    expect(kit.handle.messageStore.listSessions(rec.id).total).toBe(1);
    const second = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: 'target',
      sessionId: first.body.sessionId,
      message: 'again',
      presentationMode: 'child-direct',
    });
    expect(second.status).toBe(202);
    expect(second.body.sessionId).toBe(first.body.sessionId);
    expect(kit.handle.chatStore.getRun(String(second.body.runId))?.presentation).toEqual({
      mode: 'child-direct',
      chatId: 'oc_target_chat',
      targetAgentRef: 'target',
      requestedBy: 'sender',
    });

    // No presentationMode: the sticky Feishu binding must NOT auto-present —
    // the run stays in the Bus room and the sender is reached via pingback.
    const plain = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: 'target',
      sessionId: first.body.sessionId,
      message: 'no presentation flags',
    });
    expect(plain.status).toBe(202);
    expect(kit.handle.chatStore.getRun(String(plain.body.runId))?.presentation).toBeNull();

    const implicit = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: 'target',
      sessionId: first.body.sessionId,
      message: 'background only',
      presentationMode: 'implicit',
    });
    expect(implicit.status).toBe(202);
    expect(kit.handle.chatStore.getRun(String(implicit.body.runId))?.presentation).toBeNull();
  });

  it('uses the ChatStore message as the canonical record', async () => {
    kit = await startTestServer('minimal-message-canonical-record');
    const sender = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });

    const sent = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      message: 'canonical message',
      replyTo: 'prior-message',
      senderSessionId: 'sender-session',
      idempotencyKey: 'canonical-key',
    });
    expect(sent.status).toBe(202);
    const message = kit.handle.chatStore.getMessage(String(sent.body.messageId));
    expect(message).toMatchObject({
      id: sent.body.messageId,
      content: 'canonical message',
      replyTo: 'prior-message',
      senderSessionId: 'sender-session',
    });
    expect((kit.handle.db.prepare('SELECT COUNT(*) AS count FROM bus_messages').get() as { count: number }).count).toBe(
      0,
    );

    const replay = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      sessionId: sent.body.sessionId,
      message: 'canonical message',
      idempotencyKey: 'canonical-key',
    });
    expect(replay.status).toBe(202);
    expect(replay.body).toMatchObject({
      idempotentReplay: true,
      messageId: sent.body.messageId,
      runId: sent.body.runId,
      sessionId: sent.body.sessionId,
    });
    expect((kit.handle.db.prepare('SELECT COUNT(*) AS count FROM chat_runs').get() as { count: number }).count).toBe(1);

    const ack = await call(
      kit.baseUrl,
      'POST',
      `/api/messages/${encodeURIComponent(String(sent.body.messageId))}/ack`,
      owner.token,
    );
    expect(ack.status).toBe(200);
    expect(ack.body).toMatchObject({ canonical: true, deliveryStatus: 'queued' });
    expect(ack.body.message).toMatchObject({ status: 'pending', text: 'canonical message' });
  });

  it('reuses a provisioning session instead of creating a second context', async () => {
    kit = await startTestServer('minimal-message-provisioning');
    const sender = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });

    const first = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      message: 'first',
    });
    const second = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      message: 'second',
    });
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    expect(second.body.sessionId).toBe(first.body.sessionId);
    expect(kit.handle.messageStore.listSessions(rec.id).total).toBe(1);
  });

  it('rejects explicit offline sessions without creating messages, rooms or runs', async () => {
    kit = await startTestServer('minimal-message-offline');
    const sender = await issue(kit, 'sender');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: sender.credentialId,
      ownerName: 'sender',
    });
    kit.handle.messageStore.ensureSession({
      id: 'offline',
      agentId: rec.id,
      agentName: rec.botName,
      status: 'offline',
    });
    for (const sessionId of ['offline', undefined]) {
      const result = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
        agentId: rec.id,
        sessionId,
        message: 'do not execute',
      });
      expect(result.status).toBe(409);
      expect(result.body.error).toBe('session_offline');
    }
    expect((kit.handle.db.prepare('SELECT COUNT(*) AS n FROM chat_runs').get() as { n: number }).n).toBe(0);
    expect(kit.handle.messageStore.getSession('offline')?.roomId).toBeUndefined();
  });

  it('finds usable sessions beyond the first 100 rows and preserves ambiguity', async () => {
    kit = await startTestServer('minimal-message-session-pagination');
    const sender = await issue(kit, 'sender');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: sender.credentialId,
      ownerName: 'sender',
    });
    kit.handle.messageStore.ensureSession({
      id: 'older',
      agentId: rec.id,
      agentName: rec.botName,
      status: 'resumable',
    });
    kit.handle.db.prepare('UPDATE message_sessions SET updated_at = ? WHERE id = ?').run('2000-01-01', 'older');
    for (let i = 0; i < 101; i++)
      kit.handle.messageStore.ensureSession({ agentId: rec.id, agentName: rec.botName, status: 'offline' });
    const result = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      message: 'resume',
    });
    expect(result.status).toBe(202);
    expect(result.body.sessionId).toBe('older');
    kit.handle.messageStore.ensureSession({ id: 'second', agentId: rec.id, agentName: rec.botName, status: 'online' });
    const ambiguous = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      message: 'must choose',
    });
    expect(ambiguous.status).toBe(409);
    expect(ambiguous.body.error).toBe('session_required');
  });

  it('rejects unknown session states at registration', async () => {
    kit = await startTestServer('minimal-message-invalid-status');
    const sender = await issue(kit, 'sender');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: sender.credentialId,
      ownerName: 'sender',
    });
    const result = await call(kit.baseUrl, 'POST', '/api/messages/sessions', sender.token, {
      agentId: rec.id,
      status: 'typo',
    });
    expect(result.status).toBe(400);
    expect(result.body.error).toBe('invalid_session_status');
    expect(kit.handle.messageStore.listSessions(rec.id).total).toBe(0);
  });

  it('serializes concurrent idempotent sends into one run', async () => {
    kit = await startTestServer('minimal-message-concurrent-idempotency');
    const sender = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });

    const results = await Promise.all(
      [1, 2].map(() =>
        call(kit!.baseUrl, 'POST', '/api/messages', sender.token, {
          agentId: rec.id,
          message: 'retry safely',
          idempotencyKey: 'concurrent-key',
        }),
      ),
    );
    expect(results.every((result) => result.status === 202)).toBe(true);
    expect(results[0]!.body.runId).toBe(results[1]!.body.runId);
    expect((kit.handle.db.prepare('SELECT COUNT(*) AS count FROM chat_runs').get() as { count: number }).count).toBe(1);
  });

  it('forwards target-session presentation to the bridge relay payload', async () => {
    kit = await startTestServer('minimal-message-relay-presentation');
    const sender = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });
    const seed = await call(kit.baseUrl, 'POST', '/api/messages/sessions', owner.token, {
      agentId: rec.id,
      sessionId: 'target-feishu-session',
      provider: 'codex',
      providerSessionId: 'codex-thread-id',
      status: 'resumable',
      transportChatId: 'oc_target_chat',
      transportPlatform: 'feishu',
    });
    expect(seed.status).toBe(201);

    const sent = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      sessionId: 'target-feishu-session',
      message: 'hello target chat',
      presentationMode: 'child-direct',
    });
    expect(sent.status).toBe(202);
    const relay = kit.handle.inboxStore.peek('target', undefined, 1)[0];
    expect(relay).toBeDefined();
    const payload = JSON.parse(relay!.content) as { request: { presentation?: unknown } };
    expect(payload.request.presentation).toEqual({
      mode: 'child-direct',
      chatId: 'oc_target_chat',
      targetAgentRef: 'target',
      requestedBy: 'sender',
    });
  });

  it('stores origin-proxy presentation and relays run events back to the sender bridge', async () => {
    kit = await startTestServer('minimal-message-origin-proxy');
    const sender = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });

    const sent = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: 'target',
      message: 'run remotely',
      presentationMode: 'origin-proxy',
      originChatId: 'oc_origin_chat',
      originBotName: 'sender',
    });
    expect(sent.status).toBe(202);
    expect(kit.handle.chatStore.getRun(String(sent.body.runId))?.presentation).toEqual({
      mode: 'origin-proxy',
      chatId: 'oc_origin_chat',
      targetAgentRef: 'target',
      requestedBy: 'sender',
      originBotName: 'sender',
      wakeLead: true,
    });

    const event = await call(kit.baseUrl, 'POST', `/api/chat/runs/${sent.body.runId}/events`, owner.token, {
      seq: 1,
      kind: 'complete',
      payload: { content: 'remote result', state: { responseText: 'remote result', toolCalls: [] } },
    });
    expect(event.status).toBe(200);
    const projection = kit.handle.inboxStore.peek('sender', `core-chat-proxy:${sent.body.runId}`, 1)[0];
    expect(projection).toBeDefined();
    expect(JSON.parse(projection!.content)).toMatchObject({
      type: 'core-chat-proxy',
      targetAgentRef: 'target',
      originChatId: 'oc_origin_chat',
      wakeLead: true,
      event: { seq: 1, kind: 'complete' },
    });
  });

  it('delivers a terminal run result back into the sender session (pingback)', async () => {
    kit = await startTestServer('run-result-pingback');
    const senderCred = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    const targetRec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });
    const senderRec = kit.handle.agentStore.register({
      botName: 'sender',
      url: 'inbox:',
      ownerCredentialId: senderCred.credentialId,
      ownerName: 'sender@example.com',
    });
    // The sender bridge mirrors its live chat session with a Feishu binding.
    const mirror = await call(kit.baseUrl, 'POST', '/api/messages/sessions', senderCred.token, {
      agentId: senderRec.id,
      sessionId: 'sender-live-session',
      provider: 'kimi',
      status: 'resumable',
      transportChatId: 'oc_sender_chat',
      transportPlatform: 'feishu',
    });
    expect(mirror.status).toBe(201);

    const sent = await call(kit.baseUrl, 'POST', '/api/messages', senderCred.token, {
      agentId: targetRec.id,
      message: 'do the thing',
      senderSessionId: 'sender-live-session',
      idempotencyKey: 'kick-1',
    });
    expect(sent.status).toBe(202);

    const complete = await call(kit.baseUrl, 'POST', `/api/chat/runs/${sent.body.runId}/events`, owner.token, {
      seq: 1,
      kind: 'complete',
      payload: { content: '最终答案：42' },
    });
    expect(complete.status).toBe(200);

    // The pingback landed in the sender's own session room, sent as "target",
    // and is presented child-direct into the sender's bound Feishu chat.
    const senderSession = kit.handle.messageStore.getSession('sender-live-session')!;
    expect(senderSession.roomId).toBeDefined();
    const notices = kit.handle.chatStore.peekMessages(senderSession.roomId!, { limit: 10 });
    expect(notices).toHaveLength(1);
    expect(notices[0]!.senderRef).toBe('target');
    expect(notices[0]!.senderSessionId).toBeUndefined();
    expect(notices[0]!.content).toContain('[Agent Bus 回复] target 完成了你之前发的任务');
    expect(notices[0]!.content).toContain('最终答案：42');
    const pingRun = kit.handle.chatStore.getRunByTriggerMessageId(notices[0]!.id)!;
    expect(pingRun.presentation).toEqual({
      mode: 'child-direct',
      chatId: 'oc_sender_chat',
      targetAgentRef: 'sender',
      requestedBy: 'target',
    });

    // Re-posting the terminal event is rejected (run already terminal) and
    // must not double-deliver the notice.
    const again = await call(kit.baseUrl, 'POST', `/api/chat/runs/${sent.body.runId}/events`, owner.token, {
      seq: 2,
      kind: 'complete',
      payload: { content: '最终答案：42' },
    });
    expect(again.status).toBe(409);
    expect(kit.handle.chatStore.peekMessages(senderSession.roomId!, { limit: 10 })).toHaveLength(1);

    // The pingback run's own completion must not chain another pingback.
    const pingDone = await call(kit.baseUrl, 'POST', `/api/chat/runs/${pingRun.id}/events`, senderCred.token, {
      seq: 1,
      kind: 'complete',
      payload: { content: '知道了' },
    });
    expect(pingDone.status).toBe(200);
    // No third run was created — the pingback does not chain.
    expect((kit.handle.db.prepare('SELECT COUNT(*) AS n FROM chat_runs').get() as { n: number }).n).toBe(2);
  });

  it('pingbacks an error result with the failure excerpt', async () => {
    kit = await startTestServer('run-result-pingback-error');
    const senderCred = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });
    const senderRec = kit.handle.agentStore.register({
      botName: 'sender',
      url: 'inbox:',
      ownerCredentialId: senderCred.credentialId,
      ownerName: 'sender@example.com',
    });
    await call(kit.baseUrl, 'POST', '/api/messages/sessions', senderCred.token, {
      agentId: senderRec.id,
      sessionId: 'sender-live-session',
      status: 'resumable',
    });
    const sent = await call(kit.baseUrl, 'POST', '/api/messages', senderCred.token, {
      agentId: 'target',
      message: 'try this',
      senderSessionId: 'sender-live-session',
    });
    expect(sent.status).toBe(202);
    const failed = await call(kit.baseUrl, 'POST', `/api/chat/runs/${sent.body.runId}/events`, owner.token, {
      seq: 1,
      kind: 'error',
      payload: { error: 'engine exploded' },
    });
    expect(failed.status).toBe(200);
    const senderSession = kit.handle.messageStore.getSession('sender-live-session')!;
    const notices = kit.handle.chatStore.peekMessages(senderSession.roomId!, { limit: 10 });
    expect(notices).toHaveLength(1);
    expect(notices[0]!.content).toContain('执行你之前发的任务失败了');
    expect(notices[0]!.content).toContain('engine exploded');
    // No Feishu binding on the sender session → no presentation.
    expect(kit.handle.chatStore.getRunByTriggerMessageId(notices[0]!.id)!.presentation).toBeNull();
  });

  it('skips the pingback for origin-proxy runs (the origin is woken by the projection)', async () => {
    kit = await startTestServer('run-result-pingback-origin-proxy');
    const senderCred = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });
    const senderRec = kit.handle.agentStore.register({
      botName: 'sender',
      url: 'inbox:',
      ownerCredentialId: senderCred.credentialId,
      ownerName: 'sender@example.com',
    });
    await call(kit.baseUrl, 'POST', '/api/messages/sessions', senderCred.token, {
      agentId: senderRec.id,
      sessionId: 'sender-live-session',
      status: 'resumable',
      transportChatId: 'oc_sender_chat',
      transportPlatform: 'feishu',
    });
    const sent = await call(kit.baseUrl, 'POST', '/api/messages', senderCred.token, {
      agentId: 'target',
      message: 'run remotely',
      senderSessionId: 'sender-live-session',
      presentationMode: 'origin-proxy',
      originChatId: 'oc_origin_chat',
      originBotName: 'sender',
    });
    expect(sent.status).toBe(202);
    const complete = await call(kit.baseUrl, 'POST', `/api/chat/runs/${sent.body.runId}/events`, owner.token, {
      seq: 1,
      kind: 'complete',
      payload: { content: 'remote result' },
    });
    expect(complete.status).toBe(200);
    expect(kit.handle.inboxStore.peek('sender', `core-chat-proxy:${sent.body.runId}`, 1)).toHaveLength(1);
    // No pingback: the sender session never gets a room bound by a notice.
    expect(kit.handle.messageStore.getSession('sender-live-session')!.roomId).toBeUndefined();
  });

  it('allows an admin to project through a registered origin bot', async () => {
    kit = await startTestServer('minimal-message-admin-origin-proxy');
    const target = await issue(kit, 'target-owner', 'target@example.com');
    kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: target.credentialId,
      ownerName: 'target@example.com',
    });
    const sent = await call(kit.baseUrl, 'POST', '/api/messages', kit.adminToken, {
      agentId: 'target',
      message: 'project from admin',
      presentationMode: 'origin-proxy',
      originChatId: 'oc_admin_origin_chat',
      originBotName: 'target',
    });
    expect(sent.status).toBe(202);
    expect(kit.handle.chatStore.getRun(String(sent.body.runId))?.presentation).toMatchObject({
      mode: 'origin-proxy',
      chatId: 'oc_admin_origin_chat',
      originBotName: 'target',
    });
  });

  it('searches by username with bounded pagination', async () => {
    kit = await startTestServer('minimal-search');
    const token = await issue(kit, 'searcher', 'alice@example.com');
    kit.handle.agentStore.register({
      botName: 'robot-a',
      url: 'inbox:',
      description: 'vision',
      ownerCredentialId: 'owner-a',
      ownerName: 'bob@example.com',
    });
    kit.handle.agentStore.register({
      botName: 'robot-b',
      url: 'inbox:',
      description: 'planning',
      ownerCredentialId: 'owner-b',
      ownerName: 'alice@example.com',
    });
    const result = await call(kit.baseUrl, 'GET', '/api/agents/search?user=alice@example.com&limit=1', token.token);
    expect(result.status).toBe(200);
    expect(result.body.agents).toHaveLength(1);
    expect(result.body.hasMore).toBe(false);
  });

  it('serves session history with before-cursor pagination to any credential that can see the agent', async () => {
    kit = await startTestServer('minimal-message-history');
    const sender = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });
    const first = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      message: 'first question',
    });
    expect(first.status).toBe(202);
    const sessionId = String(first.body.sessionId);
    const second = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      sessionId,
      message: 'second question',
    });
    expect(second.status).toBe(202);

    const history = await call(kit.baseUrl, 'GET', `/api/messages/history?sessionId=${sessionId}&limit=10`, sender.token);
    expect(history.status).toBe(200);
    expect(history.body).toMatchObject({ sessionId, agentName: 'target', sessionStatus: 'provisioning' });
    const contents = (history.body.messages as Array<{ content: string }>).map((m) => m.content);
    expect(contents).toEqual(['first question', 'second question']);

    const latest = await call(kit.baseUrl, 'GET', `/api/messages/history?sessionId=${sessionId}&limit=1`, sender.token);
    expect(latest.status).toBe(200);
    expect(latest.body.messages).toHaveLength(1);
    expect(latest.body.hasMore).toBe(true);
    const older = await call(
      kit.baseUrl,
      'GET',
      `/api/messages/history?sessionId=${sessionId}&limit=10&before=${latest.body.oldestMessageId}`,
      sender.token,
    );
    expect(older.status).toBe(200);
    expect((older.body.messages as Array<{ content: string }>).map((m) => m.content)).toEqual(['first question']);
  });

  it('hides session history from credentials that cannot see the agent', async () => {
    kit = await startTestServer('minimal-message-history-hidden');
    const outsider = await issue(kit, 'outsider', 'outsider@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
      visible: false,
    });
    const session = kit.handle.messageStore.ensureSession({
      agentId: rec.id,
      agentName: rec.botName,
      status: 'resumable',
    });
    const denied = await call(kit.baseUrl, 'GET', `/api/messages/history?sessionId=${session.id}`, outsider.token);
    expect(denied.status).toBe(404);
    expect(denied.body.error).toBe('agent_not_found');
    const missing = await call(kit.baseUrl, 'GET', '/api/messages/history?sessionId=nope', owner.token);
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('session_not_found');
  });
});

describe('session titles', () => {
  it('sets the session title from the first sent message (whitespace-collapsed, 40 chars)', async () => {
    kit = await startTestServer('session-title-on-send');
    const sender = await issue(kit, 'sender', 'sender@example.com');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });
    const longMessage = `  排查   线上告警\n请看一下 ${'很'.repeat(60)}  `;
    const sent = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      message: longMessage,
    });
    expect(sent.status).toBe(202);
    const expected = longMessage.replace(/\s+/g, ' ').trim().slice(0, 40);
    expect(expected).toHaveLength(40);
    const session = kit.handle.messageStore.getSession(String(sent.body.sessionId))!;
    expect(session.title).toBe(expected);

    // 已有 title 的 session 不被后续消息改写
    const again = await call(kit.baseUrl, 'POST', '/api/messages', sender.token, {
      agentId: rec.id,
      sessionId: session.id,
      message: '完全不同的第二条消息',
    });
    expect(again.status).toBe(202);
    expect(kit.handle.messageStore.getSession(session.id)!.title).toBe(expected);
  });

  it('derives and persists titles for legacy sessions in listSessions, and exposes sessionTitle in history', async () => {
    kit = await startTestServer('session-title-backfill');
    const owner = await issue(kit, 'target-owner', 'target@example.com');
    const rec = kit.handle.agentStore.register({
      botName: 'target',
      url: 'inbox:',
      ownerCredentialId: owner.credentialId,
      ownerName: 'target@example.com',
    });
    const room = kit.handle.chatStore.createConversation({
      kind: 'dm',
      title: 'target',
      createdBy: 'owner@example.com',
      participants: [{ kind: 'agent', ref: 'target', displayName: 'target' }],
    });
    kit.handle.chatStore.appendMessage({
      conversationId: room.id,
      kind: 'user',
      senderKind: 'user',
      senderRef: 'owner@example.com',
      content: '  老会话的\n第一条   消息  ',
    });
    const legacy = kit.handle.messageStore.ensureSession({
      agentId: rec.id,
      agentName: rec.botName,
      status: 'resumable',
      roomId: room.id,
    });
    expect(legacy.title).toBeUndefined();

    const listed = await call(kit.baseUrl, 'GET', `/api/messages/sessions?agentId=${rec.id}`, owner.token);
    expect(listed.status).toBe(200);
    const row = (listed.body.sessions as Array<{ id: string; title?: string }>).find((s) => s.id === legacy.id)!;
    expect(row.title).toBe('老会话的 第一条 消息');
    // 派生结果已持久化 —— 再次读取直接来自 DB
    expect(kit.handle.messageStore.getSession(legacy.id)!.title).toBe('老会话的 第一条 消息');

    const history = await call(kit.baseUrl, 'GET', `/api/messages/history?sessionId=${legacy.id}`, owner.token);
    expect(history.status).toBe(200);
    expect(history.body.sessionTitle).toBe('老会话的 第一条 消息');
  });
});
