// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import { MemoryPath } from '../src/routes/memory-path';
import { api, type DocumentFull, type DocumentSummary, type FolderTreeNode } from '../src/lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  api.folderTree.invalidate();
});

function summary(path: string, title: string, updated: string): DocumentSummary {
  return {
    id: `id-${path}`,
    title,
    folder_id: 'fg',
    path,
    content_type: 'text/markdown',
    tags: [],
    created_by: 'tester',
    created_at: '2026-07-17T00:00:00.000Z',
    updated_at: updated,
  };
}

const TREE: FolderTreeNode = {
  id: 'root',
  name: '/',
  path: '/',
  document_count: 0,
  children: [
    {
      id: 'fg',
      name: 'guides',
      path: '/guides',
      document_count: 2,
      children: [{ id: 'fgs', name: 'sub', path: '/guides/sub', document_count: 0, children: [] }],
    },
  ],
};

const DOC: DocumentFull = {
  ...summary('/ops/runbook', 'Runbook', '2026-07-18T00:00:00.000Z'),
  folder_id: 'fo',
  content: ['Intro paragraph.', '', '## Alpha', '', 'body', '', '### Beta'].join('\n'),
  collaborators: [],
};

function renderPath(initial: string) {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <MemoryPath />
    </MemoryRouter>,
  );
}

describe('MemoryPath — document reader', () => {
  it('opens a complete address-bar link after OAuth-style over-encoding', async () => {
    const calls: string[] = [];
    const path = '/users/floodsung@xvirobotics.com/metabot/可靠性报告';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        calls.push(url);
        if (url.includes('/api/memory/folders/tree')) return Response.json(TREE);
        if (url.includes('/api/memory/documents/')) {
          return Response.json({ ...DOC, path, title: '可靠性报告' });
        }
        if (url.includes('/api/memory/documents')) return Response.json({ documents: [] });
        return new Response('not found', { status: 404 });
      }),
    );

    renderPath(
      '/memory/users/floodsung%2540xvirobotics.com/metabot/%25E5%258F%25AF%25E9%259D%25A0%25E6%2580%25A7%25E6%258A%25A5%25E5%2591%258A',
    );

    await screen.findByRole('heading', { name: '可靠性报告' });
    expect(calls).toContain(
      '/api/memory/documents//users/floodsung@xvirobotics.com/metabot/%E5%8F%AF%E9%9D%A0%E6%80%A7%E6%8A%A5%E5%91%8A',
    );
  });

  it('renders the title block, action bar, TOC anchors and the markdown body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('/api/memory/folders/tree')) return Response.json(TREE);
        if (url.includes('/api/memory/documents/')) return Response.json(DOC);
        if (url.includes('/api/memory/documents')) return Response.json({ documents: [] });
        return new Response('not found', { status: 404 });
      }),
    );

    const { container } = renderPath('/memory/ops/runbook');

    // title block
    await screen.findByRole('heading', { name: 'Runbook' });
    expect(screen.getByText('tester')).toBeTruthy();
    expect(screen.getByText('MD')).toBeTruthy();
    // action bar present (star + menu)
    expect(screen.getByRole('button', { name: 'Add to Favorites' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Document actions' })).toBeTruthy();

    // desktop TOC rail with anchors, and matching heading ids in the body
    const toc = await screen.findByRole('navigation', { name: 'On this page' });
    const links = Array.from(toc.querySelectorAll('a')).map((a) => a.getAttribute('href'));
    expect(links).toEqual(['#alpha', '#beta']);
    expect(container.querySelector('h2#alpha')).toBeTruthy();
    expect(container.querySelector('h3#beta')).toBeTruthy();
  });
});

describe('MemoryPath — folder landing (404 fallback)', () => {
  it('shows subfolders, a sortable document table, and Open in tree', async () => {
    const docs = [
      summary('/guides/old', 'Old Guide', '2026-07-01T00:00:00.000Z'),
      summary('/guides/new', 'New Guide', '2026-07-20T00:00:00.000Z'),
    ];
    const firstPage = [
      ...docs,
      ...Array.from({ length: 98 }, (_, index) =>
        summary(`/guides/filler-${index}`, `Filler ${index}`, '2026-07-10T00:00:00.000Z'),
      ),
    ];
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        calls.push(url);
        if (url.includes('/api/memory/folders/tree')) return Response.json(TREE);
        if (url.includes('/api/memory/documents?')) {
          if (url.includes('offset=100')) {
            return Response.json({
              documents: [summary('/guides/final', 'Final Guide', '2026-06-01T00:00:00.000Z')],
            });
          }
          return Response.json({ documents: firstPage });
        }
        if (url.includes('/api/memory/documents/')) {
          return new Response(JSON.stringify({ error: 'document_not_found' }), { status: 404 });
        }
        if (url.includes('/api/memory/folders/')) {
          return Response.json({ id: 'fg', name: 'guides', path: '/guides', parent_id: null });
        }
        return new Response('not found', { status: 404 });
      }),
    );

    const user = userEvent.setup();
    renderPath('/memory/guides');

    // folder header + subfolder chip (subfolders stream in with the tree fetch)
    await screen.findByRole('heading', { name: 'guides' });
    const sub = await screen.findByRole('link', { name: /sub/ });
    expect(sub.getAttribute('href')).toBe('/memory/guides/sub');

    // documents sorted updated-desc by default (the tree may show the same
    // doc titles in its auto-expanded branch — only DocRows are <a> links)
    await screen.findAllByText('New Guide');
    let texts = screen.getAllByRole('link', { name: /Guide/ }).map((l) => l.textContent ?? '');
    expect(texts[0]).toContain('New Guide');
    expect(texts[1]).toContain('Old Guide');

    // sort toggle flips the order
    await user.click(screen.getByRole('button', { name: /updated newest/ }));
    texts = screen.getAllByRole('link', { name: /Guide/ }).map((l) => l.textContent ?? '');
    expect(texts[0]).toContain('Old Guide');
    expect(texts[1]).toContain('New Guide');

    // focus jump into the tree is wired
    expect(screen.getByRole('button', { name: /Open in tree/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /New document/ })).toBeTruthy();

    expect(calls).toContain('/api/memory/documents?folder_id=fg&limit=100&offset=0');
    expect(calls.some((url) => url.includes('limit=500'))).toBe(false);
    await user.click(screen.getByRole('button', { name: /Load more documents/ }));
    await screen.findByText('Final Guide');
    expect(calls).toContain('/api/memory/documents?folder_id=fg&limit=100&offset=100');
  });
});
