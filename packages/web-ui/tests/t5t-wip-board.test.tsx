// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WIPBoard } from '../src/components/t5t/WIPBoard';
import type { WIPBoardColumn, WIPItem, WipStatus } from '../src/lib/api';

afterEach(cleanup);

function wipItem(wipId: string, status: WipStatus = 'queued'): WIPItem {
  return {
    project: 'alpha',
    evaluatorId: 'eval-1',
    wipId,
    description: `Task ${wipId}`,
    status,
    author: 'owner@xvirobotics.com',
    authorCanonical: '',
    replaces: null,
    createdAt: '2026-08-01T00:00:00.000Z',
    docId: `doc-${wipId}`,
  };
}

const COLUMNS: WIPBoardColumn[] = [
  {
    evaluator: {
      project: 'alpha',
      evaluatorId: 'eval-1',
      description: 'Console is shippable',
      met: false,
      seq: 1,
      author: 'owner@xvirobotics.com',
      authorCanonical: '',
      createdAt: '2026-08-01T00:00:00.000Z',
      docId: 'ev1',
    },
    items: [wipItem('w-1'), wipItem('w-2', 'doing')],
  },
];

/**
 * Route-level harness mirroring t5t-project.tsx: optimistic transition in
 * local state, rollback + error signal when the POST rejects.
 */
function Harness() {
  const [columns, setColumns] = useState(COLUMNS);
  const [signal, setSignal] = useState('');
  const onTransition = (item: WIPItem, status: WipStatus) => {
    const prev = columns;
    setColumns((cols) =>
      cols.map((col) => ({
        ...col,
        items: col.items.map((i) => (i.wipId === item.wipId ? { ...i, status } : i)),
      })),
    );
    fetch(`/api/t5t/projects/alpha/wip/${item.wipId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        setSignal('saved');
      })
      .catch(() => {
        setColumns(prev);
        setSignal('rolled back');
      });
  };
  return (
    <>
      <div data-testid="signal">{signal}</div>
      <WIPBoard
        columns={columns}
        canWrite
        onTransition={onTransition}
        onAddWip={() => {}}
        onAddEvaluator={() => {}}
      />
    </>
  );
}

describe('WIPBoard status transitions', () => {
  it('moves an item optimistically and keeps the move when the POST succeeds', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          setTimeout(() => resolve(new Response(JSON.stringify({ ok: true }), { status: 200 })), 30);
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<Harness />);

    // w-1 starts queued: the status badge + tally show it.
    expect(screen.getAllByText('queued').length).toBeGreaterThan(0);
    expect(screen.getByText(/doing 1 · queued 1 · done 0/)).toBeTruthy();

    const trigger = screen.getByRole('button', { name: 'Actions for WIP item w-1' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    expect(menu).toBeTruthy();
    // "Move to queued" is disabled (current status); move to doing instead.
    expect((screen.getByRole('menuitem', { name: 'Move to queued' }) as HTMLElement).getAttribute('aria-disabled')).toBe('true');
    await user.click(screen.getByRole('menuitem', { name: 'Move to doing' }));

    // Optimistic: the tally flips before the request resolves.
    expect(await screen.findByText(/doing 2 · queued 0 · done 0/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/t5t/projects/alpha/wip/w-1',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ status: 'doing' });

    expect(await screen.findByTestId('signal')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('signal').textContent).toBe('saved'));
    // Still moved after the server confirms.
    expect(screen.getByText(/doing 2 · queued 0 · done 0/)).toBeTruthy();
  });

  it('rolls the item back when the POST fails', async () => {
    const user = userEvent.setup();
    let resolveFetch!: (response: Response) => void;
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<Harness />);

    const trigger = screen.getByRole('button', { name: 'Actions for WIP item w-1' });
    trigger.focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await user.click(screen.getByRole('menuitem', { name: 'Move to doing' }));

    // Optimistic flip first…
    expect(await screen.findByText(/doing 2 · queued 0 · done 0/)).toBeTruthy();
    // …then the failure rolls back to the original state.
    resolveFetch(new Response(JSON.stringify({ error: 'owner_required' }), { status: 403 }));
    await waitFor(() => expect(screen.getByTestId('signal').textContent).toBe('rolled back'));
    expect(screen.getByText(/doing 1 · queued 1 · done 0/)).toBeTruthy();
  });
});
