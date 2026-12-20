// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router';
import { Home } from '../src/routes/home';
import { api, type DocumentFull, type FolderTreeNode } from '../src/lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  api.folderTree.invalidate();
});

const TREE: FolderTreeNode = {
  id: 'root',
  name: '/',
  path: '/',
  document_count: 0,
  children: [{ id: 'fa', name: 'alpha', path: '/alpha', document_count: 0, children: [] }],
};

const CREATED: DocumentFull = {
  id: 'new-1',
  title: 'Deploy Runbook',
  folder_id: 'fa',
  path: '/alpha/deploy-runbook',
  content_type: 'text/markdown',
  tags: [],
  created_by: 'tester',
  created_at: '2026-08-01T00:00:00.000Z',
  updated_at: '2026-08-01T00:00:00.000Z',
  content: '',
  collaborators: [],
};

function Probe() {
  const loc = useLocation();
  return <div data-testid="loc">{loc.pathname}</div>;
}

function renderHub() {
  return render(
    <MemoryRouter initialEntries={['/memory']}>
      <Home />
      <Probe />
    </MemoryRouter>,
  );
}

describe('New document dialog', () => {
  it('submits title + chosen folder, toasts, and opens the new document', async () => {
    const user = userEvent.setup();
    const posts: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === 'POST' && url === '/api/memory/documents') {
          posts.push({ url, body: JSON.parse(String(init.body)) });
          return Response.json(CREATED, { status: 201 });
        }
        if (url.includes('/api/memory/folders/tree')) return Response.json(TREE);
        if (url.includes('/api/memory/documents')) return Response.json({ documents: [] });
        return new Response('not found', { status: 404 });
      }),
    );

    renderHub();

    // hub loads (recents is empty → empty state invites the same action)
    await screen.findByText('No documents yet');
    const openButtons = screen.getAllByRole('button', { name: /New document/ });
    expect(openButtons.length).toBeGreaterThanOrEqual(2); // header + empty state
    await user.click(openButtons[0]);

    await screen.findByRole('dialog');
    await user.type(screen.getByLabelText('Title'), 'Deploy Runbook');

    // folder options stream in from the folder tree
    const select = screen.getByLabelText(/Folder/);
    await screen.findByRole('option', { name: '/alpha' });
    await user.selectOptions(select, 'fa');

    await user.click(screen.getByRole('button', { name: 'Create document' }));

    await screen.findByText('Document created');
    expect(posts).toHaveLength(1);
    expect(posts[0].body).toEqual({ title: 'Deploy Runbook', content: '', folder_id: 'fa' });
    expect(screen.getByTestId('loc').textContent).toBe('/memory/alpha/deploy-runbook');
  });

  it('keeps the dialog open with an inline error when the server rejects', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === 'POST') return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403 });
        if (url.includes('/api/memory/folders/tree')) return Response.json(TREE);
        if (url.includes('/api/memory/documents')) return Response.json({ documents: [] });
        return new Response('not found', { status: 404 });
      }),
    );

    renderHub();
    await screen.findByText('No documents yet');
    await user.click(screen.getAllByRole('button', { name: /New document/ })[0]);
    await screen.findByRole('dialog');

    await user.type(screen.getByLabelText('Title'), 'Nope');
    await user.click(screen.getByRole('button', { name: 'Create document' }));

    await screen.findByRole('alert');
    expect(screen.getByRole('alert').textContent).toContain('Could not create the document');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByTestId('loc').textContent).toBe('/memory');
  });
});

describe('Hub views', () => {
  it('switches to the favorites view via ?view=favorites', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('/api/memory/folders/tree')) return Response.json(TREE);
        if (url.includes('/api/memory/favorites')) return Response.json({ documents: [] });
        if (url.includes('/api/memory/documents')) return Response.json({ documents: [] });
        return new Response('not found', { status: 404 });
      }),
    );

    render(
      <MemoryRouter initialEntries={['/memory?view=favorites']}>
        <Home />
        <Probe />
      </MemoryRouter>,
    );

    await screen.findByText('No starred documents');
    // Both the sidebar quick link and the hub tab point at the active view.
    const links = screen.getAllByRole('link', { name: 'Favorites' });
    expect(links.length).toBeGreaterThanOrEqual(2);
    for (const link of links) expect(link.getAttribute('aria-current')).toBe('page');
  });
});
