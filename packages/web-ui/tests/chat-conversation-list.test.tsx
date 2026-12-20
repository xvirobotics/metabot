// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/lib/api';
import type { ChatConversationSummary } from '../src/lib/chat-api';
import {
  useConversationList,
  type ConversationListClient,
} from '../src/components/chat/use-chat-state';
import { clearUnreadStore, getUnread } from '../src/lib/unread';

afterEach(() => {
  cleanup();
  clearUnreadStore();
});

function makeConversation(id: string, title: string, unread = 0): ChatConversationSummary {
  return {
    id,
    kind: 'group',
    title,
    createdBy: 'me@x.co',
    createdAt: '2026-08-01T00:00:00Z',
    updatedAt: '2026-08-01T00:00:00Z',
    lastMessageAt: null,
    participants: [
      {
        conversationId: id,
        kind: 'user',
        ref: 'me@x.co',
        displayName: 'Me',
        addedBy: 'me@x.co',
        addedAt: '2026-08-01T00:00:00Z',
      },
    ],
    lastMessage: null,
    unreadCount: unread,
    archived: false,
  };
}

function makeClient(overrides: Partial<ConversationListClient> = {}): ConversationListClient {
  return {
    listConversations: vi.fn(async () => ({
      conversations: [makeConversation('c1', 'Standup', 2), makeConversation('c2', 'Builds', 3)],
    })),
    getConversation: vi.fn(),
    renameConversation: vi.fn(),
    setConversationArchived: vi.fn(),
    deleteConversation: vi.fn(),
    addParticipant: vi.fn(),
    removeParticipant: vi.fn(),
    ...overrides,
  } as unknown as ConversationListClient;
}

describe('useConversationList', () => {
  it('loads conversations and publishes the total unread count', async () => {
    const client = makeClient();
    const { result } = renderHook(() => useConversationList({ client, pollMs: 0 }));
    await waitFor(() => expect(result.current.conversations).toHaveLength(2));
    expect(getUnread('chat')).toBe(5);
  });

  it('rename applies optimistically and settles with the server row', async () => {
    const updated = makeConversation('c1', 'Renamed');
    const client = makeClient({
      renameConversation: vi.fn(async () => updated),
    });
    const { result } = renderHook(() => useConversationList({ client, pollMs: 0 }));
    await waitFor(() => expect(result.current.conversations).toHaveLength(2));

    // optimistic title is visible before the promise resolves
    let promise!: Promise<boolean>;
    act(() => {
      promise = result.current.renameConversation('c1', 'Renamed');
    });
    expect(result.current.conversations?.find((c) => c.id === 'c1')?.title).toBe('Renamed');

    await act(async () => {
      expect(await promise).toBe(true);
    });
    expect(result.current.conversations?.find((c) => c.id === 'c1')?.title).toBe('Renamed');
  });

  it('rename rolls back on 403 and reports what happened', async () => {
    const onMutationError = vi.fn();
    const client = makeClient({
      renameConversation: vi.fn(async () => {
        throw new ApiError(403, 'chat_participant_required');
      }),
    });
    const { result } = renderHook(() =>
      useConversationList({ client, pollMs: 0, onMutationError }),
    );
    await waitFor(() => expect(result.current.conversations).toHaveLength(2));

    let ok!: boolean;
    await act(async () => {
      ok = await result.current.renameConversation('c1', 'Forbidden title');
    });
    expect(ok).toBe(false);
    expect(result.current.conversations?.find((c) => c.id === 'c1')?.title).toBe('Standup');
    expect(onMutationError).toHaveBeenCalledOnce();
    expect(onMutationError.mock.calls[0][0]).toContain('Could not rename');
    expect(onMutationError.mock.calls[0][0]).toContain('403');
  });

  it('archive removes the row from the active filter optimistically and rolls back on failure', async () => {
    const onMutationError = vi.fn();
    const client = makeClient({
      setConversationArchived: vi.fn(async () => {
        throw new ApiError(500, 'internal_error');
      }),
    });
    const { result } = renderHook(() =>
      useConversationList({ client, pollMs: 0, onMutationError }),
    );
    await waitFor(() => expect(result.current.conversations).toHaveLength(2));

    let promise!: Promise<boolean>;
    act(() => {
      promise = result.current.setArchived('c1', true);
    });
    // optimistically gone from the Active list
    expect(result.current.conversations?.map((c) => c.id)).toEqual(['c2']);

    await act(async () => {
      expect(await promise).toBe(false);
    });
    expect(result.current.conversations?.map((c) => c.id).sort()).toEqual(['c1', 'c2']);
    expect(onMutationError).toHaveBeenCalledOnce();
  });

  it('markConversationRead zeroes the row and the global badge', async () => {
    const client = makeClient();
    const { result } = renderHook(() => useConversationList({ client, pollMs: 0 }));
    await waitFor(() => expect(getUnread('chat')).toBe(5));

    act(() => result.current.markConversationRead('c2'));
    expect(result.current.conversations?.find((c) => c.id === 'c2')?.unreadCount).toBe(0);
    expect(getUnread('chat')).toBe(2);
  });
});
