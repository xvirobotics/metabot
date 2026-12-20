// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOAST_DISMISS_MS, ToastProvider, useToast } from '../src/ui/Toast';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Trigger({ title, variant }: { title: string; variant?: 'success' | 'error' }) {
  const { toast } = useToast();
  return (
    <button type="button" onClick={() => toast({ title, variant })}>
      fire
    </button>
  );
}

describe('Toast', () => {
  it('stacks toast titles in a polite live region', () => {
    render(
      <ToastProvider>
        <Trigger title="Project killed" variant="success" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'fire' }));
    expect(screen.getByText('Project killed')).toBeTruthy();
    const liveRegion = document.querySelector('[aria-live="polite"]');
    expect(liveRegion).toBeTruthy();
    expect(liveRegion?.textContent).toContain('Project killed');
  });

  it('auto-dismisses after TOAST_DISMISS_MS', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger title="Entry pushed" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'fire' }));
    expect(screen.getByText('Entry pushed')).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(TOAST_DISMISS_MS + 100);
    });
    expect(screen.queryByText('Entry pushed')).toBeNull();
  });

  it('dismisses immediately via the close button', () => {
    render(
      <ToastProvider>
        <Trigger title="Token issued" />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'fire' }));
    expect(screen.getByText('Token issued')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByText('Token issued')).toBeNull();
  });

  it('useToast throws outside the provider', () => {
    function Bare() {
      useToast();
      return null;
    }
    expect(() => render(<Bare />)).toThrow(/ToastProvider/);
  });
});
