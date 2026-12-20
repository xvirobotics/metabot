// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { clearUnreadStore, getUnread, setUnread, useUnread } from '../src/lib/unread';

afterEach(() => {
  cleanup();
  clearUnreadStore();
});

describe('unread store', () => {
  it('publishes absolute counts, clamps negatives and clears at zero', () => {
    expect(getUnread('chat')).toBe(0);
    setUnread('chat', 5);
    expect(getUnread('chat')).toBe(5);
    setUnread('chat', -3);
    expect(getUnread('chat')).toBe(0);
    setUnread('chat', 2);
    setUnread('chat', 0);
    expect(getUnread('chat')).toBe(0);
  });

  it('keys are independent', () => {
    setUnread('chat', 3);
    setUnread('t5t', 1);
    expect(getUnread('chat')).toBe(3);
    expect(getUnread('t5t')).toBe(1);
  });
});

function Probe({ ukey }: { ukey: string }) {
  const count = useUnread(ukey);
  return <output data-testid="count">{count}</output>;
}

describe('useUnread', () => {
  it('renders 0 before any publish and re-renders on setUnread', () => {
    render(<Probe ukey="chat" />);
    expect(screen.getByTestId('count').textContent).toBe('0');
    act(() => setUnread('chat', 7));
    expect(screen.getByTestId('count').textContent).toBe('7');
    act(() => setUnread('chat', 0));
    expect(screen.getByTestId('count').textContent).toBe('0');
  });

  it('other keys do not disturb the subscriber', () => {
    render(<Probe ukey="chat" />);
    act(() => setUnread('t5t', 9));
    expect(screen.getByTestId('count').textContent).toBe('0');
  });
});
