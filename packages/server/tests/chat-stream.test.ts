import { afterEach, describe, expect, it } from 'vitest';
import { call, rawRequest, startTestServer, type ServerKit } from './helpers.js';

let kit: ServerKit | undefined;
const aborters: AbortController[] = [];

afterEach(async () => {
  for (const a of aborters.splice(0)) {
    try {
      a.abort();
    } catch {
      /* ignore */
    }
  }
  await kit?.cleanup();
  kit = undefined;
});

const ALICE = 'alice@xvirobotics.com';
const BOB = 'bob@xvirobotics.com';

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

async function issueMember(
  k: ServerKit,
  botName: string,
  ownerName = botName,
): Promise<{ token: string; credentialId: string }> {
  const res = await call(k.baseUrl, 'POST', '/admin/credentials/issue', k.adminToken, {
    botName,
    ownerName,
    role: 'member',
  });
  expect(res.status).toBe(201);
  return { token: res.body.token as string, credentialId: res.body.credential.id as string };
}

interface StreamClient {
  reader: ReadableStreamDefaultReader<Uint8Array>;
  abort: () => void;
}

async function openStream(k: ServerKit, conversationId: string, email: string): Promise<StreamClient> {
  const abort = new AbortController();
  aborters.push(abort);
  const res = await fetch(`${k.baseUrl}/api/chat/conversations/${conversationId}/stream`, {
    headers: { 'X-Forwarded-Email': email, Accept: 'text/event-stream' },
    signal: abort.signal,
  });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  return { reader: res.body!.getReader(), abort: () => abort.abort() };
}

/** Read SSE text from the stream until `needle` appears (or the test times out). */
async function readUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  needle: string,
  timeoutMs = 10_000,
): Promise<string> {
  const decoder = new TextDecoder();
  let acc = '';
  const deadline = Date.now() + timeoutMs;
  while (!acc.includes(needle)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`timed out waiting for SSE chunk containing ${needle}; got: ${acc}`);
    const { value, done } = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('read timeout')), remaining)),
    ]);
    if (done) break;
    acc += decoder.decode(value, { stream: true });
  }
  return acc;
}

/** Extract the JSON payloads of SSE frames of the given event name. */
function framesOf(sse: string, event: string): unknown[] {
  const out: unknown[] = [];
  for (const frame of sse.split('\n\n')) {
    if (!frame.startsWith(`event: ${event}\n`)) continue;
    const dataLine = frame.split('\n').find((line) => line.startsWith('data: '));
    if (dataLine) out.push(JSON.parse(dataLine.slice('data: '.length)));
  }
  return out;
}

/**
 * M4 web redesign §C — GET /api/chat/conversations/:id/stream SSE.
 */
describe('chat conversation SSE stream (M4 §C)', () => {
  it('sends an initial snapshot (messages ascending, active runs, files) on connect', async () => {
    kit = await startTestServer('chat-sse-snapshot', { uiAllowedEmails: ['@xvirobotics.com'] });
    const bridge = await issueMember(kit, 'bridge-cred', ALICE);
    kit.handle.agentStore.register({
      botName: 'metabot',
      url: 'http://127.0.0.1:3000',
      visible: true,
      ownerCredentialId: bridge.credentialId,
      ownerName: ALICE,
    });
    const dm = await webJson(kit, 'POST', '/api/chat/conversations/agent-dm', ALICE, { botName: 'metabot' });
    const conversationId = JSON.parse(dm.body).id as string;
    await webJson(kit, 'POST', `/api/chat/conversations/${conversationId}/messages`, ALICE, { content: 'first' });
    await webJson(kit, 'POST', `/api/chat/conversations/${conversationId}/messages`, ALICE, { content: 'second' });
    // A file record so the snapshot's files array is non-empty.
    kit.handle.chatStore.createFile({
      conversationId,
      name: 'note.txt',
      mimeType: 'text/plain',
      storageKey: 'sse-snapshot/note.txt',
      createdBy: ALICE,
    });

    const stream = await openStream(kit, conversationId, ALICE);
    const text = await readUntil(stream.reader, 'event: snapshot');
    const snapshots = framesOf(text, 'snapshot');
    expect(snapshots).toHaveLength(1);
    const snapshot = snapshots[0] as {
      messages: Array<{ content: string }>;
      runs: Array<{ status: string; conversationId: string }>;
      files: Array<{ name: string }>;
    };
    // Messages: latest window, ascending order.
    expect(snapshot.messages.map((m) => m.content)).toEqual(['first', 'second']);
    // Runs: the two DM-triggered runs, queued (active).
    expect(snapshot.runs.length).toBe(2);
    expect(snapshot.runs.every((r) => r.status === 'queued')).toBe(true);
    expect(snapshot.runs.every((r) => r.conversationId === conversationId)).toBe(true);
    expect(snapshot.files).toHaveLength(1);
    expect(snapshot.files[0]!.name).toBe('note.txt');
    stream.abort();
  });

  it('streams message.created / run.updated / run.event after mutations', async () => {
    kit = await startTestServer('chat-sse-live', { uiAllowedEmails: ['@xvirobotics.com'] });
    const bridge = await issueMember(kit, 'bridge-cred', ALICE);
    kit.handle.agentStore.register({
      botName: 'metabot',
      url: 'http://127.0.0.1:3000',
      visible: true,
      ownerCredentialId: bridge.credentialId,
      ownerName: ALICE,
    });
    const dm = await webJson(kit, 'POST', '/api/chat/conversations/agent-dm', ALICE, { botName: 'metabot' });
    const conversationId = JSON.parse(dm.body).id as string;

    const stream = await openStream(kit, conversationId, ALICE);
    const acc = { text: '' };
    const pump = (async () => {
      // Drain the connection for the whole test so no client backpressure.
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await stream.reader.read();
        if (done) return;
        acc.text += decoder.decode(value, { stream: true });
      }
    })();

    // New human message → message.created + run.updated (queued).
    const posted = await webJson(kit, 'POST', `/api/chat/conversations/${conversationId}/messages`, ALICE, {
      content: 'hello over sse',
    });
    const runId = JSON.parse(posted.body).runs[0].id as string;
    await expect.poll(() => acc.text, { timeout: 10_000, interval: 20 }).toContain('"content":"hello over sse"');
    await expect.poll(() => acc.text, { timeout: 10_000, interval: 20 }).toContain('event: run.updated');

    // Agent callback: state transition + streaming event passthrough.
    const state = await call(kit.baseUrl, 'POST', `/api/chat/runs/${runId}/events`, bridge.token, {
      seq: 1,
      kind: 'state',
      payload: {
        status: 'running',
        text: 'working',
        state: {
          toolCalls: [
            { name: 'Bash', status: 'done' },
            { name: 'Bash', status: 'done' },
          ],
        },
      },
    });
    expect(state.status).toBe(200);
    await expect.poll(() => acc.text, { timeout: 10_000, interval: 20 }).toContain('event: run.event');
    // Complete: run.updated(completed) + assistant message.created.
    const complete = await call(kit.baseUrl, 'POST', `/api/chat/runs/${runId}/events`, bridge.token, {
      seq: 2,
      kind: 'complete',
      payload: { content: 'final answer' },
    });
    expect(complete.status).toBe(200);
    await expect.poll(() => acc.text, { timeout: 10_000, interval: 20 }).toContain('"final answer"');

    const messageCreated = framesOf(acc.text, 'message.created');
    expect(
      messageCreated.some((m) => (m as { message: { content: string } }).message.content === 'hello over sse'),
    ).toBe(true);
    expect(messageCreated.some((m) => (m as { message: { content: string } }).message.content === 'final answer')).toBe(
      true,
    );
    expect(
      messageCreated.some(
        (m) =>
          JSON.stringify((m as { message: { toolSummary?: unknown } }).message.toolSummary) ===
          JSON.stringify({ total: 2, items: [{ name: 'Bash', count: 2 }] }),
      ),
    ).toBe(true);
    const runEvents = framesOf(acc.text, 'run.event');
    expect(
      runEvents.some(
        (e) =>
          (e as { runId: string; event: { seq: number } }).runId === runId &&
          (e as { event: { seq: number } }).event.seq === 1,
      ),
    ).toBe(true);
    const runUpdates = framesOf(acc.text, 'run.updated');
    const statuses = runUpdates.map((u) => (u as { run: { status: string } }).run.status);
    expect(statuses).toContain('queued');
    expect(statuses).toContain('running');
    expect(statuses).toContain('completed');
    stream.abort();
    await pump.catch(() => undefined);
  });

  it('removes store listeners when the client disconnects (no leak)', async () => {
    kit = await startTestServer('chat-sse-cleanup', { uiAllowedEmails: ['@xvirobotics.com'] });
    const created = await webJson(kit, 'POST', '/api/chat/conversations', ALICE, { kind: 'group', title: 'room' });
    const conversationId = JSON.parse(created.body).id as string;

    expect(kit.handle.chatStore.events.listenerCount('chat')).toBe(0);
    const stream = await openStream(kit, conversationId, ALICE);
    await readUntil(stream.reader, 'event: snapshot');
    expect(kit.handle.chatStore.events.listenerCount('chat')).toBe(1);
    stream.abort();
    await expect
      .poll(() => kit!.handle.chatStore.events.listenerCount('chat'), { timeout: 10_000, interval: 20 })
      .toBe(0);

    // Reconnect works after a disconnect (listeners cycle cleanly).
    const second = await openStream(kit, conversationId, ALICE);
    await readUntil(second.reader, 'event: snapshot');
    expect(kit.handle.chatStore.events.listenerCount('chat')).toBe(1);
    second.abort();
    await expect
      .poll(() => kit!.handle.chatStore.events.listenerCount('chat'), { timeout: 10_000, interval: 20 })
      .toBe(0);
  });

  it('enforces web identity + participant ACL before streaming', async () => {
    kit = await startTestServer('chat-sse-acl', { uiAllowedEmails: ['@xvirobotics.com'] });
    const created = await webJson(kit, 'POST', '/api/chat/conversations', ALICE, { kind: 'group', title: 'room' });
    const conversationId = JSON.parse(created.body).id as string;

    const outsider = await fetch(`${kit.baseUrl}/api/chat/conversations/${conversationId}/stream`, {
      headers: { 'X-Forwarded-Email': BOB, Accept: 'text/event-stream' },
    });
    expect(outsider.status).toBe(403);
    expect(await outsider.json()).toMatchObject({ error: 'chat_participant_required' });

    const bearer = await fetch(`${kit.baseUrl}/api/chat/conversations/${conversationId}/stream`, {
      headers: { Authorization: `Bearer ${kit.adminToken}`, Accept: 'text/event-stream' },
    });
    expect(bearer.status).toBe(403);
    expect(await bearer.json()).toMatchObject({ error: 'web_identity_required' });

    const missing = await fetch(`${kit.baseUrl}/api/chat/conversations/nope/stream`, {
      headers: { 'X-Forwarded-Email': ALICE, Accept: 'text/event-stream' },
    });
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: 'conversation_not_found' });
  });
});
