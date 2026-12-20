/* Pure board helpers — kept component-free so the filter/bucketing logic is
   unit-testable without a DOM (tests/t5t-board-filters.test.tsx). */

import type { ProjectStatus, ProjectSummary } from '../../lib/api';

export const STATUS_SORT_ORDER: ProjectStatus[] = ['green', 'yellow', 'red', 'unknown', 'killed', 'archived'];
export const STATUS_DOT_ORDER: ProjectStatus[] = ['green', 'yellow', 'red', 'killed'];

/** Owner filter value for "no leaderEmail" projects. */
export const UNASSIGNED = '__none__';

export interface BoardFilter {
  showKilled: boolean;
  /** 'all' | leader email (lowercased) | UNASSIGNED */
  owner: string;
  /** Free-text over slug / name / goal / leader. */
  query: string;
}

export const DEFAULT_FILTER: BoardFilter = { showKilled: false, owner: 'all', query: '' };

/**
 * The company-level entry point deliberately stays small. It mirrors the
 * weekly-report-backed core portfolio map (2026-08-08) without changing a
 * project's primary parent or persisting a second hierarchy. The full active
 * tree remains available in the Tree and All views.
 */
export const CORE_PORTFOLIO_SLUGS = ['vlm-brain', 'vln', 'wbc', 'isaac-sim-3dgs', 'dexterous-hand', 'infra'] as const;

const CORE_PORTFOLIO_SET = new Set<string>(CORE_PORTFOLIO_SLUGS);

/** Read-only selection for the company-core landing view. */
export function corePortfolioProjects(projects: ProjectSummary[]): ProjectSummary[] {
  const bySlug = new Map(projects.map((project) => [project.slug, project]));
  return CORE_PORTFOLIO_SLUGS.flatMap((slug) => {
    const project = bySlug.get(slug);
    return project ? [project] : [];
  });
}

/** Exposed for tests and future presentation variants. */
export function isCorePortfolioProject(project: ProjectSummary): boolean {
  return CORE_PORTFOLIO_SET.has(project.slug);
}

export function matchesFilter(p: ProjectSummary, filter: BoardFilter): boolean {
  if (!filter.showKilled && (p.status === 'killed' || p.status === 'archived')) return false;
  if (filter.owner !== 'all') {
    const leader = (p.leaderEmail || '').trim().toLowerCase();
    if (filter.owner === UNASSIGNED ? leader !== '' : leader !== filter.owner) return false;
  }
  const q = filter.query.trim().toLowerCase();
  if (q) {
    const haystack = [p.slug, p.name, p.goal ?? '', p.leaderEmail ?? ''].join('\n').toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

/** Client-side board filtering — the server payload is already complete. */
export function filterProjects(projects: ProjectSummary[], filter: BoardFilter): ProjectSummary[] {
  return projects.filter((p) => matchesFilter(p, filter));
}

export interface LeaderGroup {
  key: string; // lowercased leader email, or UNASSIGNED
  label: string;
  projects: ProjectSummary[];
  counts: Record<ProjectStatus, number>;
}

// Grouping of board projects by their leaderEmail. Null/empty leader →
// synthetic "Unassigned" bucket sorted last. Case-insensitive on email.
// Mirrors the server's read response verbatim, just re-arranged by owner.
export function bucketByLeader(projects: ProjectSummary[]): LeaderGroup[] {
  const byKey = new Map<string, LeaderGroup>();
  for (const p of projects) {
    const email = (p.leaderEmail || '').trim().toLowerCase();
    const key = email || UNASSIGNED;
    let g = byKey.get(key);
    if (!g) {
      g = {
        key,
        label: email || 'Unassigned',
        projects: [],
        counts: { green: 0, yellow: 0, red: 0, unknown: 0, killed: 0, archived: 0 },
      };
      byKey.set(key, g);
    }
    g.projects.push(p);
    g.counts[p.status] = (g.counts[p.status] ?? 0) + 1;
  }
  const groups = [...byKey.values()];
  // Sort each group's projects: live first (by status severity), killed last.
  for (const g of groups) {
    g.projects.sort((a, b) => STATUS_SORT_ORDER.indexOf(a.status) - STATUS_SORT_ORDER.indexOf(b.status));
  }
  // Sort groups: most projects first, but Unassigned always last.
  groups.sort((a, b) => {
    if (a.key === UNASSIGNED) return 1;
    if (b.key === UNASSIGNED) return -1;
    return b.projects.length - a.projects.length || a.label.localeCompare(b.label);
  });
  return groups;
}

/** Distinct owners for the filter picker, Unassigned included when present. */
export function ownerOptions(projects: ProjectSummary[]): { value: string; label: string }[] {
  const seen = new Map<string, string>();
  let hasUnassigned = false;
  for (const p of projects) {
    const email = (p.leaderEmail || '').trim().toLowerCase();
    if (email) seen.set(email, email);
    else hasUnassigned = true;
  }
  const options = [...seen.values()]
    .sort((a, b) => a.localeCompare(b))
    .map((email) => ({ value: email, label: email }));
  if (hasUnassigned) options.push({ value: UNASSIGNED, label: 'Unassigned' });
  return options;
}
