import { describe, expect, it } from 'vitest';
import {
  bucketByLeader,
  CORE_PORTFOLIO_SLUGS,
  corePortfolioProjects,
  DEFAULT_FILTER,
  filterProjects,
  ownerOptions,
  UNASSIGNED,
} from '../src/components/t5t/board-utils';
import type { ProjectStatus, ProjectSummary } from '../src/lib/api';

function project(slug: string, overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    slug,
    name: slug,
    leaderEmail: 'owner@xvirobotics.com',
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
    ...overrides,
  };
}

describe('board filters', () => {
  const projects = [
    project('alpha', { goal: 'Ship the console' }),
    project('beta', { status: 'killed' }),
    project('gamma', { leaderEmail: null, name: 'Radar Rewrite' }),
    project('delta', { leaderEmail: 'Second@XviRobotics.com' }),
  ];

  it('hides killed projects by default and shows them on toggle', () => {
    expect(filterProjects(projects, DEFAULT_FILTER).map((p) => p.slug)).toEqual([
      'alpha',
      'gamma',
      'delta',
    ]);
    expect(filterProjects(projects, { ...DEFAULT_FILTER, showKilled: true })).toHaveLength(4);
  });

  it('matches free text over slug, name and goal, case-insensitively', () => {
    expect(filterProjects(projects, { ...DEFAULT_FILTER, query: 'console' }).map((p) => p.slug)).toEqual([
      'alpha',
    ]);
    expect(filterProjects(projects, { ...DEFAULT_FILTER, query: 'radar' }).map((p) => p.slug)).toEqual([
      'gamma',
    ]);
    expect(filterProjects(projects, { ...DEFAULT_FILTER, query: 'missing' })).toEqual([]);
  });

  it('filters by owner case-insensitively, with an Unassigned bucket', () => {
    expect(
      filterProjects(projects, { ...DEFAULT_FILTER, owner: 'second@xvirobotics.com' }).map((p) => p.slug),
    ).toEqual(['delta']);
    expect(filterProjects(projects, { ...DEFAULT_FILTER, owner: UNASSIGNED }).map((p) => p.slug)).toEqual([
      'gamma',
    ]);
  });

  it('combines text + owner + killed visibility', () => {
    const filter = { showKilled: true, owner: 'all', query: 'beta' };
    expect(filterProjects(projects, filter).map((p) => p.slug)).toEqual(['beta']);
  });
});

describe('core portfolio', () => {
  it('selects only the explicit company anchors in portfolio order', () => {
    const projects = [
      project('metabot'),
      project('scratch-experiment'),
      project('wbc'),
      project('g1-wuji-teleoperation'),
      project('vlm-brain'),
      project('humanoid-foundation'),
    ];
    expect(corePortfolioProjects(projects).map((p) => p.slug)).toEqual(
      CORE_PORTFOLIO_SLUGS.filter((slug) => projects.some((p) => p.slug === slug)),
    );
  });
});

describe('bucketByLeader', () => {
  it('groups by leader, sorts by size, and parks Unassigned last', () => {
    const projects = [
      project('a1', { leaderEmail: 'solo@xvirobotics.com' }),
      project('b1'),
      project('b2'),
      project('u1', { leaderEmail: null }),
      project('u2', { leaderEmail: ' ' }),
    ];
    const groups = bucketByLeader(projects);
    expect(groups.map((g) => g.key)).toEqual([
      'owner@xvirobotics.com',
      'solo@xvirobotics.com',
      UNASSIGNED,
    ]);
    expect(groups[2].label).toBe('Unassigned');
    expect(groups[2].projects.map((p) => p.slug)).toEqual(['u1', 'u2']);
  });

  it('orders live projects by status severity before killed ones', () => {
    const projects = [
      project('k', { status: 'killed' }),
      project('r', { status: 'red' }),
      project('g', { status: 'green' }),
      project('y', { status: 'yellow' }),
    ];
    const [group] = bucketByLeader(projects);
    expect(group.projects.map((p) => p.slug)).toEqual(['g', 'y', 'r', 'k']);
    expect(group.counts).toEqual({ green: 1, yellow: 1, red: 1, unknown: 0, killed: 1, archived: 0 });
  });
});

describe('ownerOptions', () => {
  it('lists distinct owners sorted, Unassigned at the end', () => {
    const options = ownerOptions([
      project('a', { leaderEmail: 'zeta@xvirobotics.com' }),
      project('b', { leaderEmail: 'alpha@xvirobotics.com' }),
      project('c', { leaderEmail: null }),
      project('d', { leaderEmail: 'alpha@xvirobotics.com' }),
    ]);
    expect(options).toEqual([
      { value: 'alpha@xvirobotics.com', label: 'alpha@xvirobotics.com' },
      { value: 'zeta@xvirobotics.com', label: 'zeta@xvirobotics.com' },
      { value: UNASSIGNED, label: 'Unassigned' },
    ]);
  });

  it('omits Unassigned when every project has an owner', () => {
    const options = ownerOptions([project('a')]);
    expect(options.some((o) => o.value === UNASSIGNED)).toBe(false);
  });
});

// Type sanity: ProjectStatus keys stay in sync with the buckets.
describe('status bookkeeping', () => {
  it('counts every status', () => {
    const statuses: ProjectStatus[] = ['green', 'yellow', 'red', 'unknown', 'killed'];
    const group = bucketByLeader(statuses.map((s, i) => project(`p${i}`, { status: s })))[0];
    expect(group.counts).toEqual({ green: 1, yellow: 1, red: 1, unknown: 1, killed: 1, archived: 0 });
  });
});
