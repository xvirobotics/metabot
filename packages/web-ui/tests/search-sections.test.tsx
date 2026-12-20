// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type ProjectSummary } from '../src/lib/api';
import { Search } from '../src/routes/search';
import { runSectionLoader } from '../src/components/search/search-sections';

afterEach(cleanup);

function project(partial: Partial<ProjectSummary> & { slug: string }): ProjectSummary {
  return {
    name: partial.slug,
    leaderEmail: null,
    allowedUsers: [],
    collaborators: [],
    status: 'green',
    killCriteria: null,
    parentSlug: null,
    order: 0,
    goal: null,
    bottleneck: null,
    evaluators: [],
    lastPush: null,
    lastAuthor: null,
    ...partial,
  };
}

function memoryResults(prefix: string, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${i}`,
    title: `${prefix} note ${i}`,
    path: `/notes/${prefix}-${i}`,
    content_type: 'text/markdown',
    snippet: `the <mark>foo</mark> ${prefix} note ${i}`,
    tags: [],
    created_by: 'a@x.com',
    updated_at: '2026-07-01T00:00:00Z',
  }));
}

function okLoaders() {
  return {
    searchMemory: vi.fn().mockResolvedValue({
      results: [
        {
          id: 'd1',
          title: 'foo roadmap',
          path: '/notes/foo-roadmap',
          content_type: 'text/markdown',
          snippet: 'the <mark>foo</mark> roadmap',
          tags: [],
          created_by: 'a@x.com',
          updated_at: '2026-07-01T00:00:00Z',
        },
      ],
    }),
    searchSkills: vi.fn().mockResolvedValue({
      skills: [
        {
          id: 's1',
          name: 'foo-pdf',
          description: 'PDF tools',
          version: 2,
          author: 'a',
          visibility: 'published',
          contentHash: 'sha',
          tags: [],
          publishedAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-02T00:00:00Z',
          snippet: 'handles <mark>foo</mark> pdfs',
        },
      ],
    }),
    getT5tTree: vi.fn().mockResolvedValue({
      generatedAt: '2026-08-01T00:00:00Z',
      roots: [],
      projects: [
        project({ slug: 'foo-web', name: 'foo web redesign', goal: 'ship the new console' }),
        project({ slug: 'bar-api', name: 'bar api' }),
      ],
    }),
    listAgents: vi.fn().mockResolvedValue({
      agents: [
        {
          botName: 'foo-bot',
          url: 'https://foo.example.com',
          host: '10.0.0.2',
          visible: true,
          ownerName: 'alice@x.com',
          lastSeenAt: '2026-08-01T00:00:00Z',
        },
        {
          botName: 'unrelated',
          url: 'https://u.example.com',
          host: '10.0.0.3',
          visible: false,
          lastSeenAt: '2026-08-01T00:00:00Z',
        },
      ],
    }),
  };
}

function renderSearch(loaders: ReturnType<typeof okLoaders>) {
  return render(
    <MemoryRouter initialEntries={['/search?q=foo']}>
      <Search loaders={loaders} />
    </MemoryRouter>,
  );
}

describe('Search four sections', () => {
  it('renders all four sections with results, links and server-side mark highlight', async () => {
    const loaders = okLoaders();
    const { container } = renderSearch(loaders);

    // memory: server FTS, mark preserved
    expect(await screen.findByRole('link', { name: /foo roadmap/ })).toBeTruthy();
    const mark = container.querySelector('mark');
    expect(mark?.textContent).toBe('foo');

    // skills
    const skillLink = await screen.findByRole('link', { name: /foo-pdf/ });
    expect(skillLink.getAttribute('href')).toBe('/skills/foo-pdf');

    // t5t: only the client-side-matching project, labelled as client-side
    expect(await screen.findByRole('link', { name: /foo web redesign/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /bar api/ })).toBeNull();

    // agents: only the matching bot, links to the agent DM
    const agentLink = await screen.findByRole('link', { name: /@foo-bot/ });
    expect(agentLink.getAttribute('href')).toBe('/chat?agent=foo-bot');
    expect(screen.queryByText('@unrelated')).toBeNull();

    // t5t + agents carry the client-side note (memory/skills do not)
    expect(screen.getAllByText('client-side match')).toHaveLength(2);
  });

  it('keeps an errored section independent: error + retry there, results elsewhere', async () => {
    const loaders = okLoaders();
    loaders.searchMemory = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(500, 'search_index_broken'))
      .mockResolvedValueOnce({ results: [] });
    renderSearch(loaders);

    // memory section failed → its own alert with what/why/how + Retry
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/500 search_index_broken/)).toBeTruthy();
    expect(screen.getByText(/the other sections are unaffected/i)).toBeTruthy();

    // the other sections still resolve (no silent "no matches" swap)
    expect(await screen.findByRole('link', { name: /foo-pdf/ })).toBeTruthy();
    expect(await screen.findByRole('link', { name: /@foo-bot/ })).toBeTruthy();

    // retry re-runs only that loader
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(loaders.searchMemory).toHaveBeenCalledTimes(2);
    });
    expect(loaders.searchSkills).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('No memory matches')).toBeTruthy();
  });
});

describe('runSectionLoader client-side filters', () => {
  it('filters t5t projects by name/slug/goal and agents by botName/host/owner', async () => {
    const loaders = okLoaders();
    const t5t = (await runSectionLoader('t5t', 'console', loaders)) as ProjectSummary[];
    expect(t5t.map((p) => p.slug)).toEqual(['foo-web']); // matched via goal text
    const agents = (await runSectionLoader('agents', 'alice', loaders)) as { botName: string }[];
    expect(agents.map((a) => a.botName)).toEqual(['foo-bot']); // matched via ownerName
  });
});

describe('Search memory load more', () => {
  it('appends a second page at offset = loaded count, then hides the button on a short page', async () => {
    const loaders = okLoaders();
    loaders.searchMemory = vi
      .fn()
      .mockResolvedValueOnce({ results: memoryResults('p1', 20) })
      .mockResolvedValueOnce({ results: memoryResults('p2', 3) });
    renderSearch(loaders);

    // full first page → "Load more" offered
    expect(await screen.findByRole('link', { name: /p1 note 19/ })).toBeTruthy();
    expect(loaders.searchMemory).toHaveBeenCalledWith('foo', 20);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    // next page fetched at offset = loaded count and appended (page 1 kept)
    await waitFor(() => {
      expect(loaders.searchMemory).toHaveBeenLastCalledWith('foo', 20, 20);
    });
    expect(await screen.findByRole('link', { name: /p2 note 2/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: /p1 note 0/ })).toBeTruthy();

    // short page → no further pages; the section count covers all loaded rows
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
    expect(screen.getByText('23')).toBeTruthy();
  });

  it('offers no "Load more" when the first page comes back short', async () => {
    const loaders = okLoaders(); // single memory hit
    renderSearch(loaders);
    expect(await screen.findByRole('link', { name: /foo roadmap/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('a failed page fetch keeps the loaded rows and retries the page only', async () => {
    const loaders = okLoaders();
    loaders.searchMemory = vi
      .fn()
      .mockResolvedValueOnce({ results: memoryResults('p1', 20) })
      .mockRejectedValueOnce(new ApiError(500, 'page_broken'))
      .mockResolvedValueOnce({ results: memoryResults('p2', 5) });
    renderSearch(loaders);

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    // inline load-more error; the already-loaded rows stay on screen
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/500 page_broken/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /p1 note 19/ })).toBeTruthy();

    // Retry re-fetches that page (same offset), not the whole section
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: /p2 note 4/ })).toBeTruthy();
    await waitFor(() => {
      expect(loaders.searchMemory).toHaveBeenLastCalledWith('foo', 20, 20);
    });
    expect(loaders.searchMemory).toHaveBeenCalledTimes(3);
  });
});
