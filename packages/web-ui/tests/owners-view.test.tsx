// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router';
import { bucketTree, flattenAgentsLayer, OwnersView } from '../src/components/memory/OwnersView';
import { api, type FolderTreeNode } from '../src/lib/api';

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
  children: [
    {
      id: 'users',
      name: 'users',
      path: '/users',
      document_count: 0,
      children: [
        {
          id: 'uz',
          name: 'zoe',
          path: '/users/zoe',
          document_count: 2,
          children: [
            {
              id: 'zag',
              name: 'agents',
              path: '/users/zoe/agents',
              document_count: 0,
              children: [
                { id: 'zbot', name: 'bot-1', path: '/users/zoe/agents/bot-1', document_count: 3, children: [] },
              ],
            },
            { id: 'znotes', name: 'notes', path: '/users/zoe/notes', document_count: 1, children: [] },
          ],
        },
        { id: 'ua', name: 'amy', path: '/users/amy', document_count: 1, children: [] },
      ],
    },
    { id: 'shared', name: 'shared', path: '/shared', document_count: 4, children: [] },
  ],
};

describe('bucketTree', () => {
  it('puts Shared / Public first, then users sorted by name', () => {
    const groups = bucketTree(TREE);
    expect(groups.map((g) => g.key)).toEqual(['__shared__', '/users/amy', '/users/zoe']);
    expect(groups[0].docCount).toBe(4);
    expect(groups[1].docCount).toBe(1);
  });

  it('aggregates user doc counts across the flattened agents layer', () => {
    const groups = bucketTree(TREE);
    const zoe = groups.find((g) => g.key === '/users/zoe');
    // 2 user-level + 3 under agents/bot-1 + 1 under notes
    expect(zoe?.docCount).toBe(6);
  });
});

describe('flattenAgentsLayer', () => {
  it('hoists bots out of the agents/ plumbing segment', () => {
    const zoe = TREE.children[0].children[0];
    const flat = flattenAgentsLayer(zoe);
    expect(flat.children.map((c) => c.name)).toEqual(['bot-1', 'notes']);
    expect(flat.children.map((c) => c.path)).toEqual(['/users/zoe/agents/bot-1', '/users/zoe/notes']);
  });

  it('passes non-agents children through untouched', () => {
    const node: FolderTreeNode = {
      id: 'n',
      name: 'n',
      path: '/users/n',
      document_count: 0,
      children: [{ id: 'x', name: 'x', path: '/users/n/x', document_count: 1, children: [] }],
    };
    expect(flattenAgentsLayer(node).children.map((c) => c.name)).toEqual(['x']);
  });
});

describe('OwnersView', () => {
  function mockFetch() {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        calls.push(url);
        if (url.includes('/api/memory/folders/tree')) return Response.json(TREE);
        if (url.includes('/api/memory/documents')) return Response.json({ documents: [] });
        return new Response('not found', { status: 404 });
      }),
    );
    return calls;
  }

  function Probe() {
    const loc = useLocation();
    return <div data-testid="search">{loc.search}</div>;
  }

  it('renders groups, defaults to Shared / Public, and switches via ?owner=', async () => {
    const user = userEvent.setup();
    const calls = mockFetch();
    render(
      <MemoryRouter initialEntries={['/memory?view=owners']}>
        <OwnersView />
        <Probe />
      </MemoryRouter>,
    );

    const shared = await screen.findByRole('button', { name: /Shared \/ Public/ });
    expect(shared.getAttribute('aria-pressed')).toBe('true');

    // eager fetch of the first folder's recent documents (the shared folder)
    await waitFor(() => expect(calls.some((u) => u.includes('folder_id=shared'))).toBe(true));

    await user.click(screen.getByRole('button', { name: /amy/ }));
    expect(screen.getByTestId('search').textContent).toBe('?view=owners&owner=%2Fusers%2Famy');
    expect(screen.getByRole('button', { name: /amy/ }).getAttribute('aria-pressed')).toBe('true');
  });
});
