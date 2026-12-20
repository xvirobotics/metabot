// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { ReaderToolbar } from '../src/components/memory/ReaderToolbar';
import { ToastProvider } from '../src/ui/Toast';
import type { DocumentFull, DocumentSummary } from '../src/lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DOC: DocumentFull = {
  id: 'd1',
  title: 'Runbook',
  folder_id: 'f1',
  path: '/ops/runbook',
  content_type: 'text/markdown',
  tags: [],
  created_by: 'alice',
  created_at: '2026-07-17T00:00:00.000Z',
  updated_at: '2026-07-18T00:00:00.000Z',
  content: '',
  collaborators: ['bot-a'],
  starred: false,
};

function Probe() {
  const loc = useLocation();
  return <div data-testid="loc">{loc.pathname}</div>;
}

function renderToolbar(doc: DocumentFull = DOC, onDocChange = vi.fn()) {
  // Mirror the real parent: star results are merged back into the document.
  function Harness() {
    const [d, setD] = useState(doc);
    return (
      <ReaderToolbar
        doc={d}
        onDocChange={(s: DocumentSummary) => {
          setD((cur) => ({ ...cur, ...s }));
          onDocChange(s);
        }}
      />
    );
  }
  return {
    onDocChange,
    ...render(
      <MemoryRouter initialEntries={[`/memory${doc.path}`]}>
        <ToastProvider>
          <Harness />
          <Probe />
        </ToastProvider>
      </MemoryRouter>,
    ),
  };
}

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      return handler(String(input), init);
    }),
  );
  return calls;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function openActionsMenu(user: ReturnType<typeof userEvent.setup>) {
  screen.getByRole('button', { name: 'Document actions' }).focus();
  await user.keyboard('{Enter}');
  await screen.findByRole('menu');
}

describe('ReaderToolbar — star toggle', () => {
  it('flips optimistically and commits on success', async () => {
    const user = userEvent.setup();
    const gate = deferred<Response>();
    const calls = mockFetch(() => gate.promise);
    const { onDocChange } = renderToolbar();

    const star = screen.getByRole('button', { name: 'Add to Favorites' });
    expect(star.getAttribute('aria-pressed')).toBe('false');

    await user.click(star);
    // optimistic: flipped before the server answers
    expect(screen.getByRole('button', { name: 'Remove from Favorites' }).getAttribute('aria-pressed')).toBe('true');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/memory/documents/d1/star');
    expect(calls[0].init?.method).toBe('PUT');

    gate.resolve(Response.json({ ...DOC, starred: true, starred_at: '2026-08-01T00:00:00.000Z' }));
    await screen.findByText('Added to Favorites');
    expect(onDocChange).toHaveBeenCalledTimes(1);
    expect(onDocChange.mock.calls[0][0].starred).toBe(true);
    expect(screen.getByRole('button', { name: 'Remove from Favorites' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('rolls back and toasts on failure', async () => {
    const user = userEvent.setup();
    const gate = deferred<Response>();
    mockFetch(() => gate.promise);
    const { onDocChange } = renderToolbar();

    await user.click(screen.getByRole('button', { name: 'Add to Favorites' }));
    // optimistic flip while the request is in flight
    expect(screen.getByRole('button', { name: 'Remove from Favorites' }).getAttribute('aria-pressed')).toBe('true');

    gate.resolve(new Response(JSON.stringify({ error: 'boom' }), { status: 500 }));
    await screen.findByText('Could not update Favorites. The request failed — check your connection and try again.');
    // rolled back to the pre-click state
    expect(screen.getByRole('button', { name: 'Add to Favorites' }).getAttribute('aria-pressed')).toBe('false');
    expect(onDocChange).not.toHaveBeenCalled();
  });
});

describe('ReaderToolbar — menu actions', () => {
  it('copies an absolute document URL with the full encoded memory path', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderToolbar({
      ...DOC,
      path: '/users/floodsung@xvirobotics.com/metabot/可靠性 报告 #1?100%',
    });

    await user.click(screen.getByRole('button', { name: 'Copy document link' }));

    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/memory/users/floodsung@xvirobotics.com/metabot/%E5%8F%AF%E9%9D%A0%E6%80%A7%20%E6%8A%A5%E5%91%8A%20%231%3F100%25`,
    );
    await screen.findByText('Document link copied');
  });

  it('copies the entity reference memory:<path> to the clipboard', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderToolbar();

    await openActionsMenu(user);
    await user.keyboard('{Enter}'); // first item: Copy reference

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('memory:/ops/runbook'));
    await screen.findByText('Reference copied — memory:/ops/runbook');
  });

  it('shows collaborators in a dialog', async () => {
    const user = userEvent.setup();
    renderToolbar();

    await openActionsMenu(user);
    await user.keyboard('{ArrowDown}'); // → View collaborators
    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Collaborators');
    expect(dialog.textContent).toContain('@bot-a');
  });

  it('deletes only after typing the document name, then navigates to the parent folder', async () => {
    const user = userEvent.setup();
    const calls = mockFetch(() => Response.json({ ok: true }));
    renderToolbar();

    await openActionsMenu(user);
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowDown}'); // → Delete…
    await user.keyboard('{Enter}');

    await screen.findByRole('dialog');
    const confirm = screen.getByRole('button', { name: 'Delete document' });
    expect(confirm.hasAttribute('disabled')).toBe(true);

    await user.type(screen.getByLabelText('Document name'), 'runbok');
    expect(confirm.hasAttribute('disabled')).toBe(true);

    await user.clear(screen.getByLabelText('Document name'));
    await user.type(screen.getByLabelText('Document name'), 'runbook');
    expect(confirm.hasAttribute('disabled')).toBe(false);

    await user.click(confirm);
    await screen.findByText('Document deleted');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/memory/documents/d1');
    expect(calls[0].init?.method).toBe('DELETE');
    expect(screen.getByTestId('loc').textContent).toBe('/memory/ops');
  });

  it('keeps the dialog open with an inline error when delete fails', async () => {
    const user = userEvent.setup();
    mockFetch(() => new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 }));
    renderToolbar();

    await openActionsMenu(user);
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');
    await screen.findByRole('dialog');

    await user.type(screen.getByLabelText('Document name'), 'runbook');
    await user.click(screen.getByRole('button', { name: 'Delete document' }));

    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('Could not delete the document');
    expect(screen.getByRole('dialog')).toBeTruthy(); // still open
    expect(screen.getByTestId('loc').textContent).toBe('/memory/ops/runbook');
  });
});
