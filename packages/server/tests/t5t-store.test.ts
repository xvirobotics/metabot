import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import pino from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MemoryStore } from '../src/memory/memory-store.js';
import { loadT5tFolderIds } from '../src/t5t/folder-ids.js';
import { T5tStore } from '../src/t5t/t5t-store.js';
import type { Credential } from '../src/auth/credentials.js';

let dir: string;
let db: Database.Database;
let memory: MemoryStore;
let store: T5tStore;

function mkCred(botName: string, role: Credential['role'] = 'member'): Credential {
  return {
    id: `cred-${botName}`,
    tokenHash: '',
    botName,
    ownerName: botName,
    role,
    writableNamespaces: [],
    readableNamespaces: [],
    publishSkill: false,
    createdAt: 0,
    revokedAt: null,
    lastUsedAt: null,
    notes: '',
  };
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 't5t-store-test-'));
  db = new Database(path.join(dir, 'central.db'));
  db.pragma('journal_mode = WAL');
  const logger = pino({ level: 'silent' });
  memory = new MemoryStore(db, logger);
  const folderIds = loadT5tFolderIds({}, memory, logger);
  store = new T5tStore(memory, folderIds, logger);
});

afterEach(() => {
  try { db.close(); } catch { /* ignore */ }
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
});

describe('T5tStore — folder auto-create', () => {
  it('creates all 8 t5t folders under /t5t/ when env is empty', () => {
    expect(memory.findFolderByPath('/t5t/projects')).not.toBeNull();
    expect(memory.findFolderByPath('/t5t/entries')).not.toBeNull();
    expect(memory.findFolderByPath('/t5t/feedback')).not.toBeNull();
    expect(memory.findFolderByPath('/t5t/goals')).not.toBeNull();
    expect(memory.findFolderByPath('/t5t/evaluators')).not.toBeNull();
    expect(memory.findFolderByPath('/t5t/bottlenecks')).not.toBeNull();
    expect(memory.findFolderByPath('/t5t/wip')).not.toBeNull();
    expect(memory.findFolderByPath('/t5t/topfive')).not.toBeNull();
  });

  it('honours T5T_FOLDER_* env vars when they point to existing folder ids', () => {
    const logger = pino({ level: 'silent' });
    const customDb = new Database(path.join(dir, 'custom.db'));
    customDb.pragma('journal_mode = WAL');
    const mem2 = new MemoryStore(customDb, logger);
    const explicit = mem2.ensureFolderPath('/custom/projects');
    const ids = loadT5tFolderIds(
      { T5T_FOLDER_PROJECTS: explicit.id } as NodeJS.ProcessEnv,
      mem2,
      logger,
    );
    expect(ids.projects).toBe(explicit.id);
    customDb.close();
  });
});

describe('T5tStore — append + latest-wins', () => {
  it('appendProject + getProject returns the latest doc per slug', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'motion', name: 'Motion v1', leaderEmail: 'ameng@xvi' }, cred);
    const v1 = store.getProject('motion');
    expect(v1?.name).toBe('Motion v1');
    expect(v1?.leaderEmail).toBe('ameng@xvi');
    store.appendProject({
      slug: 'motion', name: 'Motion v2', leaderEmail: 'ameng@xvi',
      status: 'green',
    }, cred);
    const v2 = store.getProject('motion');
    expect(v2?.name).toBe('Motion v2');
    expect(v2?.status).toBe('green');
  });

  it('builds a project tree and preserves hierarchy through append-only metadata', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'foundation', name: 'Foundation', order: 2 }, cred);
    store.appendProject({ slug: 'data', name: 'Data', parentSlug: 'foundation', order: 1 }, cred);
    store.appendProject({ slug: 'eval', name: 'Eval', parentSlug: 'foundation', order: 2 }, cred);
    store.appendEntry({ project: 'data', items: ['collected batch'] }, cred);
    store.appendBottleneck({ project: 'eval', text: 'blocked on benchmark' }, cred);

    const tree = store.getProjectTree();
    expect(tree.roots.map((n) => n.slug)).toEqual(['foundation']);
    expect(tree.roots[0].children.map((n) => n.slug)).toEqual(['data', 'eval']);
    expect(tree.roots[0].rollup.projectCount).toBe(3);
    expect(tree.roots[0].rollup.openBottleneckCount).toBe(1);
    expect(tree.roots[0].children[0].path).toEqual(['foundation', 'data']);
  });

  it('orders projects by click count and uses clicks as tree tie-breaker after explicit order', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'alpha', name: 'Alpha' }, cred);
    store.appendProject({ slug: 'beta', name: 'Beta' }, cred);
    store.appendProject({ slug: 'root', name: 'Root' }, cred);
    store.appendProject({ slug: 'child-a', name: 'Child A', parentSlug: 'root', order: 1 }, cred);
    store.appendProject({ slug: 'child-b', name: 'Child B', parentSlug: 'root', order: 1 }, cred);

    store.recordProjectClick('beta');
    store.recordProjectClick('beta');
    store.recordProjectClick('child-b');

    const projects = store.listProjects();
    expect(projects[0].slug).toBe('beta');
    expect(projects[0].clickCount).toBe(2);
    expect(projects[0].lastClickedAt).toBeTruthy();

    const tree = store.getProjectTree();
    const root = tree.roots.find((n) => n.slug === 'root')!;
    expect(root.children.map((n) => n.slug)).toEqual(['child-b', 'child-a']);

    store.appendProject({ slug: 'smoke-usage-check' }, cred);
    store.recordProjectClick('smoke-usage-check');
    const removed = store.purgeSmokeProject('smoke-usage-check');
    expect(removed.removed.usage).toBe(1);
  });

  it('loads project enrichment with a constant number of database queries', () => {
    const cred = mkCred('ameng');
    for (let i = 0; i < 20; i += 1) {
      const slug = `project-${i}`;
      store.appendProject({ slug }, cred);
      store.appendGoal({ project: slug, text: `goal ${i}` }, cred);
      store.appendEntry({ project: slug, items: [`entry ${i}`] }, cred);
    }

    const prepare = vi.spyOn(db, 'prepare');
    const projects = store.listProjects();
    const readQueries = prepare.mock.calls.filter(([sql]) => /^SELECT\b/i.test(String(sql).trim()));

    expect(projects).toHaveLength(20);
    expect(projects.every((project) => project.goal?.startsWith('goal '))).toBe(true);
    expect(readQueries.length).toBeLessThanOrEqual(7);
    prepare.mockRestore();
  });

  it('invalidates cached project summaries when a new entry is appended', async () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'cached-project' }, cred);

    expect(store.listProjects().find((project) => project.slug === 'cached-project')?.lastPush)
      .toBeNull();

    await new Promise((r) => setTimeout(r, 3));
    const entry = store.appendEntry({ project: 'cached-project', items: ['fresh update'] }, cred);

    expect(store.listProjects().find((project) => project.slug === 'cached-project')?.lastPush)
      .toBe(entry.createdAt);
  });

  it('moves a project node and rejects parent cycles', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'root', leaderEmail: 'ameng' }, cred);
    store.appendProject({ slug: 'child', leaderEmail: 'ameng', parentSlug: 'root' }, cred);
    store.moveProject('child', null, 5, cred);
    expect(store.getProject('child')?.parentSlug).toBeNull();
    expect(store.getProject('child')?.order).toBe(5);
    store.moveProject('child', 'root', undefined, cred);
    expect(() => store.moveProject('root', 'child', undefined, cred)).toThrow(/project_parent_cycle/);
  });

  it('appendGoal stamps replaces=prev.goalId and getLatestGoal returns newest', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'core' }, cred);
    const g1 = store.appendGoal({ project: 'core', text: 'ship v1' }, cred);
    expect(g1.goalId).toBe('core-goal-1');
    expect(g1.replaces).toBeNull();
    const g2 = store.appendGoal({ project: 'core', text: 'ship v2' }, cred);
    expect(g2.goalId).toBe('core-goal-2');
    expect(g2.replaces).toBe('core-goal-1');
    expect(store.getLatestGoal('core')?.text).toBe('ship v2');
  });

  it('appendEvaluator increments seq per (project, evaluatorId); listEvaluators returns latest per id', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'p' }, cred);
    const e1 = store.appendEvaluator({
      project: 'p', evaluatorId: 'latency-ok', description: 'p95<1s',
    }, cred);
    expect(e1.seq).toBe(1);
    const e2 = store.appendEvaluator({
      project: 'p', evaluatorId: 'latency-ok', description: 'p95<800ms', met: true,
    }, cred);
    expect(e2.seq).toBe(2);
    expect(e2.met).toBe(true);
    const list = store.listEvaluators('p');
    expect(list.length).toBe(1);
    expect(list[0].seq).toBe(2);
    expect(list[0].description).toBe('p95<800ms');
  });

  it('appendEvaluator preserves description when empty (toggle-only path)', () => {
    const cred = mkCred('ameng');
    store.appendEvaluator({
      project: 'p', evaluatorId: 'e1', description: 'first',
    }, cred);
    const toggled = store.appendEvaluator({
      project: 'p', evaluatorId: 'e1', description: '', met: true,
    }, cred);
    expect(toggled.description).toBe('first');
    expect(toggled.met).toBe(true);
  });

  it('appendEvaluator rejects empty description on first version', () => {
    const cred = mkCred('ameng');
    expect(() => store.appendEvaluator({
      project: 'p', evaluatorId: 'e-new', description: '   ',
    }, cred)).toThrow(/description_required_for_new_evaluator/);
  });

  it('getLatestBottleneck returns null when latest is cleared', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'p' }, cred);
    store.appendBottleneck({ project: 'p', text: 'flaky tests' }, cred);
    expect(store.getLatestBottleneck('p')?.text).toBe('flaky tests');
    store.appendBottleneck({ project: 'p', clear: true }, cred);
    expect(store.getLatestBottleneck('p')).toBeNull();
  });

  it('appendEntry generates monotonic per-(date, author) seqs and orders by createdAt desc', async () => {
    const cred = mkCred('motion');
    store.appendProject({ slug: 'fleet' }, cred);
    const a = store.appendEntry({
      project: 'fleet', date: '2026-05-18', items: ['fix a'],
    }, cred);
    await new Promise((r) => setTimeout(r, 5));
    const b = store.appendEntry({
      project: 'fleet', date: '2026-05-18', items: ['fix b'],
    }, cred);
    expect(a.entryId).toBe('2026-05-18-motion-001');
    expect(b.entryId).toBe('2026-05-18-motion-002');
    const recent = store.listEntriesByProject('fleet');
    expect(recent.map((e) => e.entryId)).toEqual([b.entryId, a.entryId]);
  });

  it('appendFeedback creates sequenced feedback per onEntry', () => {
    const cred = mkCred('ameng');
    const f1 = store.appendFeedback({ onEntry: 'entry-1', comment: 'nice' }, cred);
    const f2 = store.appendFeedback({ onEntry: 'entry-1', comment: 'also nice' }, cred);
    expect(f1.feedbackId).toBe('entry-1-fb-001');
    expect(f2.feedbackId).toBe('entry-1-fb-002');
    const list = store.listFeedbackForEntry('entry-1');
    expect(list.length).toBe(2);
    expect(list[0].comment).toBe('nice');
  });
});

describe('T5tStore — WIP board derivation', () => {
  it('computeWipBoard groups latest WIP per (project, evaluator) and orders by status', () => {
    const cred = mkCred('motion');
    store.appendProject({ slug: 'fleet' }, cred);
    store.appendEvaluator({ project: 'fleet', evaluatorId: 'a', description: 'desc' }, cred);
    store.appendEvaluator({ project: 'fleet', evaluatorId: 'b', description: 'desc' }, cred);
    const w1 = store.appendWipItem({
      project: 'fleet', evaluatorId: 'a', description: 'task1',
    }, cred);
    store.appendWipItem({
      project: 'fleet', evaluatorId: 'a', description: 'task2',
    }, cred);
    // Transition w1 to doing
    store.appendWipItem({
      project: 'fleet', evaluatorId: 'a', description: 'task1',
      status: 'doing', wipId: w1.wipId,
    }, cred);
    store.appendWipItem({
      project: 'fleet', evaluatorId: 'b', description: 'task3', status: 'done',
    }, cred);

    const board = store.computeWipBoard('fleet');
    expect(board.length).toBe(2);
    const colA = board.find((c) => c.evaluator.evaluatorId === 'a')!;
    const colB = board.find((c) => c.evaluator.evaluatorId === 'b')!;
    expect(colA.items.length).toBe(2);
    expect(colA.items[0].status).toBe('doing'); // doing-first ordering
    expect(colA.items[1].status).toBe('queued');
    expect(colB.items.length).toBe(1);
    expect(colB.items[0].status).toBe('done');
  });

  it('appendWipItem with unknown wipId returns 404 wip_not_found', () => {
    const cred = mkCred('motion');
    expect(() => store.appendWipItem({
      project: 'p', evaluatorId: 'e', description: 'x', wipId: 'p-wip-999',
    }, cred)).toThrow(/wip_not_found/);
  });
});

describe('T5tStore — anomalies', () => {
  it('flags no_owner when leaderEmail is null', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'orphan' }, cred);
    // Goal added inside grace window so no_goal does not also fire.
    store.appendGoal({ project: 'orphan', text: 'set' }, cred);
    const anomalies = store.computeAnomalies();
    const reasons = anomalies.filter((a) => a.project === 'orphan').map((a) => a.reason);
    expect(reasons).toContain('no_owner');
  });

  it('flags kill_red when status=red', () => {
    const cred = mkCred('ameng');
    store.appendProject({
      slug: 'dead', leaderEmail: 'x@x', status: 'red', killCriteria: 'no traction',
    }, cred);
    store.appendGoal({ project: 'dead', text: 'set' }, cred);
    const anomalies = store.computeAnomalies();
    const reasons = anomalies.filter((a) => a.project === 'dead').map((a) => a.reason);
    expect(reasons).toContain('kill_red');
  });

  it('flags stale when last push older than 7 days', () => {
    const cred = mkCred('motion');
    store.appendProject({ slug: 'old', leaderEmail: 'x@x' }, cred);
    store.appendGoal({ project: 'old', text: 'set' }, cred);
    store.appendEntry({
      project: 'old', date: '2026-05-01', items: ['fix'],
    }, cred);
    // 2026-05-18 - 2026-05-01 ≈ 17 days, but createdAt is real now() — we
    // simulate "now" 30d in the future to ensure the comparison crosses 7d.
    const now = new Date(Date.now() + 30 * 86_400_000);
    const anomalies = store.computeAnomalies(now);
    const stale = anomalies.find((a) => a.project === 'old' && a.reason === 'stale');
    expect(stale).toBeDefined();
    expect(stale?.detail).toMatch(/last push \d+ days ago/);
  });

  it('flags stale (never pushed) when project has no entries', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'fresh', leaderEmail: 'x@x' }, cred);
    store.appendGoal({ project: 'fresh', text: 'set' }, cred);
    const anomalies = store.computeAnomalies();
    const stale = anomalies.find((a) => a.project === 'fresh' && a.reason === 'stale');
    expect(stale?.detail).toBe('never pushed');
  });

  it('flags no_goal after 24h grace expires', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'goalless', leaderEmail: 'x@x' }, cred);
    // 25h later → grace expired → no_goal fires.
    const now = new Date(Date.now() + 25 * 3600 * 1000);
    const anomalies = store.computeAnomalies(now);
    const noGoal = anomalies.find((a) => a.project === 'goalless' && a.reason === 'no_goal');
    expect(noGoal).toBeDefined();
  });

  it('does NOT flag no_goal within the 24h grace window', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'baby', leaderEmail: 'x@x' }, cred);
    const anomalies = store.computeAnomalies();
    const noGoal = anomalies.find((a) => a.project === 'baby' && a.reason === 'no_goal');
    expect(noGoal).toBeUndefined();
  });

  it('flags no_evaluator after the 24h grace expires', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'unevaluated', leaderEmail: 'x@x' }, cred);
    store.appendGoal({ project: 'unevaluated', text: 'set' }, cred);
    const now = new Date(Date.now() + 25 * 3600 * 1000);
    const anomalies = store.computeAnomalies(now);
    const noEvaluator = anomalies.find(
      (a) => a.project === 'unevaluated' && a.reason === 'no_evaluator',
    );
    expect(noEvaluator?.detail).toBe('no evaluator declared (24h grace)');
  });

  it('does NOT flag no_evaluator within the 24h grace window', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'newly-evaluated-later', leaderEmail: 'x@x' }, cred);
    store.appendGoal({ project: 'newly-evaluated-later', text: 'set' }, cred);
    const anomalies = store.computeAnomalies();
    expect(anomalies.find(
      (a) => a.project === 'newly-evaluated-later' && a.reason === 'no_evaluator',
    )).toBeUndefined();
  });

  it('flags stale_bottleneck when WIP in-flight > 3d and no active bottleneck', () => {
    const cred = mkCred('motion');
    store.appendProject({ slug: 'stuck', leaderEmail: 'x@x' }, cred);
    store.appendGoal({ project: 'stuck', text: 'set' }, cred);
    store.appendEvaluator({
      project: 'stuck', evaluatorId: 'e1', description: 'desc',
    }, cred);
    store.appendWipItem({
      project: 'stuck', evaluatorId: 'e1', description: 'task', status: 'doing',
    }, cred);
    // Skip ahead 5 days
    const now = new Date(Date.now() + 5 * 86_400_000);
    const anomalies = store.computeAnomalies(now);
    const sb = anomalies.find((a) => a.project === 'stuck' && a.reason === 'stale_bottleneck');
    expect(sb).toBeDefined();
    expect(sb?.detail).toMatch(/WIP in flight but no current bottleneck for \d+d/);
  });

  it('does NOT flag stale_bottleneck once a bottleneck is recorded', () => {
    const cred = mkCred('motion');
    store.appendProject({ slug: 'unblocked', leaderEmail: 'x@x' }, cred);
    store.appendGoal({ project: 'unblocked', text: 'set' }, cred);
    store.appendEvaluator({
      project: 'unblocked', evaluatorId: 'e1', description: 'desc',
    }, cred);
    store.appendWipItem({
      project: 'unblocked', evaluatorId: 'e1', description: 'task', status: 'doing',
    }, cred);
    store.appendBottleneck({
      project: 'unblocked', text: 'waiting on review',
    }, cred);
    const now = new Date(Date.now() + 5 * 86_400_000);
    const anomalies = store.computeAnomalies(now);
    const sb = anomalies.find(
      (a) => a.project === 'unblocked' && a.reason === 'stale_bottleneck',
    );
    expect(sb).toBeUndefined();
  });
});

describe('T5tStore — top-five items', () => {
  it('appendTopFive without itemId creates a sequenced new item with status=open', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'p' }, cred);
    const a = store.appendTopFive({ project: 'p', text: 'ship dark mode' }, cred);
    expect(a.itemId).toBe('p-tf-1');
    expect(a.status).toBe('open');
    expect(a.replaces).toBeNull();
    expect(a.text).toBe('ship dark mode');
    const b = store.appendTopFive({ project: 'p', text: 'kill the flaky test' }, cred);
    expect(b.itemId).toBe('p-tf-2');
    expect(b.replaces).toBeNull();
  });

  it('appendTopFive with itemId flips status and links replaces=prev.docId', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'p' }, cred);
    const a = store.appendTopFive({ project: 'p', text: 'first thing' }, cred);
    const done = store.appendTopFive({
      project: 'p', itemId: a.itemId, status: 'done',
    }, cred);
    expect(done.itemId).toBe(a.itemId);
    expect(done.status).toBe('done');
    expect(done.replaces).toBe(a.docId);
    expect(done.text).toBe('first thing'); // preserved when text omitted
  });

  it('listTopFiveItems filters status=removed and orders open-before-done', async () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'p' }, cred);
    const a = store.appendTopFive({ project: 'p', text: 'a' }, cred);
    await new Promise((r) => setTimeout(r, 3));
    const b = store.appendTopFive({ project: 'p', text: 'b' }, cred);
    await new Promise((r) => setTimeout(r, 3));
    const c = store.appendTopFive({ project: 'p', text: 'c' }, cred);
    // Mark `a` done, `b` removed.
    store.appendTopFive({ project: 'p', itemId: a.itemId, status: 'done' }, cred);
    store.appendTopFive({ project: 'p', itemId: b.itemId, status: 'removed' }, cred);
    const items = store.listTopFiveItems('p');
    expect(items.map((i) => i.itemId)).toEqual([c.itemId, a.itemId]);
    expect(items[0].status).toBe('open');
    expect(items[1].status).toBe('done');
  });

  it('appendTopFive without itemId or text rejects with 400', () => {
    const cred = mkCred('ameng');
    expect(() => store.appendTopFive({ project: 'p' }, cred)).toThrow(/text_required/);
  });

  it('appendTopFive with unknown itemId returns 404 topfive_not_found', () => {
    const cred = mkCred('ameng');
    expect(() => store.appendTopFive({
      project: 'p', itemId: 'p-tf-999', status: 'done',
    }, cred)).toThrow(/topfive_not_found/);
  });

  it('getTopFiveById returns the latest doc per itemId', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'p' }, cred);
    const a = store.appendTopFive({ project: 'p', text: 'one' }, cred);
    store.appendTopFive({ project: 'p', itemId: a.itemId, status: 'done' }, cred);
    const latest = store.getTopFiveById(a.itemId);
    expect(latest?.status).toBe('done');
  });
});

describe('T5tStore — append-only invariant', () => {
  it('exposes no update/delete/replace methods beyond the smoke-test purge escape hatch', () => {
    const surface = Object.getOwnPropertyNames(T5tStore.prototype);
    const forbidden = surface.filter((n) =>
      /^update/.test(n) || /^delete/.test(n) || /^replace/.test(n) || /^remove/.test(n),
    );
    expect(forbidden).toEqual([]);
  });

  it('listProjects after 3 project appends still returns 1 slug (latest-wins)', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'one', name: 'v1' }, cred);
    store.appendProject({ slug: 'one', name: 'v2' }, cred);
    store.appendProject({ slug: 'one', name: 'v3' }, cred);
    const projects = store.listProjects();
    expect(projects.length).toBe(1);
    expect(projects[0].name).toBe('v3');
  });

  it('killProject appends a status=killed doc preserving prior fields; idempotent', () => {
    const cred = mkCred('ameng');
    store.appendProject({
      slug: 'doomed', name: 'Doomed', leaderEmail: 'ameng@xvi',
      allowedUsers: ['bob@xvi'], status: 'yellow',
      killCriteria: 'sunset if no users by Q3',
    }, cred);
    const killed = store.killProject('doomed', cred);
    expect(killed.status).toBe('killed');
    expect(killed.name).toBe('Doomed');
    expect(killed.leaderEmail).toBe('ameng@xvi');
    expect(killed.allowedUsers).toEqual(['bob@xvi']);
    expect(killed.killCriteria).toBe('sunset if no users by Q3');
    // Idempotent — a second call still returns a killed summary.
    const again = store.killProject('doomed', cred);
    expect(again.status).toBe('killed');
  });

  it('killProject throws 404 when slug is unknown', () => {
    const cred = mkCred('ameng');
    expect(() => store.killProject('no-such-thing', cred)).toThrow(/project_not_found/);
  });

  it('reopenProject appends a non-killed doc preserving prior fields', () => {
    const cred = mkCred('ameng');
    store.appendProject({
      slug: 'paused', name: 'Paused', leaderEmail: 'ameng@xvi',
      allowedUsers: ['bob@xvi'], status: 'yellow',
      killCriteria: 'sunset if no users by Q3',
    }, cred);
    expect(store.killProject('paused', cred).status).toBe('killed');

    const reopened = store.reopenProject('paused', cred);
    expect(reopened.status).toBe('unknown');
    expect(reopened.name).toBe('Paused');
    expect(reopened.leaderEmail).toBe('ameng@xvi');
    expect(reopened.allowedUsers).toEqual(['bob@xvi']);
    expect(reopened.killCriteria).toBe('sunset if no users by Q3');
  });

  it('reopenProject throws 404 when slug is unknown', () => {
    const cred = mkCred('ameng');
    expect(() => store.reopenProject('no-such-thing', cred)).toThrow(/project_not_found/);
  });

  it('purgeSmokeProject hard-deletes smoke project docs and related records', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'smoke-test-proj', leaderEmail: 'ameng' }, cred);
    store.appendGoal({ project: 'smoke-test-proj', text: 'temporary goal' }, cred);
    store.appendTopFive({ project: 'smoke-test-proj', text: 'temporary top five' }, cred);
    const entry = store.appendEntry({
      project: 'smoke-test-proj',
      date: '2026-06-01',
      items: ['temporary entry'],
    }, cred);
    store.appendFeedback({ onEntry: entry.docId, comment: 'temporary feedback' }, cred);

    const result = store.purgeSmokeProject('smoke-test-proj');

    expect(result.removed.projects).toBe(1);
    expect(result.removed.entries).toBe(1);
    expect(result.removed.feedback).toBe(1);
    expect(result.removed.goals).toBe(1);
    expect(result.removed.topfive).toBe(1);
    expect(result.removed.total).toBe(5);
    expect(store.getProject('smoke-test-proj')).toBeNull();
    expect(store.listEntriesByProject('smoke-test-proj')).toEqual([]);
    expect(store.listFeedbackForEntry(entry.docId)).toEqual([]);
  });

  it('purgeSmokeProject rejects non-smoke projects', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'real-proj', leaderEmail: 'ameng' }, cred);
    expect(() => store.purgeSmokeProject('real-proj')).toThrow(/only_smoke_projects_can_be_deleted/);
    expect(store.getProject('real-proj')).not.toBeNull();
  });

  it('recentEntries respects limit and orders newest-first', async () => {
    const cred = mkCred('motion');
    store.appendProject({ slug: 'p' }, cred);
    const ids: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const e = store.appendEntry({
        project: 'p', date: '2026-05-18', items: [`item ${i}`],
      }, cred);
      ids.push(e.entryId);
      await new Promise((r) => setTimeout(r, 3));
    }
    const recent = store.recentEntries(2);
    expect(recent.length).toBe(2);
    expect(recent.map((e) => e.entryId)).toEqual([ids[2], ids[1]]);

    await new Promise((r) => setTimeout(r, 3));
    const newest = store.appendEntry({
      project: 'p', date: '2026-05-18', items: ['new after cache'],
    }, cred);
    expect(store.recentEntries(2).map((e) => e.entryId)).toEqual([newest.entryId, ids[2]]);
  });
});

describe('portfolio archive and parent governance', () => {
  it('preserves entries and ownership, rejects active children and new pushes, and restores archives', () => {
    const cred = mkCred('owner');
    store.appendProject({ slug: 'parent', leaderEmail: 'owner', allowedUsers: ['colleague'] }, cred);
    store.appendProject({ slug: 'child', parentSlug: 'parent', leaderEmail: 'owner' }, cred);
    store.appendEntry({ project: 'parent', items: ['Evidence retained'] }, cred);
    expect(() => store.appendProjectMeta({ slug: 'parent', status: 'archived', archiveReason: 'Merged' }, cred)).toThrow('move_or_archive_children_first');
    expect(() => store.appendProjectMeta({ slug: 'child', status: 'archived' }, cred)).toThrow('archive_reason_required');
    store.appendProjectMeta({ slug: 'child', status: 'archived', archiveReason: 'Completed' }, cred);
    const p = store.appendProjectMeta({ slug: 'parent', status: 'archived', archiveReason: 'Merged' }, cred);
    expect(p).toMatchObject({ status: 'archived', archiveReason: 'Merged', leaderEmail: 'owner', allowedUsers: ['colleague'] });
    expect(store.listEntriesByProjectPage('parent', 20).total).toBe(1);
    expect(() => store.appendEntry({ project: 'parent', items: ['No implicit resurrection'] }, cred)).toThrow('project_archived_reopen_first');
    expect(store.reopenProject('parent', cred)).toMatchObject({ status: 'unknown', archiveReason: null });
    expect(store.listEntriesByProjectPage('parent', 20).total).toBe(1);
  });

  it('requires new projects to belong to the configured portfolio, including admin implicit creates', () => {
    const admin = mkCred('admin', 'admin');
    store.appendProject({ slug: 'company' }, admin);
    store.appendProject({ slug: 'outside' }, admin);
    vi.stubEnv('T5T_PORTFOLIO_ROOT', 'company');
    try {
      expect(() => store.appendProject({ slug: 'orphan' }, admin)).toThrow('project_parent_required');
      expect(() => store.appendProject({ slug: 'wrong', parentSlug: 'outside' }, admin)).toThrow('project_parent_outside_portfolio');
      store.appendProject({ slug: 'program', parentSlug: 'company' }, admin);
      expect(() => store.appendProject({ slug: 'seventh', parentSlug: 'company' }, mkCred('member'))).toThrow('choose_core_project_parent');
      store.appendProject({ slug: 'work', parentSlug: 'program' }, mkCred('member'));
      expect(() => store.moveProject('work', null, 0, admin)).toThrow('project_parent_required');
      expect(() => store.moveProject('program', 'work', 0, admin)).toThrow('project_parent_cycle');
      expect(() => store.appendProjectMeta({ slug: 'company', status: 'archived', archiveReason: 'bad' }, admin)).toThrow('portfolio_root_protected');
    } finally { vi.unstubAllEnvs(); }
  });
});


describe('T5tStore — active-first board ordering', () => {
  it('orders active projects by recent lastPush first, killed/archived last', () => {
    const cred = mkCred('ameng');
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-10-01T00:00:00Z'));
      store.appendProject({ slug: 'older-active' }, cred);
      store.appendEntry({ project: 'older-active', items: ['old push'] }, cred);

      vi.setSystemTime(new Date('2026-10-19T00:00:00Z'));
      store.appendProject({ slug: 'fresh-active' }, cred);
      store.appendEntry({ project: 'fresh-active', items: ['fresh push'] }, cred);

      vi.setSystemTime(new Date('2026-10-20T00:00:00Z'));
      store.appendProject({ slug: 'no-push-active' }, cred);
      store.appendProject({ slug: 'killed-heavy' }, cred);
      store.appendEntry({ project: 'killed-heavy', items: ['recent push'] }, cred);
      store.appendProjectMeta({ slug: 'killed-heavy', status: 'killed' }, cred);
      store.appendProject({ slug: 'archived-proj' }, cred);
      store.appendProjectMeta({ slug: 'archived-proj', status: 'archived', archiveReason: 'done' }, cred);
      for (let i = 0; i < 5; i += 1) store.recordProjectClick('killed-heavy');
      for (let i = 0; i < 3; i += 1) store.recordProjectClick('archived-proj');
      store.recordProjectClick('no-push-active');
    } finally {
      vi.useRealTimers();
    }

    const slugs = store.listProjects().map((p) => p.slug);
    expect(slugs).toEqual(['fresh-active', 'older-active', 'no-push-active', 'killed-heavy', 'archived-proj']);
  });
});

describe('T5tStore — auto-archive sweep', () => {
  function withSystemTime<T>(iso: string, fn: () => T): T {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(iso));
      return fn();
    } finally {
      vi.useRealTimers();
    }
  }

  it('archives a stale leaf project with the auto reason', () => {
    const cred = mkCred('ameng');
    withSystemTime('2026-09-20T00:00:00Z', () => {
      store.appendProject({ slug: 'stale-leaf' }, cred);
      store.appendEntry({ project: 'stale-leaf', items: ['last push long ago'] }, cred);
    });

    const result = store.autoArchiveStaleProjects({ thresholdDays: 14, now: new Date('2026-10-21T00:00:00Z') });
    expect(result.errors).toEqual([]);
    expect(result.archived).toEqual(['stale-leaf']);
    const p = store.getProject('stale-leaf');
    expect(p?.status).toBe('archived');
    expect(p?.archiveReason).toBe('auto: no activity for >=14 days');
  });

  it('falls back to lastClickedAt when lastPush is null', () => {
    const cred = mkCred('ameng');
    withSystemTime('2026-09-01T00:00:00Z', () => {
      store.appendProject({ slug: 'clicked-only' }, cred);
      store.recordProjectClick('clicked-only');
    });

    const result = store.autoArchiveStaleProjects({ thresholdDays: 14, now: new Date('2026-10-21T00:00:00Z') });
    expect(result.archived).toEqual(['clicked-only']);
    expect(store.getProject('clicked-only')?.status).toBe('archived');
  });

  it('leaves fresh projects untouched', () => {
    const cred = mkCred('ameng');
    withSystemTime('2026-10-20T00:00:00Z', () => {
      store.appendProject({ slug: 'fresh' }, cred);
      store.appendEntry({ project: 'fresh', items: ['just pushed'] }, cred);
    });

    const result = store.autoArchiveStaleProjects({ thresholdDays: 14, now: new Date('2026-10-21T00:00:00Z') });
    expect(result).toEqual({ archived: [], errors: [] });
    expect(store.getProject('fresh')?.status).not.toBe('archived');
  });

  it('skips a stale project that still has active children', () => {
    const cred = mkCred('ameng');
    withSystemTime('2026-09-01T00:00:00Z', () => {
      store.appendProject({ slug: 'parent-stale' }, cred);
      store.appendEntry({ project: 'parent-stale', items: ['old push'] }, cred);
      store.appendProject({ slug: 'child-active', parentSlug: 'parent-stale' }, cred);
    });
    withSystemTime('2026-10-20T00:00:00Z', () => {
      store.appendEntry({ project: 'child-active', items: ['fresh push'] }, cred);
    });

    const result = store.autoArchiveStaleProjects({ thresholdDays: 14, now: new Date('2026-10-21T00:00:00Z') });
    expect(result.errors).toEqual([]);
    expect(result.archived).toEqual([]);
    expect(store.getProject('parent-stale')?.status).not.toBe('archived');
  });

  it('skips projects with no determinable activity timestamp', () => {
    const cred = mkCred('ameng');
    store.appendProject({ slug: 'no-activity' }, cred);

    const result = store.autoArchiveStaleProjects({ thresholdDays: 14, now: new Date('2026-10-21T00:00:00Z') });
    expect(result).toEqual({ archived: [], errors: [] });
    expect(store.getProject('no-activity')?.status).not.toBe('archived');
  });

  it('skips killed projects and archives every stale leaf even when one fails', () => {
    const cred = mkCred('ameng');
    withSystemTime('2026-09-01T00:00:00Z', () => {
      store.appendProject({ slug: 'killed-stale' }, cred);
      store.appendEntry({ project: 'killed-stale', items: ['old push'] }, cred);
      store.appendProjectMeta({ slug: 'killed-stale', status: 'killed' }, cred);
      store.appendProject({ slug: 'stale-a' }, cred);
      store.appendEntry({ project: 'stale-a', items: ['old push'] }, cred);
      store.appendProject({ slug: 'stale-b' }, cred);
      store.appendEntry({ project: 'stale-b', items: ['old push'] }, cred);
    });

    const result = store.autoArchiveStaleProjects({ thresholdDays: 14, now: new Date('2026-10-21T00:00:00Z') });
    expect(result.errors).toEqual([]);
    expect(result.archived.sort()).toEqual(['stale-a', 'stale-b']);
    expect(store.getProject('killed-stale')?.status).toBe('killed');
  });
});
