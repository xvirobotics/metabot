// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatFile, ChatMessage, ChatRun, ChatRunEvent } from '../src/lib/api';
import {
  subscribeConversation,
  type ChatStreamHandlers,
  type EventSourceLike,
} from '../src/lib/chat-stream';

class MockEventSource implements EventSourceLike {
  static instances: MockEventSource[] = [];
  private listeners = new Map<string, Array<(event: MessageEvent<string>) => void>>();
  closed = false;

  constructor(public url: string) {
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    const bucket = this.listeners.get(type) || [];
    bucket.push(listener);
    this.listeners.set(type, bucket);
  }

  close() {
    this.closed = true;
  }

  emit(type: string, payload: unknown) {
    for (const listener of this.listeners.get(type) || []) {
      listener({ data: JSON.stringify(payload) } as MessageEvent<string>);
    }
  }

  emitError() {
    for (const listener of this.listeners.get('error') || []) {
      listener({ data: '' } as MessageEvent<string>);
    }
  }
}

function makeMessage(id: string, content = `msg ${id}`): ChatMessage {
  return {
    id,
    conversationId: 'c1',
    kind: 'user',
    senderKind: 'user',
    senderRef: 'me@x.co',
    senderDisplayName: 'Me',
    content,
    mentionedAgentRefs: [],
    runId: null,
    createdAt: `2026-08-02T00:00:${id.padStart(2, '0')}Z`,
  };
}

function makeRun(id: string, status: ChatRun['status'] = 'running'): ChatRun {
  return {
    id,
    conversationId: 'c1',
    triggerMessageId: 'm1',
    targetAgentRef: 'bot',
    status,
    updatedAt: '2026-08-02T00:01:00Z',
  };
}

function makeFile(id: string): ChatFile {
  return {
    id,
    conversationId: 'c1',
    messageId: null,
    runId: 'r1',
    name: `${id}.txt`,
    mimeType: 'text/plain',
    sizeBytes: 12,
    storageKey: `k-${id}`,
    createdBy: 'bot',
    createdAt: '2026-08-02T00:02:00Z',
  };
}

function makeClient() {
  return {
    listMessages: vi.fn(async () => ({ messages: [makeMessage('1')] })),
    listRuns: vi.fn(async () => ({ runs: [makeRun('r1')] })),
    listRunEvents: vi.fn(async () => ({
      events: [
        {
          runId: 'r1',
          seq: 1,
          kind: 'state',
          payload: { state: { responseText: 'polled text' } },
          createdAt: '2026-08-02T00:03:00Z',
        } satisfies ChatRunEvent,
      ],
    })),
    listFiles: vi.fn(async () => ({ files: [makeFile('f1')] })),
  };
}

function makeHandlers(): ChatStreamHandlers & { calls: Record<string, unknown[][]> } {
  const calls: Record<string, unknown[][]> = {
    snapshot: [],
    message: [],
    runUpdated: [],
    runEvent: [],
    file: [],
    mode: [],
  };
  return {
    calls,
    onSnapshot: (s) => calls.snapshot.push([s]),
    onMessageCreated: (m) => calls.message.push([m]),
    onRunUpdated: (r) => calls.runUpdated.push([r]),
    onRunEvent: (runId, e) => calls.runEvent.push([runId, e]),
    onFileCreated: (f) => calls.file.push([f]),
    onModeChange: (m) => calls.mode.push([m]),
  };
}

describe('subscribeConversation (SSE)', () => {
  beforeEach(() => {
    MockEventSource.instances = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('routes snapshot + incremental frames to the matching handlers', () => {
    const handlers = makeHandlers();
    const client = makeClient();
    const sub = subscribeConversation('c1', handlers, {
      createEventSource: (url) => new MockEventSource(url),
      client,
    });

    const es = MockEventSource.instances[0];
    expect(es.url).toBe('/api/chat/conversations/c1/stream');
    expect(sub.mode()).toBe('sse');

    es.emit('snapshot', { messages: [makeMessage('1')], runs: [makeRun('r1', 'queued')], files: [] });
    es.emit('message.created', { message: makeMessage('2') });
    es.emit('run.updated', { run: makeRun('r1', 'running') });
    es.emit('run.event', {
      runId: 'r1',
      event: { runId: 'r1', seq: 7, kind: 'log', payload: { text: 'hi' }, createdAt: '2026-08-02T00:04:00Z' },
    });
    es.emit('file.created', { file: makeFile('f9') });

    expect(handlers.calls.snapshot).toHaveLength(1);
    expect(handlers.calls.message[0][0]).toMatchObject({ id: '2' });
    expect(handlers.calls.runUpdated[0][0]).toMatchObject({ id: 'r1', status: 'running' });
    expect(handlers.calls.runEvent[0]).toMatchObject(['r1', { seq: 7 }]);
    expect(handlers.calls.file[0][0]).toMatchObject({ id: 'f9' });

    // increments never touch the polling client
    expect(client.listMessages).not.toHaveBeenCalled();
    sub.close();
    expect(es.closed).toBe(true);
  });

  it('degrades to legacy polling after >2 consecutive errors, silently', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const handlers = makeHandlers();
    const client = makeClient();
    const sub = subscribeConversation('c1', handlers, {
      createEventSource: (url) => new MockEventSource(url),
      client,
      pollMs: 1000,
    });

    const es = MockEventSource.instances[0];
    es.emitError();
    es.emitError();
    expect(sub.mode()).toBe('sse');
    expect(client.listMessages).not.toHaveBeenCalled();

    es.emitError(); // third strike → degrade
    expect(sub.mode()).toBe('polling');
    expect(es.closed).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
    expect(handlers.calls.mode[0][0]).toBe('polling');

    // immediate poll + snapshot emission from the legacy endpoints
    await vi.waitFor(() => expect(handlers.calls.snapshot.length).toBeGreaterThan(0));
    const snapshot = handlers.calls.snapshot[0][0] as { messages: ChatMessage[]; runs: ChatRun[]; files: ChatFile[] };
    expect(snapshot.messages).toHaveLength(1);
    expect(snapshot.runs[0].events).toHaveLength(1); // active run events fetched
    expect(snapshot.files).toHaveLength(1);

    sub.close();
  });

  it('keeps polling on the interval once degraded', async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const handlers = makeHandlers();
      const client = makeClient();
      const sub = subscribeConversation('c1', handlers, {
        createEventSource: (url) => new MockEventSource(url),
        client,
        pollMs: 1000,
      });
      const es = MockEventSource.instances[0];
      es.emitError();
      es.emitError();
      es.emitError();

      await vi.advanceTimersByTimeAsync(0); // flush the immediate poll
      expect(client.listMessages).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(3000);
      expect(client.listMessages).toHaveBeenCalledTimes(4);

      sub.close();
      await vi.advanceTimersByTimeAsync(2000);
      expect(client.listMessages).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
    }
  });
});
