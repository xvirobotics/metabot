import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTER } from '../src/components/t5t/board-utils';
import { filterProjectTree, onlyLinkedTree, ProjectTree } from '../src/components/t5t/ProjectTree';
import type { ProjectStatus, ProjectTreeNode } from '../src/lib/api';

function node(
  slug: string,
  children: ProjectTreeNode[] = [],
  status: ProjectStatus = 'green',
): ProjectTreeNode {
  const projectCount = 1 + children.reduce((sum, child) => sum + child.rollup.projectCount, 0);
  const statusCounts: Record<ProjectStatus, number> = {
    green: 0, yellow: 0, red: 0, unknown: 0, killed: 0, archived: 0,
  };
  statusCounts[status] = 1;
  for (const child of children) {
    for (const key of Object.keys(statusCounts) as ProjectStatus[]) {
      statusCounts[key] += child.rollup.statusCounts[key];
    }
  }
  return {
    slug,
    name: slug.replaceAll('-', ' '),
    parentSlug: null,
    path: [slug],
    depth: 0,
    children,
    project: {
      slug,
      name: slug.replaceAll('-', ' '),
      leaderEmail: 'owner@xvirobotics.com',
      allowedUsers: [],
      collaborators: [],
      status,
      killCriteria: null,
      parentSlug: null,
      order: 0,
      goal: null,
      bottleneck: null,
      evaluators: [],
      lastPush: null,
      lastAuthor: null,
      clickCount: 0,
      lastClickedAt: null,
    },
    rollup: {
      projectCount,
      childCount: children.length,
      statusCounts,
      openBottleneckCount: children.reduce((sum, child) => sum + child.rollup.openBottleneckCount, 0),
      staleCount: children.reduce((sum, child) => sum + child.rollup.staleCount, 0),
      latestPush: children.map((child) => child.rollup.latestPush).filter(Boolean).sort().at(-1) ?? null,
    },
  };
}

describe('T5T horizontal project tree', () => {
  it('renders one hierarchy and keeps deep branches collapsed on first paint', () => {
    const tree = node('root-program', [node('workstream', [node('deep-project')])]);
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ProjectTree nodes={[tree]} />
      </MemoryRouter>,
    );

    expect(html).toContain('aria-label="T5T project hierarchy"');
    expect(html).toContain('role="region"');
    expect(html).toContain('role="list"');
    expect(html).toContain('role="listitem"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('root program');
    expect(html).toContain('workstream');
    expect(html).not.toContain('deep project');
    expect(html.match(/href="\/t5t\/root-program"/g)).toHaveLength(1);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-label="Full screen"');
    expect(html).toContain('aria-pressed="false"');
  });

  it('renders nothing when no linked hierarchy exists', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ProjectTree nodes={[]} />
      </MemoryRouter>,
    );
    expect(html).toBe('');
  });

  it('removes merged aliases, promotes active descendants, and fixes visible rollups', () => {
    const retained = node('retained-project', [], 'red');
    retained.project.lastPush = '2026-07-12T00:00:00.000Z';
    retained.rollup.latestPush = retained.project.lastPush;
    retained.rollup.openBottleneckCount = 1;
    retained.rollup.staleCount = 1;
    const merged = node('legacy-alias', [retained]);
    merged.name = '[Merged] Legacy alias → retained-project';
    merged.project.name = merged.name;
    merged.project.lastPush = '2026-07-13T00:00:00.000Z';
    merged.rollup.latestPush = merged.project.lastPush;
    merged.rollup.openBottleneckCount += 1;
    merged.rollup.staleCount += 1;
    const active = node('active-project', [], 'yellow');
    active.project.lastPush = '2026-07-11T00:00:00.000Z';
    active.rollup.latestPush = active.project.lastPush;
    const root = node('root-program', [merged, active]);

    const filtered = filterProjectTree([root], DEFAULT_FILTER);
    expect(filtered[0].children.map((child) => child.slug)).toEqual([
      'retained-project',
      'active-project',
    ]);
    expect(filtered[0].rollup.projectCount).toBe(3);
    expect(filtered[0].rollup.statusCounts).toEqual({
      green: 1, yellow: 1, red: 1, unknown: 0, killed: 0, archived: 0,
    });
    expect(filtered[0].rollup.openBottleneckCount).toBe(1);
    expect(filtered[0].rollup.staleCount).toBe(1);
    expect(filtered[0].rollup.latestPush).toBe('2026-07-12T00:00:00.000Z');

    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ProjectTree nodes={filtered} />
      </MemoryRouter>,
    );
    expect(html).not.toContain('[Merged]');
    expect(html).not.toContain('legacy-alias');
    expect(html).toContain('retained project');
    expect(html).toContain('active project');
  });

  it('filters by query and keeps ancestors of matching descendants', () => {
    const leaf = node('search-target');
    const mid = node('mid-branch', [leaf]);
    const root = node('root-program', [mid, node('other-branch')]);
    const filtered = filterProjectTree([root], { ...DEFAULT_FILTER, query: 'search-target' });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].slug).toBe('root-program');
    expect(filtered[0].children.map((c) => c.slug)).toEqual(['mid-branch']);
    expect(filtered[0].children[0].children.map((c) => c.slug)).toEqual(['search-target']);
  });

  it('filters by owner and hides killed by default', () => {
    const owned = node('owned-project');
    const other = node('other-project');
    other.project.leaderEmail = 'someone@xvirobotics.com';
    const killed = node('killed-project', [], 'killed');

    const byOwner = filterProjectTree([owned, other], {
      ...DEFAULT_FILTER,
      owner: 'owner@xvirobotics.com',
    });
    expect(byOwner.map((n) => n.slug)).toEqual(['owned-project']);

    const hiddenKilled = filterProjectTree([killed], DEFAULT_FILTER);
    expect(hiddenKilled).toEqual([]);
    const shownKilled = filterProjectTree([killed], { ...DEFAULT_FILTER, showKilled: true });
    expect(shownKilled.map((n) => n.slug)).toEqual(['killed-project']);
  });

  it('drops unlinked roots from the tree view but keeps linked ones', () => {
    const lonely = node('lonely-root');
    const child = node('child-project');
    child.depth = 1; // real tree payloads give children depth > 0
    const linked = node('linked-root', [child]);
    const filtered = onlyLinkedTree([lonely, linked]);
    expect(filtered.map((n) => n.slug)).toEqual(['linked-root']);
    expect(filtered[0].children.map((n) => n.slug)).toEqual(['child-project']);
  });
});
