// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router';
import { FolderTree } from '../src/components/FolderTree';
import { api, type DocumentSummary, type FolderTreeNode } from '../src/lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

beforeEach(() => {
  // folderTree is a module-level 30s memo — reset between scenarios.
  api.folderTree.invalidate();
});

function doc(path: string, title: string): DocumentSummary {
  return {
    id: `id-${path}`,
    title,
    folder_id: 'fa',
    path,
    content_type: 'text/markdown',
    tags: [],
    created_by: 'tester',
    created_at: '2026-07-17T00:00:00.000Z',
    updated_at: '2026-07-17T00:00:00.000Z',
  };
}

const TREE: FolderTreeNode = {
  id: 'root',
  name: '/',
  path: '/',
  document_count: 0,
  children: [
    { id: 'fa', name: 'alpha', path: '/alpha', document_count: 2, children: [] },
    {
      id: 'fb',
      name: 'beta',
      path: '/beta',
      document_count: 0,
      children: [{ id: 'fbc', name: 'child', path: '/beta/child', document_count: 0, children: [] }],
    },
  ],
};

const ALPHA_DOCS = [doc('/alpha/doc-one', 'Doc One'), doc('/alpha/doc-two', 'Doc Two')];

function mockFetch(handler: (url: string, init?: RequestInit) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => handler(String(input), init)),
  );
}

function mockTreeFetch() {
  mockFetch((url) => {
    if (url.includes('/api/memory/folders/tree')) return Response.json(TREE);
    if (url.includes('folder_id=fa')) return Response.json({ documents: ALPHA_DOCS });
    if (url.includes('/api/memory/documents')) return Response.json({ documents: [] });
    return new Response('not found', { status: 404 });
  });
}

function Probe() {
  const loc = useLocation();
  return <div data-testid="loc">{loc.pathname}</div>;
}

function renderTree(initialPath = '/memory') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <FolderTree />
      <Probe />
    </MemoryRouter>,
  );
}

function treeItems(): HTMLElement[] {
  return screen.getAllByRole('treeitem');
}

function rowByText(text: string): HTMLElement {
  const el = screen.getByText(text).closest('[role="treeitem"]');
  if (!el) throw new Error(`no treeitem containing "${text}"`);
  return el as HTMLElement;
}

describe('FolderTree — ARIA treeview structure', () => {
  it('exposes role=tree with treeitems, aria-expanded and a single tabbable row', async () => {
    mockTreeFetch();
    renderTree();

    const tree = await screen.findByRole('tree');
    expect(tree.getAttribute('aria-label')).toBe('Memory folders');

    // Root auto-expands; its two children are visible, their subtrees closed.
    expect(treeItems().map((el) => el.getAttribute('data-tree-path'))).toEqual(['/', '/alpha', '/beta']);
    expect(rowByText('alpha').getAttribute('aria-expanded')).toBe('false');
    expect(rowByText('/').getAttribute('aria-expanded')).toBe('true');

    // Roving tabindex: the active path ('/') is the only tabbable row.
    expect(rowByText('/').getAttribute('tabindex')).toBe('0');
    expect(rowByText('alpha').getAttribute('tabindex')).toBe('-1');
    expect(rowByText('beta').getAttribute('tabindex')).toBe('-1');
  });
});

describe('FolderTree — keyboard navigation', () => {
  it('handles the first ArrowRight in the commit that makes the row visible', async () => {
    mockTreeFetch();
    let pressed = false;
    const observer = new MutationObserver(() => {
      if (pressed) return;
      const alpha = document.querySelector<HTMLElement>('[data-tree-path="/alpha"]');
      if (!alpha) return;
      pressed = true;
      alpha.focus();
      fireEvent.keyDown(alpha, { key: 'ArrowRight' });
    });
    observer.observe(document.body, { childList: true, subtree: true });

    try {
      renderTree();
      expect(await screen.findByText('Doc One')).toBeTruthy();
      expect(pressed).toBe(true);
      expect(rowByText('alpha').getAttribute('aria-expanded')).toBe('true');
    } finally {
      observer.disconnect();
    }
  });

  it('ArrowDown/ArrowUp move focus across visible rows', async () => {
    mockTreeFetch();
    renderTree();
    await screen.findByRole('tree');

    const root = rowByText('/');
    root.focus();

    fireEvent.keyDown(root, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rowByText('alpha'));

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rowByText('beta'));

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(rowByText('alpha'));
  });

  it('ArrowRight opens a closed folder; a second ArrowRight steps into it', async () => {
    mockTreeFetch();
    renderTree();
    await screen.findByRole('tree');

    const alpha = rowByText('alpha');
    alpha.focus();
    fireEvent.keyDown(alpha, { key: 'ArrowRight' });
    expect(rowByText('alpha').getAttribute('aria-expanded')).toBe('true');

    // Lazy-loaded documents appear as treeitems under the folder.
    const docOne = await screen.findByText('Doc One');
    expect(treeItems().map((el) => el.getAttribute('data-tree-path'))).toEqual([
      '/',
      '/alpha',
      '/alpha/doc-one',
      '/alpha/doc-two',
      '/beta',
    ]);
    expect(docOne.closest('[role="treeitem"]')?.getAttribute('aria-expanded')).toBe(null);

    fireEvent.keyDown(rowByText('alpha'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(rowByText('Doc One'));
  });

  it('ArrowLeft collapses an open folder, then jumps to the parent row', async () => {
    mockTreeFetch();
    renderTree();
    await screen.findByRole('tree');

    const alpha = rowByText('alpha');
    alpha.focus();
    fireEvent.keyDown(alpha, { key: 'ArrowRight' });
    await screen.findByText('Doc One');

    // From the doc leaf: ArrowLeft jumps to the parent folder.
    const docTwo = rowByText('Doc Two');
    docTwo.focus();
    fireEvent.keyDown(docTwo, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(rowByText('alpha'));

    // On the open folder: ArrowLeft collapses it.
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowLeft' });
    expect(rowByText('alpha').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('Doc One')).toBeNull();
  });

  it('repeatedly collapses and expands without duplicating document loads', async () => {
    let documentLoads = 0;
    mockFetch((url) => {
      if (url.includes('/api/memory/folders/tree')) return Response.json(TREE);
      if (url.includes('folder_id=fa')) {
        documentLoads++;
        return Response.json({ documents: ALPHA_DOCS });
      }
      if (url.includes('/api/memory/documents')) return Response.json({ documents: [] });
      return new Response('not found', { status: 404 });
    });
    renderTree();
    await screen.findByRole('tree');

    const alpha = rowByText('alpha');
    for (let cycle = 0; cycle < 3; cycle++) {
      fireEvent.keyDown(alpha, { key: 'ArrowRight' });
      expect(rowByText('alpha').getAttribute('aria-expanded')).toBe('true');
      expect(await screen.findByText('Doc One')).toBeTruthy();
      fireEvent.keyDown(alpha, { key: 'ArrowLeft' });
      expect(rowByText('alpha').getAttribute('aria-expanded')).toBe('false');
      expect(screen.queryByText('Doc One')).toBeNull();
    }
    expect(documentLoads).toBe(1);
  });

  it('Enter navigates to the focused document', async () => {
    mockTreeFetch();
    renderTree();
    await screen.findByRole('tree');

    fireEvent.keyDown(rowByText('alpha'), { key: 'ArrowRight' });
    const docOne = await screen.findByText('Doc One');
    const docRow = docOne.closest('[role="treeitem"]') as HTMLElement;
    docRow.focus();
    fireEvent.keyDown(docRow, { key: 'Enter' });

    expect(screen.getByTestId('loc').textContent).toBe('/memory/alpha/doc-one');
  });

  it('Enter on a folder row navigates to the folder page', async () => {
    mockTreeFetch();
    renderTree();
    await screen.findByRole('tree');

    const beta = rowByText('beta');
    beta.focus();
    fireEvent.keyDown(beta, { key: 'Enter' });
    expect(screen.getByTestId('loc').textContent).toBe('/memory/beta');
  });

  it('roving tabindex follows focus', async () => {
    mockTreeFetch();
    renderTree();
    await screen.findByRole('tree');

    const alpha = rowByText('alpha');
    alpha.focus();
    await waitFor(() => expect(rowByText('alpha').getAttribute('tabindex')).toBe('0'));
    expect(rowByText('/').getAttribute('tabindex')).toBe('-1');
  });
});

describe('FolderTree — interaction lifecycle', () => {
  it('keeps mouse disclosure toggling separate from row navigation', async () => {
    mockTreeFetch();
    renderTree();
    await screen.findByRole('tree');

    const alpha = rowByText('alpha');
    const disclosure = alpha.querySelector<HTMLElement>('[data-tree-toggle="true"]');
    expect(disclosure).toBeTruthy();
    fireEvent.click(disclosure!);
    expect(rowByText('alpha').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('loc').textContent).toBe('/memory');

    fireEvent.click(alpha);
    expect(screen.getByTestId('loc').textContent).toBe('/memory/alpha');
  });

  it('does not retain interactive behavior after unmount', async () => {
    let documentLoads = 0;
    mockFetch((url) => {
      if (url.includes('/api/memory/folders/tree')) return Response.json(TREE);
      if (url.includes('folder_id=fa')) {
        documentLoads++;
        return Response.json({ documents: ALPHA_DOCS });
      }
      return new Response('not found', { status: 404 });
    });
    const rendered = renderTree();
    await screen.findByRole('tree');
    const alpha = rowByText('alpha');
    const disclosure = alpha.querySelector<HTMLElement>('[data-tree-toggle="true"]');
    expect(disclosure).toBeTruthy();

    rendered.unmount();
    disclosure!.click();
    alpha.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await Promise.resolve();

    expect(documentLoads).toBe(0);
  });

  it('does not register row-local command listeners across rerenders', async () => {
    const addEventListener = vi.spyOn(EventTarget.prototype, 'addEventListener');
    mockTreeFetch();
    renderTree();
    await screen.findByRole('tree');

    const alpha = rowByText('alpha');
    alpha.focus();
    fireEvent.keyDown(alpha, { key: 'ArrowRight' });
    await screen.findByText('Doc One');
    fireEvent.keyDown(alpha, { key: 'ArrowLeft' });
    fireEvent.keyDown(alpha, { key: 'ArrowRight' });
    await screen.findByText('Doc One');

    const rowCommandRegistrations = addEventListener.mock.calls.filter(
      ([type]) => type === 'tree:toggle' || type === 'tree:activate',
    );
    expect(rowCommandRegistrations).toHaveLength(0);
  });
});

describe('FolderTree — lazy loading', () => {
  it('pages documents via the load-more row (Enter works too)', async () => {
    const bigFolder: FolderTreeNode = {
      id: 'fbig',
      name: 'big',
      path: '/big',
      document_count: 150,
      children: [],
    };
    const tree: FolderTreeNode = { id: 'root', name: '/', path: '/', document_count: 0, children: [bigFolder] };
    const pageOne = Array.from({ length: 100 }, (_, i) => doc(`/big/doc-${String(i).padStart(3, '0')}`, `Doc ${i}`));
    const pageTwo = Array.from({ length: 50 }, (_, i) =>
      doc(`/big/doc-1${String(i).padStart(2, '0')}`, `Doc ${100 + i}`),
    );
    const calls: string[] = [];

    mockFetch((url) => {
      if (url.includes('/api/memory/folders/tree')) return Response.json(tree);
      if (url.includes('folder_id=fbig')) {
        calls.push(url);
        if (url.includes('offset=100')) return Response.json({ documents: pageTwo });
        return Response.json({ documents: pageOne });
      }
      return new Response('not found', { status: 404 });
    });

    renderTree();
    await screen.findByRole('tree');

    fireEvent.keyDown(rowByText('big'), { key: 'ArrowRight' });
    const loadMore = await screen.findByText('load more…');
    expect(calls).toEqual(['/api/memory/documents?folder_id=fbig&limit=100&offset=0']);

    const loadRow = loadMore.closest('[role="treeitem"]') as HTMLElement;
    loadRow.focus();
    fireEvent.keyDown(loadRow, { key: 'Enter' });
    await waitFor(() =>
      expect(calls).toEqual([
        '/api/memory/documents?folder_id=fbig&limit=100&offset=0',
        '/api/memory/documents?folder_id=fbig&limit=100&offset=100',
      ]),
    );
    // Second page merged: the load-more row is gone.
    await waitFor(() => expect(screen.queryByText('load more…')).toBeNull());
  });
});
