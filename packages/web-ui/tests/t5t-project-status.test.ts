import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toT5TProject } from '../src/prototype/data/real-data';
import type { ProjectStatus, ProjectSummary } from '../src/lib/api';

function project(status: ProjectStatus, lastPush: string | null): ProjectSummary {
  return {
    slug: 'project',
    name: 'Project',
    leaderEmail: null,
    allowedUsers: [],
    collaborators: [],
    status,
    killCriteria: null,
    parentSlug: null,
    order: 0,
    goal: null,
    bottleneck: null,
    evaluators: [],
    lastPush,
    lastAuthor: null,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-26T12:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('T5T project display status', () => {
  it('shows unknown projects with a push in the last seven days as normal', () => {
    expect(toT5TProject(project('unknown', '2026-10-26T11:59:00.000Z')).status).toBe('ok');
    expect(toT5TProject(project('unknown', '2026-10-19T12:00:00.000Z')).status).toBe('ok');
  });

  it('keeps unknown projects without recent valid pushes unknown', () => {
    expect(toT5TProject(project('unknown', '2026-10-19T11:59:59.000Z')).status).toBe('unknown');
    expect(toT5TProject(project('unknown', null)).status).toBe('unknown');
    expect(toT5TProject(project('unknown', 'invalid')).status).toBe('unknown');
  });

  it('does not override explicit or inactive statuses', () => {
    const recent = '2026-10-26T11:00:00.000Z';
    expect(toT5TProject(project('green', recent)).status).toBe('ok');
    expect(toT5TProject(project('yellow', recent)).status).toBe('warn');
    expect(toT5TProject(project('red', recent)).status).toBe('danger');
    expect(toT5TProject(project('killed', recent)).status).toBe('terminated');
    expect(toT5TProject(project('archived', recent)).status).toBe('unknown');
  });
});
