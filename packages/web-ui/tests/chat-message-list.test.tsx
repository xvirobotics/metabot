// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage } from '../src/lib/api';
import { isNearBottom, MessageList, PIN_THRESHOLD_PX } from '../src/components/chat/MessageList';

afterEach(cleanup);

function makeMessage(id: string): ChatMessage {
  return {
    id,
    conversationId: 'c1',
    kind: 'user',
    senderKind: 'user',
    senderRef: 'me@x.co',
    senderDisplayName: 'Me',
    content: `message ${id}`,
    mentionedAgentRefs: [],
    runId: null,
    createdAt: `2026-08-02T00:00:${id.padStart(2, '0')}Z`,
  };
}

function makeProps(messages: ChatMessage[], overrides: Record<string, unknown> = {}) {
  return {
    conversationId: 'c1',
    messages,
    outgoing: new Map(),
    runsByTrigger: new Map(),
    files: [],
    hasMore: false,
    loadingEarlier: false,
    onLoadEarlier: vi.fn(),
    onEnsureRunEvents: vi.fn(),
    onAnswer: vi.fn(),
    onCancel: vi.fn(),
    onRetryOutgoing: vi.fn(),
    onDismissOutgoing: vi.fn(),
    ...overrides,
  };
}

/** jsdom has no layout — drive the geometry by hand. */
function setGeometry(el: HTMLElement, { scrollHeight }: { scrollHeight: number }) {
  Object.defineProperty(el, 'scrollHeight', { value: scrollHeight, configurable: true });
  Object.defineProperty(el, 'clientHeight', { value: 300, configurable: true });
}

describe('isNearBottom', () => {
  it('accepts positions within the threshold only', () => {
    expect(isNearBottom(700, 300, 1000)).toBe(true);
    expect(isNearBottom(1000 - 300 - PIN_THRESHOLD_PX, 300, 1000)).toBe(true);
    expect(isNearBottom(100, 300, 1000)).toBe(false);
  });
});

describe('MessageList scroll pinning', () => {
  it('pins to the bottom on mount and while the user stays at the bottom', () => {
    const { rerender } = render(<MessageList {...makeProps([makeMessage('1'), makeMessage('2')])} />);
    const el = screen.getByTestId('chat-message-scroller');
    setGeometry(el, { scrollHeight: 1000 });
    el.scrollTop = 700; // user sits at the bottom
    fireEvent.scroll(el);

    rerender(<MessageList {...makeProps([makeMessage('1'), makeMessage('2'), makeMessage('3')])} />);
    expect(el.scrollTop).toBe(1000);
  });

  it('does not move the viewport when the user scrolled up', () => {
    const { rerender } = render(<MessageList {...makeProps([makeMessage('1'), makeMessage('2')])} />);
    const el = screen.getByTestId('chat-message-scroller');
    setGeometry(el, { scrollHeight: 1000 });
    el.scrollTop = 100; // user is reading history
    fireEvent.scroll(el);

    rerender(<MessageList {...makeProps([makeMessage('1'), makeMessage('2'), makeMessage('3')])} />);
    expect(el.scrollTop).toBe(100);
  });

  it('preserves the reading anchor across a Load-earlier prepend', () => {
    const onLoadEarlier = vi.fn();
    const initial = [makeMessage('3'), makeMessage('4')];
    const { rerender } = render(
      <MessageList {...makeProps(initial, { hasMore: true, onLoadEarlier })} />,
    );
    const el = screen.getByTestId('chat-message-scroller');
    setGeometry(el, { scrollHeight: 1000 });
    el.scrollTop = 200;

    fireEvent.click(screen.getByRole('button', { name: /Load earlier/ }));
    expect(onLoadEarlier).toHaveBeenCalledOnce();

    // older page lands above, doubling the content height
    setGeometry(el, { scrollHeight: 2000 });
    rerender(
      <MessageList
        {...makeProps([makeMessage('1'), makeMessage('2'), ...initial], { hasMore: true, onLoadEarlier })}
      />,
    );
    expect(el.scrollTop).toBe(2000 - 1000 + 200);
  });
});
