import Database from 'better-sqlite3';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { AgentStore } from '../src/agents/agent-store.js';
import type { Credential } from '../src/auth/credentials.js';
import { MemoryStore } from '../src/memory/memory-store.js';
import { computeHealthBreakdown, computeKpiAttainment, ProjectManagementStore } from '../src/pm/pm-store.js';
import { loadT5tFolderIds } from '../src/t5t/folder-ids.js';
import { T5tStore } from '../src/t5t/t5t-store.js';

const logger = pino({ level: 'silent' });

function makeCred(botName = 'alice@example.com', role: 'admin' | 'member' = 'admin'): Credential {
  return {
    id: `web:${botName}`,
    tokenHash: '',
    botName,
    ownerName: botName,
    role,
    writableNamespaces: ['/'],
    readableNamespaces: ['/'],
    publishSkill: true,
    createdAt: Date.now(),
    revokedAt: null,
    lastUsedAt: null,
    notes: '',
    synthetic: true,
    authSource: 'web',
  };
}

function setup() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  const memory = new MemoryStore(db, logger);
  const agents = new AgentStore(db, logger);
  const folderIds = loadT5tFolderIds({}, memory, logger);
  const t5t = new T5tStore(memory, folderIds, logger);
  const pm = new ProjectManagementStore(db, t5t, memory, agents, logger);
  return { db, memory, agents, t5t, pm };
}

describe('ProjectManagementStore (Personal Edition)', () => {
  it('starts with no pre-seeded company milestones or projects', () => {
    const { pm } = setup();
    const cred = makeCred();
    expect(pm.listMilestones(cred)).toEqual([]);
    expect(pm.listProjects(cred)).toEqual([]);
  });

  it('computes KPI attainment for higher_is_better and lower_is_better', () => {
    expect(
      computeKpiAttainment({ baselineVal: 0, currentVal: 8000, targetVal: 20000, direction: 'higher_is_better' }),
    ).toBe(40);
    expect(
      computeKpiAttainment({ baselineVal: 3.5, currentVal: 1.8, targetVal: 1.0, direction: 'lower_is_better' }),
    ).toBe(68);
    expect(
      computeKpiAttainment({ baselineVal: 3.5, currentVal: 0.9, targetVal: 1.0, direction: 'lower_is_better' }),
    ).toBe(100);
  });

  it('tracks project metadata, KPIs + history, blockers, links, dependencies, and analytics', () => {
    const { pm, t5t } = setup();
    const cred = makeCred('alice@example.com');

    t5t.appendProject({ slug: 'alpha', name: 'Alpha Service', leaderEmail: 'alice@example.com', status: 'green' }, cred);
    t5t.appendGoal({ project: 'alpha', text: 'Ship stable API baseline' }, cred);
    t5t.appendEntry({ project: 'alpha', items: ['Verified local test suite'] }, cred);

    pm.upsertProjectMeta(
      'alpha',
      {
        summary: 'Core backend service running locally',
        nextStep: 'Add integration tests',
        owners: ['alice@example.com', 'bob@example.com'],
      },
      cred,
    );

    const kpi = pm.createKpi(
      { projectSlug: 'alpha', name: 'Test Coverage', unit: '%', baselineVal: 20, currentVal: 35, targetVal: 50 },
      cred,
    );
    expect(kpi.attainmentPct).toBe(50);

    const updatedKpi = pm.updateKpi(kpi.id, { currentVal: 45, note: 'Added unit tests' }, cred);
    expect(updatedKpi.attainmentPct).toBe(83);

    const blocker = pm.createBlocker('alpha', { title: 'Flaky integration fixture', severity: 'p0', ownerEmail: 'alice@example.com' }, cred);
    expect(blocker.status).toBe('open');

    const link = pm.createLink('alpha', { kind: 'other', ref: 'https://example.com/spec', title: 'Design Spec', role: 'spec' }, cred);
    expect(link.kind).toBe('other');

    pm.createDependency({ fromProject: 'beta', toProject: 'alpha', depType: 'blocks', note: 'Needs schema baseline' }, cred);
    const comment = pm.createComment('alpha', { body: 'Looking solid @bob', mentions: ['bob'] }, cred);
    expect(comment.body).toBe('Looking solid @bob');

    const detail = pm.getProjectDetail('alpha', cred)!;
    expect(detail.project.kpis).toHaveLength(1);
    expect(detail.kpiHistory[kpi.id]).toHaveLength(2);
    expect(detail.project.openBlockersCount).toBe(1);
    expect(detail.dependencies.upstream).toHaveLength(1);
    expect(detail.comments).toHaveLength(1);
    expect(detail.links.some((l) => l.id === link.id)).toBe(true);

    pm.updateBlocker(blocker.id, { status: 'resolved' }, cred);
    const analytics = pm.getProjectAnalytics('alpha', cred)!;
    expect(analytics.pushCount7d).toBe(1);
    expect(analytics.blockerStats.resolved).toBe(1);
    expect(analytics.activity30d).toHaveLength(30);

    const workspace = pm.getMyWorkspace(cred);
    expect(workspace.myProjects.some((p) => p.slug === 'alpha')).toBe(true);

    const portfolio = pm.getPortfolioAnalytics(cred);
    expect(portfolio.totals.activeProjects).toBeGreaterThanOrEqual(1);
    expect(portfolio.people.some((p) => p.email === 'alice@example.com')).toBe(true);
  });

  it('penalizes health score for stale projects and open P0 blockers', () => {
    const healthy = computeHealthBreakdown({
      status: 'green',
      staleDays: 1,
      openBlockers: [],
      hasLegacyBottleneck: false,
      legacyBottleneckDays: 0,
      evaluatorDone: 4,
      evaluatorTotal: 5,
      kpiAvgPct: 80,
      hasOwner: true,
      hasGoalOrSummary: true,
      hasEvidenceOrMetrics: true,
    });
    expect(healthy.score).toBeGreaterThanOrEqual(85);
    expect(healthy.grade).toBe('healthy');

    const critical = computeHealthBreakdown({
      status: 'red',
      staleDays: 20,
      openBlockers: [
        {
          id: 'b1',
          projectSlug: 'x',
          title: 'Blocked',
          severity: 'p0',
          ownerEmail: null,
          status: 'open',
          openedBy: 'a',
          openedAt: new Date().toISOString(),
          resolvedAt: null,
          resolvedBy: null,
          ageDays: 8,
        },
      ],
      hasLegacyBottleneck: false,
      legacyBottleneckDays: 0,
      evaluatorDone: 0,
      evaluatorTotal: 4,
      kpiAvgPct: 10,
      hasOwner: false,
      hasGoalOrSummary: false,
      hasEvidenceOrMetrics: false,
    });
    expect(critical.score).toBeLessThan(45);
    expect(critical.grade).toBe('critical');
  });

  it('registers projects, pushes progress, archives single, and guards bulk archive for admin', () => {
    const { pm } = setup();
    const admin = makeCred('owner@example.com', 'admin');
    const member = makeCred('alice@example.com', 'member');

    expect(() => pm.archiveAllLegacyProjects('cleanup', member)).toThrow('admin_required');

    const registered = pm.upsertProjectMeta(
      'demo-app',
      {
        name: 'Demo App',
        gitlabUrl: 'https://github.com/example/demo-app',
        dataPath: '/data/demo-app',
        docPath: '/projects/demo-app/README',
        description: 'Personal agent application',
        latestProgress: 'Initial scaffold completed',
        owners: ['alice@example.com'],
        registered: true,
      },
      member,
    );

    expect(registered.gitlabUrl).toBe('https://github.com/example/demo-app');
    expect(registered.registered).toBe(true);

    const pushed = pm.pushProjectProgress('demo-app', ['Added streaming support'], member);
    expect(pushed.project.latestProgress).toBe('Added streaming support');

    const archivedOne = pm.archiveProject('demo-app', 'phase done', member);
    expect(archivedOne.status).toBe('archived');
    expect(archivedOne.archiveReason).toBe('phase done');
  });
});
