// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatApi, type MessageSession } from '../src/lib/chat-api';
import BusSessionList from '../src/prototype/components/chat/BusSessionList';

vi.mock('../src/lib/chat-api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/lib/chat-api')>();
  return {
    ...original,
    chatApi: {
      ...original.chatApi,
      listAgentSessions: vi.fn(),
    },
  };
});

const mockedListAgentSessions = vi.mocked(chatApi.listAgentSessions);

function makeSession(id: string, overrides: Partial<MessageSession> = {}): MessageSession {
  return {
    id,
    agentId: 'bot',
    agentName: 'bot',
    status: 'online',
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-01T00:00:00Z',
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  mockedListAgentSessions.mockReset();
});

describe('BusSessionList', () => {
  it('renders sessions with title/status and fires onSelect', async () => {
    mockedListAgentSessions.mockResolvedValue({
      agentId: 'bot',
      agentName: 'bot',
      sessions: [
        makeSession('session-abcdef-1', { title: '排查线上告警', status: 'resumable' }),
        makeSession('abcdefgh-0000-2', { status: 'offline' }),
      ],
      total: 2,
      hasMore: false,
      nextOffset: null,
    });
    const onSelect = vi.fn();

    render(<BusSessionList agent="bot" onSelect={onSelect} onNewSession={() => undefined} />);

    await screen.findByText('排查线上告警');
    // 无 title 时回退到 session id 前 8 位
    expect(screen.getByText('abcdefgh')).toBeTruthy();
    expect(screen.getByText('可恢复')).toBeTruthy();
    expect(screen.getByText('离线')).toBeTruthy();
    expect(mockedListAgentSessions).toHaveBeenCalledWith('bot', { limit: 30, offset: 0 });

    await userEvent.click(screen.getByText('排查线上告警'));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'session-abcdef-1' }));
  });

  it('shows the empty state with a 发起新会话 entry', async () => {
    mockedListAgentSessions.mockResolvedValue({
      agentId: 'bot',
      agentName: 'bot',
      sessions: [],
      total: 0,
      hasMore: false,
      nextOffset: null,
    });
    const onNewSession = vi.fn();

    render(<BusSessionList agent="bot" onSelect={() => undefined} onNewSession={onNewSession} />);

    await screen.findByText('暂无会话');
    await userEvent.click(screen.getAllByText('发起新会话')[1]);
    expect(onNewSession).toHaveBeenCalledOnce();
  });

  it('loads more pages via nextOffset', async () => {
    mockedListAgentSessions
      .mockResolvedValueOnce({
        agentId: 'bot',
        agentName: 'bot',
        sessions: [makeSession('s1', { title: '第一页' })],
        total: 2,
        hasMore: true,
        nextOffset: 30,
      })
      .mockResolvedValueOnce({
        agentId: 'bot',
        agentName: 'bot',
        sessions: [makeSession('s2', { title: '第二页' })],
        total: 2,
        hasMore: false,
        nextOffset: null,
      });

    render(<BusSessionList agent="bot" onSelect={() => undefined} onNewSession={() => undefined} />);

    await screen.findByText('第一页');
    await userEvent.click(screen.getByText('加载更多'));
    await screen.findByText('第二页');
    expect(mockedListAgentSessions).toHaveBeenLastCalledWith('bot', { limit: 30, offset: 30 });
    await waitFor(() => expect(screen.queryByText('加载更多')).toBeNull());
  });
});
