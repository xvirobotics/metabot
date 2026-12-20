import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatApi } from '../src/lib/chat-api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('chatApi bus session endpoints', () => {
  it('listAgentSessions passes agentId/limit/offset in the query string', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        agentId: 'bot',
        agentName: 'bot',
        sessions: [
          {
            id: 's1',
            agentId: 'bot',
            agentName: 'bot',
            status: 'online',
            createdAt: '2026-10-01T00:00:00Z',
            updatedAt: '2026-10-01T00:00:00Z',
          },
        ],
        total: 1,
        hasMore: false,
        nextOffset: null,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await chatApi.listAgentSessions('bot', { limit: 30, offset: 60 });

    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/messages/sessions?agentId=bot&limit=30&offset=60');
    expect(result.sessions).toHaveLength(1);
    expect(result.hasMore).toBe(false);
  });

  it('listSessionHistory passes sessionId/before in the query string', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        sessionId: 's1',
        agentId: 'bot',
        agentName: 'bot',
        roomId: null,
        sessionStatus: 'resumable',
        messages: [],
        hasMore: true,
        oldestMessageId: 'm9',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await chatApi.listSessionHistory('s1', { limit: 50, before: 'm10' });

    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/messages/history?sessionId=s1&limit=50&before=m10');
    expect(result.hasMore).toBe(true);
    expect(result.oldestMessageId).toBe('m9');
  });

  it('sendSessionMessage posts agentId/sessionId/message to /api/messages', async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        ok: true,
        messageId: 'm1',
        sessionId: 's1',
        runId: 'r1',
        correlationId: 'r1',
        agentId: 'bot',
        agentName: 'bot',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await chatApi.sendSessionMessage({ agentId: 'bot', sessionId: 's1', message: '你好' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/messages');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ agentId: 'bot', sessionId: 's1', message: '你好' });
    expect(result.messageId).toBe('m1');
  });
});
