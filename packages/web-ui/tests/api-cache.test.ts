import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('T5T summary cache invalidation', () => {
  it('refetches board and tree after a project is killed', async () => {
    let killed = false;
    const calls = new Map<string, number>();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const path = String(input);
        calls.set(path, (calls.get(path) ?? 0) + 1);
        if (path.endsWith('/kill')) {
          killed = true;
          return Response.json({ slug: 'alpha', status: 'killed' });
        }
        if (path === '/api/t5t/tree') {
          return Response.json({
            generatedAt: '',
            roots: [],
            projects: [{ slug: 'alpha', status: killed ? 'killed' : 'green' }],
          });
        }
        if (path === '/api/t5t/board') {
          return Response.json({
            generatedAt: '',
            recentEntries: [],
            anomalies: [],
            projects: [{ slug: 'alpha', status: killed ? 'killed' : 'green' }],
          });
        }
        throw new Error(`unexpected request: ${path}`);
      }),
    );

    const firstTree = await api.getT5tTree();
    const firstBoard = await api.getT5tBoard();
    await api.getT5tTree();
    await api.getT5tBoard();
    expect(firstTree.projects[0].status).toBe('green');
    expect(firstBoard.projects[0].status).toBe('green');
    expect(calls.get('/api/t5t/tree')).toBe(1);
    expect(calls.get('/api/t5t/board')).toBe(1);

    await api.killT5tProject('alpha');

    const refreshedTree = await api.getT5tTree();
    const refreshedBoard = await api.getT5tBoard();
    expect(refreshedTree.projects[0].status).toBe('killed');
    expect(refreshedBoard.projects[0].status).toBe('killed');
    expect(calls.get('/api/t5t/tree')).toBe(2);
    expect(calls.get('/api/t5t/board')).toBe(2);
  });
});

describe('Memory document pagination', () => {
  it('loads every page for an expanded folder instead of truncating at 500', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        const path = String(input);
        calls.push(path);
        if (path === '/api/memory/documents?limit=500&offset=0&folder_id=folder-1') {
          return Response.json({
            documents: Array.from({ length: 500 }, (_, index) => ({
              id: `doc-${String(index).padStart(3, '0')}`,
              updated_at: '2026-08-04T00:00:00.000Z',
            })),
          });
        }
        if (
          path ===
          '/api/memory/documents?limit=500&offset=0&before_updated_at=2026-08-04T00%3A00%3A00.000Z&before_id=doc-499&folder_id=folder-1'
        ) {
          return Response.json({ documents: [{ id: 'doc-500' }] });
        }
        throw new Error(`unexpected request: ${path}`);
      }),
    );

    const { documents } = await api.listAllDocumentsByFolder('folder-1');

    expect(documents).toHaveLength(501);
    expect(documents[500].id).toBe('doc-500');
    expect(calls).toEqual([
      '/api/memory/documents?limit=500&offset=0&folder_id=folder-1',
      '/api/memory/documents?limit=500&offset=0&before_updated_at=2026-08-04T00%3A00%3A00.000Z&before_id=doc-499&folder_id=folder-1',
    ]);
  });
});

describe('Agent registry loading', () => {
  it('requests stale rows so the Console can render offline agents', async () => {
    const fetchMock = vi.fn(async () => Response.json({ agents: [] }));
    vi.stubGlobal('fetch', fetchMock);

    await api.listAgents();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/agents?includeStale=1',
      expect.objectContaining({ credentials: 'same-origin' }),
    );
  });
});
