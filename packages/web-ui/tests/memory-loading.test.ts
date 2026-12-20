// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { directActiveDocumentPath, FOLDER_DOCUMENT_PAGE_SIZE, mergeDocumentPages } from '../src/components/FolderTree';
import { matchesProject } from '../src/components/t5t/RelatedDocs';
import {
  useSearchSections,
  type SearchLoaders,
  type SearchSections,
} from '../src/components/search/search-sections';
import { api, type DocumentSummary, type ProjectTreeResponse, type SearchResult } from '../src/lib/api';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function summary(id: string, title: string): DocumentSummary {
  return {
    id,
    title,
    folder_id: 'folder-1',
    path: `/shared/${id}`,
    content_type: 'text/markdown',
    tags: [],
    created_by: 'tester',
    created_at: '2026-07-17T00:00:00.000Z',
    updated_at: '2026-07-17T00:00:00.000Z',
  };
}

function searchResult(id = 'memory-1'): SearchResult {
  return {
    id,
    title: 'Fast memory',
    path: `/shared/${id}`,
    content_type: 'text/markdown',
    snippet: 'fast',
    tags: [],
    created_by: 'tester',
    updated_at: '2026-07-17T00:00:00.000Z',
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('bounded MetaMemory navigation', () => {
  it('merges folder pages without duplicates and preserves title ordering', () => {
    const merged = mergeDocumentPages(
      [summary('doc-b', 'Beta'), summary('doc-a', 'Zulu')],
      [summary('doc-a', 'Alpha'), summary('doc-c', 'Gamma')],
    );

    expect(FOLDER_DOCUMENT_PAGE_SIZE).toBe(100);
    expect(merged.map((doc) => `${doc.id}:${doc.title}`)).toEqual(['doc-a:Alpha', 'doc-b:Beta', 'doc-c:Gamma']);
  });

  it('keeps an older active document visible while its folder remains paged', () => {
    const folder = {
      id: 'folder-1',
      name: 'shared',
      path: '/shared',
      children: [{ id: 'child', name: 'child', path: '/shared/child', children: [], document_count: 0 }],
      document_count: 500,
    };

    expect(directActiveDocumentPath(folder, '/shared/older-doc')).toBe('/shared/older-doc');
    expect(directActiveDocumentPath(folder, '/shared/child')).toBeNull();
    expect(directActiveDocumentPath(folder, '/shared/child/doc')).toBeNull();
  });

  it('requests one bounded folder page at the requested visible offset', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        calls.push(String(input));
        return Response.json({ documents: [] });
      }),
    );

    await api.listDocumentsByFolder('folder-1', FOLDER_DOCUMENT_PAGE_SIZE, 100);

    expect(calls).toEqual(['/api/memory/documents?folder_id=folder-1&limit=100&offset=100']);
  });

  it('uses the bounded project filter for tag and historical path relationships', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request) => {
        calls.push(String(input));
        return Response.json({ documents: [] });
      }),
    );

    await api.listProjectDocuments('alpha/core', 100);
    await api.listProjectDocuments('alpha/core', 100, 100);

    expect(calls).toEqual([
      '/api/memory/documents?project=alpha%2Fcore&limit=100',
      '/api/memory/documents?project=alpha%2Fcore&limit=100&offset=100',
    ]);
    expect(matchesProject({ tags: ['T5T:ALPHA'], path: '/shared/a' }, 'alpha')).toBe(true);
    expect(matchesProject({ tags: [], path: '/users/me/t5t/alpha/spec' }, 'alpha')).toBe(true);
    expect(matchesProject({ tags: ['t5t:beta'], path: '/shared/a' }, 'alpha')).toBe(false);
  });
});

describe('independent unified-search sections', () => {
  // loadSearchSections moved with the search rewrite to
  // components/search/search-sections (useSearchSections hook). The
  // contract under test is unchanged: a slow T5T summary must never hold
  // back already-complete Memory results.
  function SectionsProbe({
    loaders,
    onUpdate,
  }: {
    loaders: SearchLoaders;
    onUpdate: (s: SearchSections) => void;
  }) {
    const { sections } = useSearchSections('fast', loaders);
    onUpdate(sections);
    return null;
  }

  it('publishes Memory results before a slow T5T summary finishes', async () => {
    const t5t = deferred<ProjectTreeResponse>();
    const loaders: SearchLoaders = {
      searchMemory: async () => ({ results: [searchResult()] }),
      searchSkills: async () => ({ skills: [] }),
      getT5tTree: () => t5t.promise,
      listAgents: async () => ({ agents: [] }),
    };
    const snapshots: SearchSections[] = [];
    render(createElement(SectionsProbe, { loaders, onUpdate: (s) => snapshots.push(s) }));

    // Flush the resolved memory/skills/agents loaders through React.
    await act(async () => {
      await Promise.resolve();
    });

    const latest = () => snapshots[snapshots.length - 1];
    expect(latest().memory.data?.length).toBe(1);
    expect(latest().t5t.data).toBeNull();

    t5t.resolve({ generatedAt: '', roots: [], projects: [] });
    await act(async () => {
      await t5t.promise;
    });

    expect(latest().t5t.data).toEqual([]);
  });
});
