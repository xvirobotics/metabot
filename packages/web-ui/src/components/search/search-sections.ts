/* ============================================================
   search-sections.ts — /search four-section loading (redesign §5.8
   error rules). Every section loads independently and reports its
   own error — a failed section renders what/why/how + Retry instead
   of silently degrading to "no matches" (the legacy bug).

   Server-side: memory (FTS, <mark> snippets), skills (FTS).
   Client-side: t5t projects, agents (filtered locally — the UI says
   so explicitly).

   Memory is paginated ("Load more", MEMORY_PAGE_SIZE per page): extra
   pages append to the section, and a page failure is kept apart from
   the section error so it never wipes already-loaded results.
   ============================================================ */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  api,
  type AgentSummary,
  type ProjectSummary,
  type SearchResult,
  type SkillSearchResult,
} from '../../lib/api';

export type SearchSectionKey = 'memory' | 'skills' | 't5t' | 'agents';

export const SEARCH_SECTION_KEYS: readonly SearchSectionKey[] = ['memory', 'skills', 't5t', 'agents'];

/** t5t and agents match on the client; the UI labels them as such. */
export const CLIENT_SIDE_SECTIONS: ReadonlySet<SearchSectionKey> = new Set(['t5t', 'agents']);

export interface SectionState<T> {
  /** null = still loading. */
  data: T[] | null;
  error: Error | null;
}

export interface MemorySectionState extends SectionState<SearchResult> {
  /** The last page came back full, so a next page may exist. */
  hasMore: boolean;
}

export interface SearchSections {
  memory: MemorySectionState;
  skills: SectionState<SkillSearchResult>;
  t5t: SectionState<ProjectSummary>;
  agents: SectionState<AgentSummary>;
}

/** Memory page size — a full page is the signal that more results exist. */
export const MEMORY_PAGE_SIZE = 20;

/**
 * Pending/error of the "Load more" action, tracked apart from the section
 * error so a failed page fetch keeps the loaded results on screen.
 */
export interface LoadMoreState {
  pending: boolean;
  error: Error | null;
}

export type SearchLoaders = Pick<typeof api, 'searchMemory' | 'searchSkills' | 'getT5tTree' | 'listAgents'>;

function loadingSections(): SearchSections {
  return {
    memory: { data: null, error: null, hasMore: false },
    skills: { data: null, error: null },
    t5t: { data: null, error: null },
    agents: { data: null, error: null },
  };
}

/**
 * Resolve one section to its result list. Throws on failure — the caller
 * records the error on that section only.
 */
export async function runSectionLoader(
  key: SearchSectionKey,
  q: string,
  loaders: SearchLoaders,
): Promise<unknown[]> {
  const needle = q.toLowerCase();
  switch (key) {
    case 'memory':
      return (await loaders.searchMemory(q, MEMORY_PAGE_SIZE)).results;
    case 'skills':
      return (await loaders.searchSkills(q)).skills;
    case 't5t':
      // The tree omits the board's recent-entry/anomaly payload; search only
      // needs project summaries.
      return (await loaders.getT5tTree()).projects.filter((p) =>
        [p.name, p.slug, p.goal, p.bottleneck?.text].some(
          (v) => v != null && v.toLowerCase().includes(needle),
        ),
      );
    case 'agents':
      return (await loaders.listAgents()).agents.filter((agent) =>
        [agent.botName, agent.host, agent.ownerName].some(
          (v) => v != null && v.toLowerCase().includes(needle),
        ),
      );
  }
}

export interface UseSearchSectionsResult {
  sections: SearchSections;
  /** Re-run one section (button per errored section). */
  retry: (key: SearchSectionKey) => void;
  /** Memory-only pagination: fetch the next page and append it. */
  loadMoreMemory: () => void;
  loadMoreMemoryState: LoadMoreState;
}

export function useSearchSections(q: string, loaders: SearchLoaders = api): UseSearchSectionsResult {
  const [sections, setSections] = useState<SearchSections>(loadingSections);
  const [loadMoreMemoryState, setLoadMoreMemoryState] = useState<LoadMoreState>({
    pending: false,
    error: null,
  });
  // Per-section generation counters keep a late response from overwriting a
  // newer retry of the same section.
  const gensRef = useRef<Record<SearchSectionKey, number>>({
    memory: 0,
    skills: 0,
    t5t: 0,
    agents: 0,
  });
  // Latest-state mirrors let loadMoreMemory read the loaded count / pending
  // flag without depending on them (it must stay stable across appends).
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const loadMoreRef = useRef(loadMoreMemoryState);
  loadMoreRef.current = loadMoreMemoryState;

  const start = useCallback(
    (key: SearchSectionKey) => {
      // Computed-key spread over a union key loses per-section element
      // types; the patch is built per key, so narrowing it back is safe.
      const patch = (next: SectionState<unknown> & { hasMore?: boolean }) =>
        setSections((cur) => ({ ...cur, [key]: next }) as SearchSections);
      const gen = ++gensRef.current[key];
      if (key === 'memory') setLoadMoreMemoryState({ pending: false, error: null });
      patch({ data: null, error: null });
      runSectionLoader(key, q, loaders).then(
        (data) => {
          if (gensRef.current[key] !== gen) return;
          patch(
            key === 'memory'
              ? { data, error: null, hasMore: data.length === MEMORY_PAGE_SIZE }
              : { data, error: null },
          );
        },
        (e: unknown) => {
          // 401 already bounced to sign-in inside api.ts.
          if (e instanceof ApiError && e.status === 401) return;
          if (gensRef.current[key] !== gen) return;
          const error = e instanceof Error ? e : new Error(String(e));
          patch({ data: [], error });
        },
      );
    },
    [q, loaders],
  );

  const loadMoreMemory = useCallback(() => {
    const cur = sectionsRef.current.memory;
    if (!cur.data || !cur.hasMore || loadMoreRef.current.pending) return;
    // Not bumping the memory generation: the guard below only discards this
    // response when a fresh start() (new query / retry) supersedes it.
    const gen = gensRef.current.memory;
    setLoadMoreMemoryState({ pending: true, error: null });
    loaders.searchMemory(q, MEMORY_PAGE_SIZE, cur.data.length).then(
      ({ results }) => {
        if (gensRef.current.memory !== gen) return;
        setSections((s) => ({
          ...s,
          memory: {
            data: [...(s.memory.data ?? []), ...results],
            error: null,
            hasMore: results.length === MEMORY_PAGE_SIZE,
          },
        }));
        setLoadMoreMemoryState({ pending: false, error: null });
      },
      (e: unknown) => {
        // 401 already bounced to sign-in inside api.ts.
        if (e instanceof ApiError && e.status === 401) return;
        if (gensRef.current.memory !== gen) return;
        setLoadMoreMemoryState({
          pending: false,
          error: e instanceof Error ? e : new Error(String(e)),
        });
      },
    );
  }, [q, loaders]);

  useEffect(() => {
    if (!q.trim()) {
      setSections(loadingSections());
      setLoadMoreMemoryState({ pending: false, error: null });
      return;
    }
    for (const key of SEARCH_SECTION_KEYS) start(key);
  }, [q, start]);

  return { sections, retry: start, loadMoreMemory, loadMoreMemoryState };
}
