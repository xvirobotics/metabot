// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatApi, type ChatMessage } from '../src/lib/chat-api';
import { BusSessionHistoryView, mergeSessionHistory } from '../src/prototype/pages/Chat';

vi.mock('../src/lib/chat-api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/lib/chat-api')>();
  return {
    ...original,
    chatApi: {
      ...original.chatApi,
      listSessionHistory: vi.fn(),
      sendSessionMessage: vi.fn(),
    },
  };
});

// 真实 Composer 依赖 useRealData / 语音等环境，这里换成直接触发 onSend 的桩
vi.mock('../src/prototype/components/chat/Composer', () => ({
  default: ({ onSend }: { onSend: (text: string) => void }) => (
    <button type="button" onClick={() => onSend('你好')}>
      stub-send
    </button>
  ),
}));

const mockedListSessionHistory = vi.mocked(chatApi.listSessionHistory);
const mockedSendSessionMessage = vi.mocked(chatApi.sendSessionMessage);

function makeMsg(id: string, overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id,
    conversationId: 'room-1',
    kind: 'assistant',
    senderKind: 'agent',
    senderRef: 'bot',
    senderDisplayName: 'bot',
    content: `msg ${id}`,
    mentionedAgentRefs: [],
    runId: null,
    createdAt: '2026-10-01T00:00:00Z',
    ...overrides,
  };
}

function historyPage(messages: ChatMessage[], overrides: Record<string, unknown> = {}) {
  return {
    sessionId: 's1',
    agentId: 'bot',
    agentName: 'bot',
    roomId: 'room-1',
    sessionStatus: 'online' as const,
    messages,
    hasMore: false,
    oldestMessageId: messages[0]?.id ?? null,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  mockedListSessionHistory.mockReset();
  mockedSendSessionMessage.mockReset();
});

describe('mergeSessionHistory', () => {
  it('replaces with the latest page when the user has not paged back, keeping pending local bubbles', () => {
    const local = makeMsg('local-1', { kind: 'user', content: '发送中' });
    const merged = mergeSessionHistory([makeMsg('m1'), local], [makeMsg('m1'), makeMsg('m2')], false);
    expect(merged.map((m) => m.id)).toEqual(['m1', 'm2', 'local-1']);
  });

  it('only appends unseen tail messages once the user has paged back', () => {
    const current = [makeMsg('m0'), makeMsg('m1')];
    const merged = mergeSessionHistory(current, [makeMsg('m1'), makeMsg('m2')], true);
    expect(merged.map((m) => m.id)).toEqual(['m0', 'm1', 'm2']);
    // 已翻页时最新的重排/替换不影响现有列表
    const again = mergeSessionHistory(merged, [makeMsg('m2')], true);
    expect(again.map((m) => m.id)).toEqual(['m0', 'm1', 'm2']);
  });

  it('dedupes a swapped local bubble once the server copy carries the same id', () => {
    const swapped = makeMsg('m2', { kind: 'user', content: '你好' });
    const merged = mergeSessionHistory([makeMsg('m1'), swapped], [makeMsg('m1'), makeMsg('m2')], true);
    expect(merged.map((m) => m.id)).toEqual(['m1', 'm2']);
  });
});

describe('BusSessionHistoryView sending', () => {
  it('shows the session title in the header once history loads', async () => {
    mockedListSessionHistory.mockResolvedValue(historyPage([makeMsg('m1')], { sessionTitle: '排查线上告警' }));

    render(<BusSessionHistoryView agent="bot" sessionId="abcdefgh-1234" onBack={() => undefined} />);

    await screen.findByText(/排查线上告警 · 在线/);
  });

  it('sends via POST /api/messages and shows the optimistic bubble', async () => {
    mockedListSessionHistory.mockResolvedValue(historyPage([makeMsg('m1')]));
    mockedSendSessionMessage.mockResolvedValue({
      ok: true,
      messageId: 'm2',
      sessionId: 's1',
      runId: 'r1',
      correlationId: 'r1',
      agentId: 'bot',
      agentName: 'bot',
    });

    render(<BusSessionHistoryView agent="bot" sessionId="s1" onBack={() => undefined} />);
    await screen.findByText('msg m1');

    await userEvent.click(screen.getByText('stub-send'));

    expect(mockedSendSessionMessage).toHaveBeenCalledWith({ agentId: 'bot', sessionId: 's1', message: '你好' });
    await screen.findByText('你好');
    await waitFor(() => expect(screen.queryByText('发送中…')).toBeNull());
  });

  it('marks a failed send and retries it', async () => {
    mockedListSessionHistory.mockResolvedValue(historyPage([makeMsg('m1')]));
    mockedSendSessionMessage.mockRejectedValueOnce(new Error('session_offline')).mockResolvedValueOnce({
      ok: true,
      messageId: 'm2',
      sessionId: 's1',
      runId: 'r1',
      correlationId: 'r1',
      agentId: 'bot',
      agentName: 'bot',
    });

    render(<BusSessionHistoryView agent="bot" sessionId="s1" onBack={() => undefined} />);
    await screen.findByText('msg m1');
    await userEvent.click(screen.getByText('stub-send'));

    await screen.findByText('发送失败 · session_offline');
    await userEvent.click(screen.getByText('重试'));

    await waitFor(() => expect(mockedSendSessionMessage).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByText(/发送失败/)).toBeNull());
    expect(screen.getByText('你好')).toBeTruthy();
  });
});
