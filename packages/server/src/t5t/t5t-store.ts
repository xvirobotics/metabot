import * as crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Logger } from 'pino';
import type { Credential } from '../auth/credentials.js';
import type { MemoryStore } from '../memory/memory-store.js';
import type { T5tFolderIds } from './folder-ids.js';
import type {
  AnomalyItem,
  Bottleneck,
  Evaluator,
  FeedbackEntry,
  Goal,
  ProjectCreateInput,
  ProjectMetaInput,
  ProjectSummary,
  ProjectTreeNode,
  ProjectTreeResponse,
  T5TEntry,
  TopFiveItem,
  TopFiveStatus,
  WIPBoardColumn,
  WIPItem,
  WipStatus,
} from './types.js';

/**
 * Stale-project threshold in days. Mirrors t5t-portal SETTINGS.stale_threshold_days
 * default (7). Constant for v1 — promote to env if a caller asks.
 */
const STALE_DAYS = 7;
const STALE_BOTTLENECK_DAYS = 3;
const NO_GOAL_GRACE_HOURS = 24;
const READ_CACHE_TTL_MS = 15_000;

/** Synthetic system identity used by the auto-archive sweep. */
const T5T_AUTO_ARCHIVE_CREDENTIAL: Credential = {
  id: 'system-t5t-auto-archive',
  tokenHash: '',
  botName: 't5t-auto-archive',
  ownerName: 't5t-auto-archive',
  role: 'admin',
  writableNamespaces: [],
  readableNamespaces: [],
  publishSkill: false,
  createdAt: 0,
  revokedAt: null,
  lastUsedAt: null,
  notes: 'system identity for the T5T auto-archive sweep',
  synthetic: true,
};

/**
 * Every payload carries `appendSeq` — a process-monotonic counter set in
 * `createDoc()` right before persistence. It exists ONLY to break createdAt
 * ties (two appends in the same millisecond, common under test load), so
 * latest-doc-wins remains deterministic. Read paths compare on the tuple
 * `(createdAt, appendSeq)` via `isNewer()`.
 */
interface ProjectDoc {
  kind: 'project';
  slug: string;
  name: string;
  leaderEmail: string | null;
  allowedUsers: string[];
  status: ProjectSummary['status'];
  killCriteria: string | null;
  archiveReason?: string | null;
  parentSlug: string | null;
  order: number;
  author: string;
  authorCanonical: string;
  createdAt: string;
  appendSeq: number;
}

interface GoalDoc {
  kind: 'goal';
  project: string;
  goalId: string;
  text: string;
  author: string;
  authorCanonical: string;
  replaces: string | null;
  createdAt: string;
  appendSeq: number;
}

interface EvaluatorDoc {
  kind: 'evaluator';
  project: string;
  evaluatorId: string;
  description: string;
  met: boolean;
  seq: number;
  author: string;
  authorCanonical: string;
  replaces: string | null;
  createdAt: string;
  appendSeq: number;
}

interface BottleneckDoc {
  kind: 'bottleneck';
  project: string;
  bottleneckId: string;
  text: string;
  cleared: boolean;
  author: string;
  authorCanonical: string;
  replaces: string | null;
  createdAt: string;
  appendSeq: number;
}

interface WipDoc {
  kind: 'wip';
  project: string;
  evaluatorId: string;
  wipId: string;
  description: string;
  status: WipStatus;
  author: string;
  authorCanonical: string;
  replaces: string | null;
  createdAt: string;
  appendSeq: number;
}

interface TopFiveDoc {
  kind: 'topfive';
  project: string;
  itemId: string;
  text: string;
  status: TopFiveStatus;
  author: string;
  authorCanonical: string;
  replaces: string | null;
  createdAt: string;
  appendSeq: number;
}

interface EntryDoc {
  kind: 't5t';
  entryId: string;
  project: string;
  author: string;
  authorCanonical: string;
  date: string;
  items: string[];
  retracts: string | null;
  createdAt: string;
  appendSeq: number;
}

interface FeedbackDoc {
  kind: 'feedback';
  feedbackId: string;
  onEntry: string;
  from: string;
  fromCanonical: string;
  mentions: string[];
  comment: string;
  createdAt: string;
  appendSeq: number;
}

interface ProjectReadIndex {
  goals: Map<string, string>;
  bottlenecks: Map<string, Bottleneck>;
  evaluators: Map<string, Evaluator[]>;
  lastEntries: Map<string, EntryDoc>;
  usage: Map<string, { clickCount: number; lastClickedAt: string | null }>;
}

export interface AppendEntryInput {
  project: string;
  items: string[];
  date?: string;
  retracts?: string | null;
}

export interface AutoArchiveSweepResult {
  archived: string[];
  errors: { slug: string; error: string }[];
}

/** One page of project entries from `listEntriesByProjectPage`. */
export interface EntriesPage {
  entries: T5TEntry[];
  total: number;
  nextCursor: string | null;
}

interface EntryIndexRow {
  id: string;
  content: Buffer | string;
  created_at: string;
  append_seq: number;
  entry_doc_id: string;
}

interface EntriesCursor {
  createdAt: string;
  appendSeq: number;
  docId: string;
}

function encodeEntriesCursor(cursor: EntriesCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

function decodeEntriesCursor(raw: string): EntriesCursor | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<EntriesCursor>;
    if (typeof parsed.createdAt !== 'string' || !parsed.createdAt) return null;
    if (typeof parsed.docId !== 'string' || !parsed.docId) return null;
    return {
      createdAt: parsed.createdAt,
      appendSeq: typeof parsed.appendSeq === 'number' && Number.isFinite(parsed.appendSeq) ? parsed.appendSeq : 0,
      docId: parsed.docId,
    };
  } catch {
    return null;
  }
}

export interface AppendFeedbackInput {
  onEntry: string;
  comment: string;
  mentions?: string[];
}

export interface AppendGoalInput {
  project: string;
  text: string;
}

export interface AppendEvaluatorInput {
  project: string;
  evaluatorId: string;
  description: string;
  met?: boolean;
}

export interface AppendBottleneckInput {
  project: string;
  text?: string | null;
  clear?: boolean;
}

export interface AppendWipInput {
  project: string;
  evaluatorId: string;
  description: string;
  status?: WipStatus;
  wipId?: string;
}

export interface AppendTopFiveInput {
  project: string;
  text?: string;
  itemId?: string;
  status?: TopFiveStatus;
}

export interface PurgeSmokeProjectResult {
  slug: string;
  removed: {
    projects: number;
    entries: number;
    feedback: number;
    goals: number;
    evaluators: number;
    bottlenecks: number;
    wip: number;
    topfive: number;
    usage: number;
    total: number;
  };
}

/**
 * Append-only T5T domain store over the in-process MemoryStore.
 *
 * Hard constraint (mirrors t5t-portal arch §1): no update / delete / replace
 * methods exist. Every state change is a new document. Latest-doc-wins is
 * computed at read time. If a caller wants to "edit" a goal, they append a
 * new Goal doc; the prior doc stays put.
 *
 * Storage layout: each doc kind lives in its own folder (UUIDs resolved at
 * boot by `loadT5tFolderIds`). Doc title = stable logical id per kind
 * (project=slug, goal=`${slug}-goal-<seq>`, evaluator=`${slug}-eval-<eid>-<seq>`,
 * bottleneck=`${slug}-bn-<seq>`, wip=`${slug}-wip-<seq>`,
 * entry=`<YYYY-MM-DD>-<author>-<seq>`, feedback=`${onEntry}-fb-<seq>`).
 * Doc content = JSON-encoded payload (kept simple — no YAML frontmatter
 * dependency in metabot-core).
 */
export class T5tStore {
  private memory: MemoryStore;
  private db: Database.Database;
  private folderIds: T5tFolderIds;
  private logger: Logger;
  private appendCounter = 0;
  private projectsCache: { expiresAt: number; projects: ProjectSummary[] } | null = null;
  private treeCache: { expiresAt: number; tree: ProjectTreeResponse } | null = null;
  private recentEntriesCache = new Map<number, { expiresAt: number; entries: T5TEntry[] }>();

  constructor(memory: MemoryStore, folderIds: T5tFolderIds, logger: Logger) {
    this.memory = memory;
    this.db = memory.database;
    this.folderIds = folderIds;
    this.logger = logger;
    this.initUsageSchema();
    this.initEntryIndexSchema();
  }

  private initUsageSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS t5t_project_usage (
        slug            TEXT PRIMARY KEY,
        click_count     INTEGER NOT NULL DEFAULT 0,
        last_clicked_at TEXT
      );
      CREATE INDEX IF NOT EXISTS t5t_project_usage_sort_idx
        ON t5t_project_usage(click_count DESC, last_clicked_at DESC);
    `);
  }

  private initEntryIndexSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS t5t_entry_index (
        entry_doc_id TEXT PRIMARY KEY,
        project      TEXT NOT NULL,
        entry_id     TEXT NOT NULL,
        author       TEXT NOT NULL,
        created_at   TEXT NOT NULL,
        append_seq   INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS t5t_entry_index_project_latest_idx
        ON t5t_entry_index(project, created_at DESC, append_seq DESC, entry_doc_id DESC);
      CREATE INDEX IF NOT EXISTS t5t_entry_index_latest_idx
        ON t5t_entry_index(created_at DESC, append_seq DESC, entry_doc_id DESC);
    `);
    this.refreshEntryIndexIfNeeded();
  }

  // ---- read: projects ----

  listProjects(): ProjectSummary[] {
    const now = Date.now();
    if (this.projectsCache && this.projectsCache.expiresAt > now) {
      return [...this.projectsCache.projects];
    }
    const byProject = this.latestProjectDocs();
    const index = this.buildProjectReadIndex(new Set(byProject.keys()));
    const summaries: ProjectSummary[] = [];
    for (const p of byProject.values()) summaries.push(this.enrichProject(p, index));
    // Active projects first, most-recently-pushed first; killed/archived sink
    // to the bottom in the legacy click order. The web flat board renders this
    // server order verbatim.
    summaries.sort((a, b) => {
      const aInactive = a.status === 'killed' || a.status === 'archived';
      const bInactive = b.status === 'killed' || b.status === 'archived';
      if (aInactive !== bInactive) return aInactive ? 1 : -1;
      if (!aInactive) {
        const byPush = compareNullableIsoDesc(a.lastPush, b.lastPush);
        if (byPush !== 0) return byPush;
      }
      return (
        b.clickCount - a.clickCount ||
        compareNullableIsoDesc(a.lastClickedAt, b.lastClickedAt) ||
        a.slug.localeCompare(b.slug)
      );
    });
    this.projectsCache = { expiresAt: now + READ_CACHE_TTL_MS, projects: summaries };
    return [...summaries];
  }

  getProject(slug: string): ProjectSummary | null {
    let latest: ProjectDoc | null = null;
    for (const doc of this.loadDocs<ProjectDoc>(this.folderIds.projects, 'project')) {
      if (doc.payload.slug !== slug) continue;
      if (!latest || isNewer(doc.payload, latest)) {
        latest = doc.payload;
      }
    }
    return latest ? this.enrichProject(latest, this.buildProjectReadIndex()) : null;
  }

  recordProjectClick(slug: string): void {
    const now = nowISO();
    this.db
      .prepare(
        `
      INSERT INTO t5t_project_usage (slug, click_count, last_clicked_at)
      VALUES (?, 1, ?)
      ON CONFLICT(slug) DO UPDATE SET
        click_count = click_count + 1,
        last_clicked_at = excluded.last_clicked_at
    `,
      )
      .run(slug, now);
    this.invalidateReadCaches();
  }

  /**
   * Cheap PK lookup of the usage counters for one project. Lets the detail
   * route reflect the just-recorded click without a second full `getProject`
   * scan (the old route called getProject twice — once before and once after
   * `recordProjectClick` — which doubled the folder scans on every read).
   */
  getProjectUsage(slug: string): { clickCount: number; lastClickedAt: string | null } {
    const row = this.db
      .prepare('SELECT click_count, last_clicked_at FROM t5t_project_usage WHERE slug = ?')
      .get(slug) as { click_count: number; last_clicked_at: string | null } | undefined;
    return row
      ? { clickCount: row.click_count, lastClickedAt: row.last_clicked_at }
      : { clickCount: 0, lastClickedAt: null };
  }

  private enrichProject(p: ProjectDoc, index: ProjectReadIndex): ProjectSummary {
    const goal = index.goals.get(p.slug) ?? null;
    const bn = index.bottlenecks.get(p.slug) ?? null;
    const evals = index.evaluators.get(p.slug) ?? [];
    const lastEntry = index.lastEntries.get(p.slug) ?? null;
    const usage = index.usage.get(p.slug) ?? { clickCount: 0, lastClickedAt: null };
    const collaborators = normalizeCollaborators(p.allowedUsers || []);
    return {
      slug: p.slug,
      name: p.name || p.slug,
      leaderEmail: p.leaderEmail ?? null,
      allowedUsers: collaborators,
      collaborators,
      status: p.status || 'unknown',
      killCriteria: p.killCriteria ?? null,
      archiveReason: p.archiveReason ?? null,
      parentSlug: normalizeParentSlug(p.parentSlug),
      order: Number.isFinite(p.order) ? p.order : 0,
      goal,
      bottleneck: bn,
      evaluators: evals,
      lastPush: lastEntry ? lastEntry.createdAt : null,
      lastAuthor: lastEntry ? lastEntry.author : null,
      clickCount: usage.clickCount,
      lastClickedAt: usage.lastClickedAt,
    };
  }

  /**
   * Build all project enrichment data in one pass per append-only folder.
   * listProjects() used to rescan four full folders and query usage once for
   * every project (an N+1 pattern that made the 88-project tree take seconds).
   */
  private buildProjectReadIndex(projectSlugs?: Set<string>): ProjectReadIndex {
    const goals = new Map<string, GoalDoc>();
    for (const doc of this.loadDocs<GoalDoc>(this.folderIds.goals, 'goal')) {
      const current = goals.get(doc.payload.project);
      if (!current || isNewer(doc.payload, current)) goals.set(doc.payload.project, doc.payload);
    }

    const bottleneckDocs = new Map<string, BottleneckDoc & { docId: string }>();
    for (const doc of this.loadDocs<BottleneckDoc>(this.folderIds.bottlenecks, 'bottleneck')) {
      const current = bottleneckDocs.get(doc.payload.project);
      if (!current || isNewer(doc.payload, current)) {
        bottleneckDocs.set(doc.payload.project, { ...doc.payload, docId: doc.docId });
      }
    }
    const bottlenecks = new Map<string, Bottleneck>();
    for (const [project, doc] of bottleneckDocs) {
      if (!doc.cleared) bottlenecks.set(project, bottleneckDocToBottleneck(doc, doc.docId));
    }

    const evaluatorDocs = new Map<string, EvaluatorDoc & { docId: string }>();
    for (const doc of this.loadDocs<EvaluatorDoc>(this.folderIds.evaluators, 'evaluator')) {
      const key = `${doc.payload.project}\0${doc.payload.evaluatorId}`;
      const current = evaluatorDocs.get(key);
      if (!current || isNewer(doc.payload, current)) {
        evaluatorDocs.set(key, { ...doc.payload, docId: doc.docId });
      }
    }
    const evaluators = new Map<string, Evaluator[]>();
    for (const doc of evaluatorDocs.values()) {
      const items = evaluators.get(doc.project) ?? [];
      items.push(evaluatorDocToEvaluator(doc, doc.docId));
      evaluators.set(doc.project, items);
    }
    for (const items of evaluators.values()) {
      items.sort((a, b) => a.evaluatorId.localeCompare(b.evaluatorId));
    }

    const lastEntries = new Map<string, EntryDoc>();
    for (const doc of this.latestEntryDocsByProject(projectSlugs)) {
      const current = lastEntries.get(doc.payload.project);
      if (!current || isNewer(doc.payload, current)) lastEntries.set(doc.payload.project, doc.payload);
    }

    const usage = new Map<string, { clickCount: number; lastClickedAt: string | null }>();
    const rows = this.db.prepare('SELECT slug, click_count, last_clicked_at FROM t5t_project_usage').all() as {
      slug: string;
      click_count: number;
      last_clicked_at: string | null;
    }[];
    for (const row of rows) {
      usage.set(row.slug, { clickCount: row.click_count, lastClickedAt: row.last_clicked_at });
    }

    return {
      goals: new Map([...goals].map(([project, doc]) => [project, doc.text])),
      bottlenecks,
      evaluators,
      lastEntries,
      usage,
    };
  }

  appendProject(
    input: ProjectCreateInput,
    cred: Credential,
    opts?: { bypassPortfolioRootGuard?: boolean },
  ): ProjectSummary {
    if (!input.slug) throw httpErr(400, 'slug_required');
    const slug = input.slug.trim();
    if (!slug) throw httpErr(400, 'slug_required');
    const parentSlug = normalizeParentSlug(input.parentSlug);
    this.assertValidParent(slug, parentSlug);
    const previous = this.getProject(slug);
    const root = process.env.T5T_PORTFOLIO_ROOT?.trim();
    const status = input.status || 'unknown';
    const inactive = status === 'archived' || status === 'killed';
    if (root === slug && (inactive || (!previous && cred.role !== 'admin')))
      throw httpErr(403, 'portfolio_root_protected');
    if (root && !inactive && !opts?.bypassPortfolioRootGuard) {
      if (slug === root) {
        if (parentSlug) throw httpErr(400, 'portfolio_root_cannot_move');
      } else if (
        !previous ||
        previous.parentSlug !== parentSlug ||
        previous.status === 'archived' ||
        previous.status === 'killed'
      ) {
        if (!parentSlug) throw httpErr(400, 'project_parent_required: create with --parent under ' + root);
        const projects = this.latestProjectDocs();
        let cursor: string | null = parentSlug;
        while (cursor && cursor !== root) cursor = projects.get(cursor)?.parentSlug ?? null;
        if (cursor !== root) throw httpErr(400, 'project_parent_outside_portfolio');
        if (parentSlug === root && cred.role !== 'admin') throw httpErr(403, 'choose_core_project_parent');
      }
    }
    if (!inactive && parentSlug) {
      const parent = this.getProject(parentSlug);
      if (parent?.status === 'archived' || parent?.status === 'killed') throw httpErr(400, 'project_parent_inactive');
    }
    if (status === 'archived') {
      if (!input.archiveReason?.trim()) throw httpErr(400, 'archive_reason_required');
      if (this.listProjects().some((p) => p.parentSlug === slug && p.status !== 'archived' && p.status !== 'killed')) {
        throw httpErr(409, 'move_or_archive_children_first');
      }
    }
    const createdAt = nowISO();
    const payload: ProjectDoc = {
      kind: 'project',
      slug,
      name: input.name || slug,
      leaderEmail: input.leaderEmail ?? null,
      allowedUsers: input.allowedUsers || [],
      status: input.status || 'unknown',
      killCriteria: input.killCriteria ?? null,
      archiveReason: status === 'archived' ? input.archiveReason!.trim() : null,
      parentSlug,
      order: Number.isFinite(input.order) ? Number(input.order) : 0,
      author: cred.botName,
      authorCanonical: cred.botName,
      createdAt,
      appendSeq: 0,
    };
    const seq = this.nextSeq(this.folderIds.projects, `${slug}-v`);
    const title = `${slug}-v${seq}`;
    this.createDoc(this.folderIds.projects, title, payload, ['t5t-project', slug, cred.botName], cred);
    return this.getProject(slug)!;
  }

  appendProjectMeta(
    input: ProjectMetaInput,
    cred: Credential,
    opts?: { bypassPortfolioRootGuard?: boolean },
  ): ProjectSummary {
    const cur = this.getProject(input.slug);
    if (!cur) throw httpErr(404, 'project_not_found');
    return this.appendProject(
      {
        slug: cur.slug,
        name: input.name ?? cur.name,
        leaderEmail: input.leaderEmail !== undefined ? input.leaderEmail : cur.leaderEmail,
        allowedUsers: input.allowedUsers ?? cur.allowedUsers,
        status: input.status ?? cur.status,
        killCriteria: input.killCriteria !== undefined ? input.killCriteria : cur.killCriteria,
        archiveReason: input.archiveReason !== undefined ? input.archiveReason : cur.archiveReason,
        parentSlug: input.parentSlug !== undefined ? input.parentSlug : cur.parentSlug,
        order: input.order !== undefined ? input.order : cur.order,
      },
      cred,
      opts,
    );
  }

  moveProject(slug: string, parentSlug: string | null, order: number | undefined, cred: Credential): ProjectSummary {
    const cur = this.getProject(slug);
    if (!cur) throw httpErr(404, 'project_not_found');
    return this.appendProjectMeta(
      {
        slug,
        parentSlug,
        order: order !== undefined ? order : cur.order,
      },
      cred,
    );
  }

  getProjectTree(): ProjectTreeResponse {
    const now = Date.now();
    if (this.treeCache && this.treeCache.expiresAt > now) {
      return this.treeCache.tree;
    }
    const tree = this.buildProjectTree(this.listProjects());
    this.treeCache = { expiresAt: now + READ_CACHE_TTL_MS, tree };
    return tree;
  }

  /**
   * Build a tree from an explicit project subset (uncached — used by the
   * scoped CLI tree read). A project whose parentSlug is absent from the
   * subset is promoted to a root, the same rule applied to a dangling
   * parentSlug in the full corpus.
   */
  buildProjectTree(projects: ProjectSummary[]): ProjectTreeResponse {
    const bySlug = new Map(projects.map((p) => [p.slug, p]));
    const childrenByParent = new Map<string, ProjectSummary[]>();
    const roots: ProjectSummary[] = [];
    for (const project of projects) {
      const parent = project.parentSlug;
      if (parent && bySlug.has(parent)) {
        const siblings = childrenByParent.get(parent) || [];
        siblings.push(project);
        childrenByParent.set(parent, siblings);
      } else {
        roots.push(project);
      }
    }
    const sortProjects = (items: ProjectSummary[]) => {
      items.sort((a, b) => {
        if (a.order !== b.order) return a.order - b.order;
        if (a.clickCount !== b.clickCount) return b.clickCount - a.clickCount;
        const clicked = compareNullableIsoDesc(a.lastClickedAt, b.lastClickedAt);
        if (clicked !== 0) return clicked;
        return (a.name || a.slug).localeCompare(b.name || b.slug);
      });
    };
    sortProjects(roots);
    for (const siblings of childrenByParent.values()) sortProjects(siblings);

    const build = (project: ProjectSummary, parentPath: string[], depth: number): ProjectTreeNode => {
      const path = [...parentPath, project.slug];
      const children = (childrenByParent.get(project.slug) || []).map((child) => build(child, path, depth + 1));
      return {
        project,
        slug: project.slug,
        name: project.name || project.slug,
        parentSlug: project.parentSlug,
        path,
        depth,
        children,
        rollup: computeNodeRollup(project, children),
      };
    };

    return {
      generatedAt: new Date().toISOString(),
      roots: roots.map((project) => build(project, [], 0)),
      projects,
    };
  }

  /**
   * Mark a project as killed by appending a NEW project doc with
   * `status='killed'`, preserving all other fields. Append-only: the prior
   * doc stays for audit; latest-doc-wins surfaces the killed state at read.
   * Owner-auth is enforced at the route layer (`ownerGate`). Idempotent —
   * calling again on an already-killed project just appends another doc.
   */
  killProject(slug: string, cred: Credential): ProjectSummary {
    const cur = this.getProject(slug);
    if (!cur) throw httpErr(404, 'project_not_found');
    return this.appendProject(
      {
        slug: cur.slug,
        name: cur.name,
        leaderEmail: cur.leaderEmail,
        allowedUsers: cur.allowedUsers,
        status: 'killed',
        killCriteria: cur.killCriteria,
        parentSlug: cur.parentSlug,
        order: cur.order,
      },
      cred,
    );
  }

  /**
   * Reopen a killed project by appending a NEW project doc with status reset to
   * `unknown`. This preserves the append-only audit trail and all project
   * metadata; latest-doc-wins surfaces the reopened state.
   */
  reopenProject(slug: string, cred: Credential): ProjectSummary {
    const cur = this.getProject(slug);
    if (!cur) throw httpErr(404, 'project_not_found');
    return this.appendProject(
      {
        slug: cur.slug,
        name: cur.name,
        leaderEmail: cur.leaderEmail,
        allowedUsers: cur.allowedUsers,
        status: 'unknown',
        killCriteria: cur.killCriteria,
        parentSlug: cur.parentSlug,
        order: cur.order,
      },
      cred,
    );
  }

  /**
   * Auto-archive sweep: archive leaf projects whose latest activity
   * (lastPush, falling back to lastClickedAt) is older than `thresholdDays`.
   * Projects with no determinable activity timestamp, active children, or the
   * configured portfolio root are skipped. A failure on one project is
   * collected into `errors` and never aborts the sweep.
   */
  autoArchiveStaleProjects(opts: { thresholdDays: number; now?: Date }): AutoArchiveSweepResult {
    const thresholdDays = opts.thresholdDays;
    const now = opts.now ?? new Date();
    const thresholdMs = thresholdDays * 86_400_000;
    const archiveReason = `auto: no activity for >=${thresholdDays} days`;
    const portfolioRoot = process.env.T5T_PORTFOLIO_ROOT?.trim() || null;
    const projects = this.listProjects();
    const parentsWithActiveChildren = new Set<string>();
    for (const p of projects) {
      if (p.parentSlug && p.status !== 'archived' && p.status !== 'killed') {
        parentsWithActiveChildren.add(p.parentSlug);
      }
    }
    const result: AutoArchiveSweepResult = { archived: [], errors: [] };
    for (const p of projects) {
      if (p.status === 'archived' || p.status === 'killed') continue;
      if (portfolioRoot && p.slug === portfolioRoot) continue;
      if (parentsWithActiveChildren.has(p.slug)) continue;
      const lastActivity = p.lastPush ?? p.lastClickedAt;
      if (!lastActivity) continue;
      const parsed = Date.parse(lastActivity);
      if (!Number.isFinite(parsed) || now.getTime() - parsed < thresholdMs) continue;
      try {
        this.appendProjectMeta({ slug: p.slug, status: 'archived', archiveReason }, T5T_AUTO_ARCHIVE_CREDENTIAL);
        this.logger.info({ slug: p.slug, lastActivity, thresholdDays }, 't5t auto-archived stale project');
        result.archived.push(p.slug);
      } catch (err) {
        this.logger.warn({ err, slug: p.slug }, 't5t auto-archive failed for project');
        result.errors.push({ slug: p.slug, error: (err as Error)?.message ?? String(err) });
      }
    }
    return result;
  }

  /**
   * Hard-delete test projects only. T5T is append-only for real projects, but
   * smoke-test data creates noisy permanent board entries. Keep this escape
   * hatch tightly scoped to slugs that start with "smoke".
   */
  purgeSmokeProject(slug: string): PurgeSmokeProjectResult {
    const normalized = slug.trim();
    if (!normalized) throw httpErr(400, 'project_required');
    if (!normalized.toLowerCase().startsWith('smoke')) {
      throw httpErr(400, 'only_smoke_projects_can_be_deleted');
    }
    if (!this.getProject(normalized)) throw httpErr(404, 'project_not_found');

    const entryDocIds = new Set(
      this.loadDocs<EntryDoc>(this.folderIds.entries, 't5t')
        .filter((doc) => doc.payload.project === normalized)
        .map((doc) => doc.docId),
    );

    const removed = {
      projects: this.purgeDocs(this.folderIds.projects, 'project', (doc: ProjectDoc) => doc.slug === normalized),
      entries: this.purgeDocs(this.folderIds.entries, 't5t', (doc: EntryDoc) => doc.project === normalized),
      feedback: this.purgeDocs(this.folderIds.feedback, 'feedback', (doc: FeedbackDoc) => entryDocIds.has(doc.onEntry)),
      goals: this.purgeDocs(this.folderIds.goals, 'goal', (doc: GoalDoc) => doc.project === normalized),
      evaluators: this.purgeDocs(
        this.folderIds.evaluators,
        'evaluator',
        (doc: EvaluatorDoc) => doc.project === normalized,
      ),
      bottlenecks: this.purgeDocs(
        this.folderIds.bottlenecks,
        'bottleneck',
        (doc: BottleneckDoc) => doc.project === normalized,
      ),
      wip: this.purgeDocs(this.folderIds.wip, 'wip', (doc: WipDoc) => doc.project === normalized),
      topfive: this.purgeDocs(this.folderIds.topfive, 'topfive', (doc: TopFiveDoc) => doc.project === normalized),
      usage: this.db.prepare('DELETE FROM t5t_project_usage WHERE slug = ?').run(normalized).changes,
      total: 0,
    };
    removed.total = Object.entries(removed)
      .filter(([key]) => key !== 'total')
      .reduce((sum, [, count]) => sum + count, 0);
    return { slug: normalized, removed };
  }

  // ---- read: goals ----

  getLatestGoal(slug: string): Goal | null {
    let latest: GoalDoc | null = null;
    let latestId = '';
    for (const doc of this.loadDocs<GoalDoc>(this.folderIds.goals, 'goal')) {
      if (doc.payload.project !== slug) continue;
      if (!latest || isNewer(doc.payload, latest)) {
        latest = doc.payload;
        latestId = doc.docId;
      }
    }
    return latest ? goalDocToGoal(latest, latestId) : null;
  }

  appendGoal(input: AppendGoalInput, cred: Credential): Goal {
    if (!input.project || !input.text) throw httpErr(400, 'project_and_text_required');
    const prev = this.getLatestGoal(input.project);
    const seq = this.nextSeq(this.folderIds.goals, `${input.project}-goal-`);
    const goalId = `${input.project}-goal-${seq}`;
    const createdAt = nowISO();
    const payload: GoalDoc = {
      kind: 'goal',
      project: input.project,
      goalId,
      text: input.text,
      author: cred.botName,
      authorCanonical: cred.botName,
      replaces: prev ? prev.goalId : null,
      createdAt,
      appendSeq: 0,
    };
    const docId = this.createDoc(
      this.folderIds.goals,
      goalId,
      payload,
      ['t5t-goal', input.project, cred.botName],
      cred,
    );
    return goalDocToGoal(payload, docId);
  }

  // ---- read: evaluators ----

  listEvaluators(slug: string): Evaluator[] {
    const byEvalId = new Map<string, EvaluatorDoc & { docId: string }>();
    for (const doc of this.loadDocs<EvaluatorDoc>(this.folderIds.evaluators, 'evaluator')) {
      if (doc.payload.project !== slug) continue;
      const cur = byEvalId.get(doc.payload.evaluatorId);
      if (!cur || isNewer(doc.payload, cur)) {
        byEvalId.set(doc.payload.evaluatorId, { ...doc.payload, docId: doc.docId });
      }
    }
    const out = [...byEvalId.values()].map((d) => evaluatorDocToEvaluator(d, d.docId));
    out.sort((a, b) => a.evaluatorId.localeCompare(b.evaluatorId));
    return out;
  }

  appendEvaluator(input: AppendEvaluatorInput, cred: Credential): Evaluator {
    if (!input.project || !input.evaluatorId) {
      throw httpErr(400, 'project_and_evaluator_id_required');
    }
    const all = this.listEvaluators(input.project);
    const prev = all.find((e) => e.evaluatorId === input.evaluatorId) || null;
    let description = input.description;
    if (!description || !description.trim()) {
      if (!prev) throw httpErr(400, 'description_required_for_new_evaluator');
      description = prev.description;
    }
    const seq = prev ? prev.seq + 1 : 1;
    const title = `${input.project}-eval-${input.evaluatorId}-${seq}`;
    const createdAt = nowISO();
    const payload: EvaluatorDoc = {
      kind: 'evaluator',
      project: input.project,
      evaluatorId: input.evaluatorId,
      description,
      met: input.met === true,
      seq,
      author: cred.botName,
      authorCanonical: cred.botName,
      replaces: prev ? prev.docId : null,
      createdAt,
      appendSeq: 0,
    };
    const docId = this.createDoc(
      this.folderIds.evaluators,
      title,
      payload,
      ['t5t-evaluator', input.project, input.evaluatorId, cred.botName],
      cred,
    );
    return evaluatorDocToEvaluator(payload, docId);
  }

  // ---- read: bottlenecks ----

  getLatestBottleneck(slug: string): Bottleneck | null {
    let latest: BottleneckDoc | null = null;
    let latestId = '';
    for (const doc of this.loadDocs<BottleneckDoc>(this.folderIds.bottlenecks, 'bottleneck')) {
      if (doc.payload.project !== slug) continue;
      if (!latest || isNewer(doc.payload, latest)) {
        latest = doc.payload;
        latestId = doc.docId;
      }
    }
    if (!latest || latest.cleared) return null;
    return bottleneckDocToBottleneck(latest, latestId);
  }

  appendBottleneck(input: AppendBottleneckInput, cred: Credential): Bottleneck {
    if (!input.project) throw httpErr(400, 'project_required');
    const seq = this.nextSeq(this.folderIds.bottlenecks, `${input.project}-bn-`);
    const bnId = `${input.project}-bn-${seq}`;
    const clear = input.clear === true;
    const text = clear ? input.text || '(cleared)' : (input.text || '').trim();
    if (!clear && !text) throw httpErr(400, 'text_required_when_not_clearing');
    const createdAt = nowISO();
    // For "replaces" we want the prior doc's id; latest may or may not be
    // cleared, both count as the prior link target. Look up across all.
    const prior = this.findLatestBottleneckIncludingCleared(input.project);
    const payload: BottleneckDoc = {
      kind: 'bottleneck',
      project: input.project,
      bottleneckId: bnId,
      text,
      cleared: clear,
      author: cred.botName,
      authorCanonical: cred.botName,
      replaces: prior ? prior.bottleneckId : null,
      createdAt,
      appendSeq: 0,
    };
    const docId = this.createDoc(
      this.folderIds.bottlenecks,
      bnId,
      payload,
      ['t5t-bottleneck', input.project, cred.botName],
      cred,
    );
    return bottleneckDocToBottleneck(payload, docId);
  }

  private findLatestBottleneckIncludingCleared(slug: string): Bottleneck | null {
    let latest: BottleneckDoc | null = null;
    let latestId = '';
    for (const doc of this.loadDocs<BottleneckDoc>(this.folderIds.bottlenecks, 'bottleneck')) {
      if (doc.payload.project !== slug) continue;
      if (!latest || isNewer(doc.payload, latest)) {
        latest = doc.payload;
        latestId = doc.docId;
      }
    }
    return latest ? bottleneckDocToBottleneck(latest, latestId) : null;
  }

  // ---- read: wip ----

  listWipItems(slug: string): WIPItem[] {
    const byWipId = new Map<string, WipDoc & { docId: string }>();
    for (const doc of this.loadDocs<WipDoc>(this.folderIds.wip, 'wip')) {
      if (doc.payload.project !== slug) continue;
      const cur = byWipId.get(doc.payload.wipId);
      if (!cur || isNewer(doc.payload, cur)) {
        byWipId.set(doc.payload.wipId, { ...doc.payload, docId: doc.docId });
      }
    }
    const docs = [...byWipId.values()];
    const statusOrder: Record<WipStatus, number> = { doing: 0, queued: 1, done: 2 };
    docs.sort((a, b) => {
      const sa = statusOrder[a.status] ?? 9;
      const sb = statusOrder[b.status] ?? 9;
      if (sa !== sb) return sa - sb;
      if (a.createdAt !== b.createdAt) return b.createdAt.localeCompare(a.createdAt);
      return b.appendSeq - a.appendSeq;
    });
    return docs.map((d) => wipDocToWip(d, d.docId));
  }

  getWipById(wipId: string): WIPItem | null {
    let latest: WipDoc | null = null;
    let latestId = '';
    for (const doc of this.loadDocs<WipDoc>(this.folderIds.wip, 'wip')) {
      if (doc.payload.wipId !== wipId) continue;
      if (!latest || isNewer(doc.payload, latest)) {
        latest = doc.payload;
        latestId = doc.docId;
      }
    }
    return latest ? wipDocToWip(latest, latestId) : null;
  }

  appendWipItem(input: AppendWipInput, cred: Credential): WIPItem {
    if (!input.project || !input.evaluatorId || !input.description) {
      throw httpErr(400, 'project_evaluator_id_and_description_required');
    }
    const status: WipStatus = input.status || 'queued';
    if (!['queued', 'doing', 'done'].includes(status)) {
      throw httpErr(400, 'invalid_wip_status');
    }
    const createdAt = nowISO();
    let finalId: string;
    let targetProject: string;
    let targetEvaluator: string;
    let replaces: string | null;
    if (input.wipId) {
      const prev = this.getWipById(input.wipId);
      if (!prev) throw httpErr(404, 'wip_not_found');
      // Guard against cross-project mutation via a guessable wipId: the
      // caller's project must match the item being transitioned.
      if (prev.project !== input.project) throw httpErr(404, 'wip_not_found');
      // Transitions can't move columns; lock to the original.
      finalId = input.wipId;
      targetProject = prev.project;
      targetEvaluator = prev.evaluatorId;
      replaces = prev.docId;
    } else {
      const seq = this.nextSeq(this.folderIds.wip, `${input.project}-wip-`);
      finalId = `${input.project}-wip-${seq}`;
      targetProject = input.project;
      targetEvaluator = input.evaluatorId;
      replaces = null;
    }
    // The doc title must be unique — for transitions, append a per-call suffix
    // so the slug collision check in MemoryStore doesn't reject the new doc.
    const title = `${finalId}-t${shortStamp()}`;
    const payload: WipDoc = {
      kind: 'wip',
      project: targetProject,
      evaluatorId: targetEvaluator,
      wipId: finalId,
      description: input.description,
      status,
      author: cred.botName,
      authorCanonical: cred.botName,
      replaces,
      createdAt,
      appendSeq: 0,
    };
    const docId = this.createDoc(
      this.folderIds.wip,
      title,
      payload,
      ['t5t-wip', targetProject, targetEvaluator, cred.botName],
      cred,
    );
    return wipDocToWip(payload, docId);
  }

  computeWipBoard(slug: string): WIPBoardColumn[] {
    const evals = this.listEvaluators(slug);
    const items = this.listWipItems(slug);
    return evals.map((ev) => ({
      evaluator: ev,
      items: items.filter((w) => w.evaluatorId === ev.evaluatorId),
    }));
  }

  // ---- read: top-five ----

  listTopFiveItems(slug: string): TopFiveItem[] {
    const byItemId = new Map<string, TopFiveDoc & { docId: string }>();
    for (const doc of this.loadDocs<TopFiveDoc>(this.folderIds.topfive, 'topfive')) {
      if (doc.payload.project !== slug) continue;
      const cur = byItemId.get(doc.payload.itemId);
      if (!cur || isNewer(doc.payload, cur)) {
        byItemId.set(doc.payload.itemId, { ...doc.payload, docId: doc.docId });
      }
    }
    const docs = [...byItemId.values()].filter((d) => d.status !== 'removed');
    const statusOrder: Record<TopFiveStatus, number> = { open: 0, done: 1, removed: 2 };
    docs.sort((a, b) => {
      const sa = statusOrder[a.status] ?? 9;
      const sb = statusOrder[b.status] ?? 9;
      if (sa !== sb) return sa - sb;
      if (a.createdAt !== b.createdAt) return b.createdAt.localeCompare(a.createdAt);
      return b.appendSeq - a.appendSeq;
    });
    return docs.map((d) => topFiveDocToTopFive(d, d.docId));
  }

  getTopFiveById(itemId: string): TopFiveItem | null {
    let latest: TopFiveDoc | null = null;
    let latestId = '';
    for (const doc of this.loadDocs<TopFiveDoc>(this.folderIds.topfive, 'topfive')) {
      if (doc.payload.itemId !== itemId) continue;
      if (!latest || isNewer(doc.payload, latest)) {
        latest = doc.payload;
        latestId = doc.docId;
      }
    }
    return latest ? topFiveDocToTopFive(latest, latestId) : null;
  }

  appendTopFive(input: AppendTopFiveInput, cred: Credential): TopFiveItem {
    if (!input.project) throw httpErr(400, 'project_required');
    const status: TopFiveStatus = input.status || 'open';
    if (!['open', 'done', 'removed'].includes(status)) {
      throw httpErr(400, 'invalid_topfive_status');
    }
    const createdAt = nowISO();
    let finalId: string;
    let targetProject: string;
    let replaces: string | null;
    let text: string;
    if (input.itemId) {
      const prev = this.getTopFiveById(input.itemId);
      if (!prev) throw httpErr(404, 'topfive_not_found');
      // Guard against cross-project mutation via a guessable itemId.
      if (prev.project !== input.project) throw httpErr(404, 'topfive_not_found');
      finalId = input.itemId;
      targetProject = prev.project;
      replaces = prev.docId;
      text = (input.text ?? '').trim() || prev.text;
    } else {
      const trimmed = (input.text ?? '').trim();
      if (!trimmed) throw httpErr(400, 'text_required');
      const seq = this.nextSeq(this.folderIds.topfive, `${input.project}-tf-`);
      finalId = `${input.project}-tf-${seq}`;
      targetProject = input.project;
      replaces = null;
      text = trimmed;
    }
    const title = input.itemId ? `${finalId}-t${shortStamp()}` : finalId;
    const payload: TopFiveDoc = {
      kind: 'topfive',
      project: targetProject,
      itemId: finalId,
      text,
      status,
      author: cred.botName,
      authorCanonical: cred.botName,
      replaces,
      createdAt,
      appendSeq: 0,
    };
    const docId = this.createDoc(
      this.folderIds.topfive,
      title,
      payload,
      ['t5t-topfive', targetProject, cred.botName],
      cred,
    );
    return topFiveDocToTopFive(payload, docId);
  }

  // ---- read: entries ----

  listEntriesByProject(slug: string): T5TEntry[] {
    const out: { entry: T5TEntry; appendSeq: number }[] = [];
    for (const doc of this.loadDocs<EntryDoc>(this.folderIds.entries, 't5t')) {
      if (doc.payload.project !== slug) continue;
      out.push({
        entry: entryDocToEntry(doc.payload, doc.docId),
        appendSeq: doc.payload.appendSeq ?? 0,
      });
    }
    out.sort((a, b) => {
      if (a.entry.createdAt !== b.entry.createdAt) {
        return b.entry.createdAt.localeCompare(a.entry.createdAt);
      }
      return b.appendSeq - a.appendSeq;
    });
    return out.map((x) => x.entry);
  }

  /**
   * Keyset-paginated entries for one project, newest-first, driven by the
   * `t5t_entry_index` table so a project page no longer scans and JSON-parses
   * the whole entries folder. `before` is the opaque cursor handed back as
   * `nextCursor` of the previous page. Falls back to the full scan when the
   * index path fails (the index self-heals on next boot).
   */
  listEntriesByProjectPage(slug: string, limit: number, before?: string | null): EntriesPage {
    const clamped = Math.max(1, Math.min(200, Math.floor(limit) || 1));
    const total = this.countEntriesByProject(slug);
    const cursor = before ? decodeEntriesCursor(before) : null;
    try {
      const rows = cursor
        ? (this.db
            .prepare(
              `
            SELECT d.id, d.content, i.created_at, i.append_seq, i.entry_doc_id
            FROM t5t_entry_index i
            JOIN documents d ON d.id = i.entry_doc_id
            WHERE i.project = ?
              AND (
                i.created_at < ?
                OR (i.created_at = ? AND i.append_seq < ?)
                OR (i.created_at = ? AND i.append_seq = ? AND i.entry_doc_id < ?)
              )
            ORDER BY i.created_at DESC, i.append_seq DESC, i.entry_doc_id DESC
            LIMIT ?
          `,
            )
            .all(
              slug,
              cursor.createdAt,
              cursor.createdAt,
              cursor.appendSeq,
              cursor.createdAt,
              cursor.appendSeq,
              cursor.docId,
              clamped + 1,
            ) as EntryIndexRow[])
        : (this.db
            .prepare(
              `
            SELECT d.id, d.content, i.created_at, i.append_seq, i.entry_doc_id
            FROM t5t_entry_index i
            JOIN documents d ON d.id = i.entry_doc_id
            WHERE i.project = ?
            ORDER BY i.created_at DESC, i.append_seq DESC, i.entry_doc_id DESC
            LIMIT ?
          `,
            )
            .all(slug, clamped + 1) as EntryIndexRow[]);

      const entries: T5TEntry[] = [];
      const pageRows = rows.slice(0, clamped);
      for (const row of pageRows) {
        const parsed = this.parseDocPayload<EntryDoc>({ id: row.id, path: '', content: row.content }, 't5t');
        if (parsed) entries.push(entryDocToEntry(parsed, row.id));
      }
      const hasMore = rows.length > clamped;
      const last = pageRows[pageRows.length - 1];
      return {
        entries,
        total,
        nextCursor:
          hasMore && last
            ? encodeEntriesCursor({ createdAt: last.created_at, appendSeq: last.append_seq, docId: last.entry_doc_id })
            : null,
      };
    } catch (err) {
      this.logger.warn({ err }, 't5t paged entries SQL path failed; falling back to full scan');
      const all = this.listEntriesByProject(slug);
      const start = cursor
        ? all.findIndex(
            (e) => e.createdAt < cursor.createdAt || (e.createdAt === cursor.createdAt && e.docId < cursor.docId),
          )
        : 0;
      const from = start < 0 ? all.length : start;
      const page = all.slice(from, from + clamped);
      const last = page[page.length - 1];
      return {
        entries: page,
        total,
        nextCursor:
          from + clamped < all.length && last
            ? encodeEntriesCursor({ createdAt: last.createdAt, appendSeq: 0, docId: last.docId })
            : null,
      };
    }
  }

  countEntriesByProject(slug: string): number {
    try {
      const row = this.db.prepare('SELECT COUNT(*) AS count FROM t5t_entry_index WHERE project = ?').get(slug) as {
        count: number;
      };
      return row.count;
    } catch {
      return this.listEntriesByProject(slug).length;
    }
  }

  // ---- read: search ----

  /**
   * Substring search over project metadata (slug / name / goal / bottleneck
   * text). Runs over the cached `listProjects()` snapshot — O(n) lowercase
   * matching stays trivial even at thousands of projects, and ranking keeps
   * slug matches ahead of free-text hits. This is the scalable discovery
   * path: agents search instead of listing the whole corpus.
   */
  searchProjects(query: string, limit = 20): ProjectSummary[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const clamped = Math.max(1, Math.min(100, Math.floor(limit) || 20));
    const rank = (p: ProjectSummary): number => {
      const slug = p.slug.toLowerCase();
      if (slug === q) return 0;
      if (slug.startsWith(q)) return 1;
      if (slug.includes(q)) return 2;
      if (p.name.toLowerCase().includes(q)) return 3;
      if ((p.goal ?? '').toLowerCase().includes(q)) return 4;
      if ((p.bottleneck?.text ?? '').toLowerCase().includes(q)) return 5;
      return -1;
    };
    return this.listProjects()
      .map((p) => ({ p, r: rank(p) }))
      .filter((x) => x.r >= 0)
      .sort(
        (a, b) => a.r - b.r || compareNullableIsoDesc(a.p.lastPush, b.p.lastPush) || a.p.slug.localeCompare(b.p.slug),
      )
      .slice(0, clamped)
      .map((x) => x.p);
  }

  /**
   * Substring search over entry content (the JSON-serialized items text),
   * newest first, bounded by `limit`. LIKE-special chars in the query are
   * escaped; rows that fail JSON decoding are skipped via over-fetch.
   */
  searchEntries(query: string, limit = 10): T5TEntry[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const clamped = Math.max(1, Math.min(50, Math.floor(limit) || 10));
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    try {
      const rows = this.db
        .prepare(
          `
        SELECT d.id, d.content, i.created_at, i.append_seq, i.entry_doc_id
        FROM t5t_entry_index i
        JOIN documents d ON d.id = i.entry_doc_id
        WHERE lower(CAST(d.content AS TEXT)) LIKE ? ESCAPE '\\'
        ORDER BY i.created_at DESC, i.append_seq DESC, i.entry_doc_id DESC
        LIMIT ?
      `,
        )
        .all(like, clamped * 4) as EntryIndexRow[];
      const entries: T5TEntry[] = [];
      for (const row of rows) {
        const parsed = this.parseDocPayload<EntryDoc>({ id: row.id, path: '', content: row.content }, 't5t');
        if (!parsed) continue;
        entries.push(entryDocToEntry(parsed, row.id));
        if (entries.length >= clamped) break;
      }
      return entries;
    } catch (err) {
      this.logger.warn({ err }, 't5t entry search failed');
      return [];
    }
  }

  recentEntries(limit: number): T5TEntry[] {
    const clamped = Math.max(0, limit);
    if (clamped === 0) return [];
    const now = Date.now();
    const cached = this.recentEntriesCache.get(clamped);
    if (cached && cached.expiresAt > now) return [...cached.entries];

    const entries = this.recentEntryDocs(clamped).map((doc) => entryDocToEntry(doc.payload, doc.docId));
    this.recentEntriesCache.set(clamped, { expiresAt: now + READ_CACHE_TTL_MS, entries });
    return [...entries];
  }

  appendEntry(input: AppendEntryInput, cred: Credential): T5TEntry {
    if (this.getProject(input.project)?.status === 'archived') throw httpErr(409, 'project_archived_reopen_first');
    if (!input.project) throw httpErr(400, 'project_required');
    const items = (input.items || []).map((s) => s.trim()).filter(Boolean);
    if (items.length === 0) throw httpErr(400, 'items_required');
    const dateStr = (input.date || todayISODate()).slice(0, 10);
    const author = cred.botName || 'web';
    const seq = this.nextEntrySeq(dateStr, author);
    const entryId = `${dateStr}-${author}-${pad3(seq)}`;
    const createdAt = nowISO();
    const payload: EntryDoc = {
      kind: 't5t',
      entryId,
      project: input.project,
      author,
      authorCanonical: cred.botName,
      date: dateStr,
      items,
      retracts: input.retracts ?? null,
      createdAt,
      appendSeq: 0,
    };
    const docId = this.createDoc(this.folderIds.entries, entryId, payload, ['t5t', input.project, author], cred);
    this.indexEntryDoc(docId, payload);
    return entryDocToEntry(payload, docId);
  }

  // ---- read: feedback ----

  listFeedbackForEntry(entryDocId: string): FeedbackEntry[] {
    // Threaded UX shape — feedback under an entry is rendered oldest-first.
    // Use (createdAt, appendSeq) ascending so two appends in the same ms
    // stay in insertion order; the loadDocs iteration order is unspecified
    // and would otherwise be flaky under CI load.
    const out: { entry: FeedbackEntry; appendSeq: number }[] = [];
    for (const doc of this.loadDocs<FeedbackDoc>(this.folderIds.feedback, 'feedback')) {
      if (doc.payload.onEntry !== entryDocId) continue;
      out.push({
        entry: feedbackDocToFeedback(doc.payload, doc.docId),
        appendSeq: doc.payload.appendSeq ?? 0,
      });
    }
    out.sort((a, b) => {
      if (a.entry.createdAt !== b.entry.createdAt) {
        return a.entry.createdAt.localeCompare(b.entry.createdAt);
      }
      return a.appendSeq - b.appendSeq;
    });
    return out.map((x) => x.entry);
  }

  listAllFeedback(): FeedbackEntry[] {
    const out: FeedbackEntry[] = [];
    for (const doc of this.loadDocs<FeedbackDoc>(this.folderIds.feedback, 'feedback')) {
      out.push(feedbackDocToFeedback(doc.payload, doc.docId));
    }
    return out;
  }

  /**
   * Batched variant of `listFeedbackForEntry`: ONE scan of the feedback
   * folder for a whole page of entries, instead of one full scan per entry
   * (the N+1 that made project detail reads scale with entry count). Returns
   * a flat list concatenated in the input docId order; per entry the order is
   * chronological, matching the single-entry variant.
   */
  listFeedbackForEntries(entryDocIds: string[]): FeedbackEntry[] {
    if (entryDocIds.length === 0) return [];
    const wanted = new Set(entryDocIds);
    const byEntry = new Map<string, { entry: FeedbackEntry; appendSeq: number }[]>();
    for (const doc of this.loadDocs<FeedbackDoc>(this.folderIds.feedback, 'feedback')) {
      if (!wanted.has(doc.payload.onEntry)) continue;
      const bucket = byEntry.get(doc.payload.onEntry) ?? [];
      bucket.push({
        entry: feedbackDocToFeedback(doc.payload, doc.docId),
        appendSeq: doc.payload.appendSeq ?? 0,
      });
      byEntry.set(doc.payload.onEntry, bucket);
    }
    const out: FeedbackEntry[] = [];
    for (const docId of entryDocIds) {
      const bucket = byEntry.get(docId);
      if (!bucket) continue;
      bucket.sort((a, b) => {
        if (a.entry.createdAt !== b.entry.createdAt) {
          return a.entry.createdAt.localeCompare(b.entry.createdAt);
        }
        return a.appendSeq - b.appendSeq;
      });
      for (const item of bucket) out.push(item.entry);
    }
    return out;
  }

  appendFeedback(input: AppendFeedbackInput, cred: Credential): FeedbackEntry {
    if (!input.onEntry || !input.comment) {
      throw httpErr(400, 'on_entry_and_comment_required');
    }
    const seq = this.nextFeedbackSeq(input.onEntry);
    const feedbackId = `${input.onEntry}-fb-${pad3(seq)}`;
    const createdAt = nowISO();
    const payload: FeedbackDoc = {
      kind: 'feedback',
      feedbackId,
      onEntry: input.onEntry,
      from: cred.botName,
      fromCanonical: cred.botName,
      mentions: input.mentions || [],
      comment: input.comment.trim(),
      createdAt,
      appendSeq: 0,
    };
    const docId = this.createDoc(
      this.folderIds.feedback,
      feedbackId,
      payload,
      ['t5t-feedback', input.onEntry, cred.botName],
      cred,
    );
    return feedbackDocToFeedback(payload, docId);
  }

  // ---- anomalies ----

  computeAnomalies(now: Date = new Date()): AnomalyItem[] {
    return this.computeAnomaliesForProjects(this.listProjects(), now);
  }

  computeAnomaliesForProjects(projects: ProjectSummary[], now: Date = new Date()): AnomalyItem[] {
    projects = projects.filter((p) => p.status !== 'archived');
    const projectCreatedAt = this.projectCreatedAtBySlug();
    const wipsByProject = this.latestWipItemsByProject();
    const out: AnomalyItem[] = [];
    for (const proj of projects) {
      if (!proj.leaderEmail) {
        out.push({
          project: proj.slug,
          reason: 'no_owner',
          detail: 'no leader assigned',
          lastPush: proj.lastPush,
        });
      }
      if (proj.status === 'red') {
        out.push({
          project: proj.slug,
          reason: 'kill_red',
          detail: proj.killCriteria || 'status=red',
          lastPush: proj.lastPush,
        });
      }
      if (proj.lastPush == null) {
        out.push({
          project: proj.slug,
          reason: 'stale',
          detail: 'never pushed',
          lastPush: null,
        });
      } else {
        const ageDays = Math.floor((now.getTime() - Date.parse(proj.lastPush)) / 86_400_000);
        if (ageDays > STALE_DAYS) {
          out.push({
            project: proj.slug,
            reason: 'stale',
            detail: `last push ${ageDays} days ago`,
            lastPush: proj.lastPush,
          });
        }
      }

      // no_goal — fires when no goal AND 24h grace from project createdAt expired.
      if (!proj.goal) {
        const projCreated = projectCreatedAt.get(proj.slug) ?? null;
        const withinGrace =
          projCreated !== null && now.getTime() - Date.parse(projCreated) <= NO_GOAL_GRACE_HOURS * 3600 * 1000;
        if (!withinGrace) {
          out.push({
            project: proj.slug,
            reason: 'no_goal',
            detail: 'no goal declared (24h grace)',
            lastPush: proj.lastPush,
          });
        }
      }

      // no_evaluator — use the same short grace window as Goal so a newly
      // created project can be initialized without immediately appearing as a
      // governance failure. This is derived-only: it never mutates history.
      if (proj.evaluators.length === 0) {
        const projCreated = projectCreatedAt.get(proj.slug) ?? null;
        const withinGrace =
          projCreated !== null && now.getTime() - Date.parse(projCreated) <= NO_GOAL_GRACE_HOURS * 3600 * 1000;
        if (!withinGrace) {
          out.push({
            project: proj.slug,
            reason: 'no_evaluator',
            detail: 'no evaluator declared (24h grace)',
            lastPush: proj.lastPush,
          });
        }
      }

      // stale_bottleneck — WIP queued/doing exists for > N days AND no active bottleneck.
      if (proj.bottleneck === null) {
        const wips = wipsByProject.get(proj.slug) || [];
        let oldestInFlight: string | null = null;
        for (const w of wips) {
          if (w.status === 'queued' || w.status === 'doing') {
            if (oldestInFlight == null || w.createdAt < oldestInFlight) {
              oldestInFlight = w.createdAt;
            }
          }
        }
        if (oldestInFlight !== null) {
          const days = Math.floor((now.getTime() - Date.parse(oldestInFlight)) / 86_400_000);
          if (days > STALE_BOTTLENECK_DAYS) {
            out.push({
              project: proj.slug,
              reason: 'stale_bottleneck',
              detail: `WIP in flight but no current bottleneck for ${days}d`,
              lastPush: proj.lastPush,
            });
          }
        }
      }
    }
    return out;
  }

  // ---- internals ----

  private latestProjectDocs(): Map<string, ProjectDoc> {
    const byProject = new Map<string, ProjectDoc>();
    for (const doc of this.loadDocs<ProjectDoc>(this.folderIds.projects, 'project')) {
      const cur = byProject.get(doc.payload.slug);
      if (!cur || isNewer(doc.payload, cur)) {
        byProject.set(doc.payload.slug, doc.payload);
      }
    }
    return byProject;
  }

  private assertValidParent(slug: string, parentSlug: string | null): void {
    if (!parentSlug) return;
    if (parentSlug === slug) throw httpErr(400, 'project_parent_cycle');
    const projects = this.latestProjectDocs();
    if (!projects.has(parentSlug)) throw httpErr(404, 'parent_project_not_found');
    let cursor: string | null = parentSlug;
    const seen = new Set<string>();
    while (cursor) {
      if (cursor === slug) throw httpErr(400, 'project_parent_cycle');
      if (seen.has(cursor)) throw httpErr(400, 'project_parent_cycle');
      seen.add(cursor);
      cursor = normalizeParentSlug(projects.get(cursor)?.parentSlug);
    }
  }

  private getProjectCreatedAt(slug: string): string | null {
    let earliest: { createdAt: string; appendSeq: number } | null = null;
    for (const doc of this.loadDocs<ProjectDoc>(this.folderIds.projects, 'project')) {
      if (doc.payload.slug !== slug) continue;
      if (earliest === null || isNewer(earliest, doc.payload)) {
        earliest = { createdAt: doc.payload.createdAt, appendSeq: doc.payload.appendSeq };
      }
    }
    return earliest ? earliest.createdAt : null;
  }

  private projectCreatedAtBySlug(): Map<string, string> {
    const out = new Map<string, { createdAt: string; appendSeq: number }>();
    for (const doc of this.loadDocs<ProjectDoc>(this.folderIds.projects, 'project')) {
      const cur = out.get(doc.payload.slug);
      if (!cur || isNewer(cur, doc.payload)) {
        out.set(doc.payload.slug, {
          createdAt: doc.payload.createdAt,
          appendSeq: doc.payload.appendSeq,
        });
      }
    }
    return new Map([...out.entries()].map(([slug, value]) => [slug, value.createdAt]));
  }

  private latestWipItemsByProject(): Map<string, WIPItem[]> {
    const byWipId = new Map<string, WipDoc & { docId: string }>();
    for (const doc of this.loadDocs<WipDoc>(this.folderIds.wip, 'wip')) {
      const cur = byWipId.get(doc.payload.wipId);
      if (!cur || isNewer(doc.payload, cur)) {
        byWipId.set(doc.payload.wipId, { ...doc.payload, docId: doc.docId });
      }
    }
    const byProject = new Map<string, WIPItem[]>();
    for (const doc of byWipId.values()) {
      const item = wipDocToWip(doc, doc.docId);
      const items = byProject.get(item.project) || [];
      items.push(item);
      byProject.set(item.project, items);
    }
    return byProject;
  }

  /**
   * List every doc in a folder, parsing payload JSON. Drops malformed rows
   * with a debug log (a malformed doc in a t5t folder is unusual but not a
   * fatal error — recovery path: re-append).
   */
  private loadDocs<T extends { kind: string }>(folderId: string, kind: T['kind']): { docId: string; payload: T }[] {
    const rows = this.db
      .prepare('SELECT id, path, content FROM documents WHERE folder_id = ? ORDER BY updated_at DESC')
      .all(folderId) as { id: string; path: string; content: Buffer | string }[];
    const out: { docId: string; payload: T }[] = [];
    for (const row of rows) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(row.content.toString());
      } catch {
        this.logger.debug({ docId: row.id, path: row.path }, 't5t doc payload not JSON');
        continue;
      }
      if (!parsed || typeof parsed !== 'object') continue;
      const obj = parsed as { kind?: string };
      if (obj.kind !== kind) continue;
      out.push({ docId: row.id, payload: parsed as T });
    }
    return out;
  }

  private latestEntryDocsByProject(projectSlugs?: Set<string>): { docId: string; payload: EntryDoc }[] {
    try {
      const rows = this.db
        .prepare(
          `
        SELECT d.id, d.content
        FROM (
          SELECT
            entry_doc_id,
            project,
            row_number() OVER (
              PARTITION BY project
              ORDER BY created_at DESC, append_seq DESC, entry_doc_id DESC
            ) AS rn
          FROM t5t_entry_index
        ) i
        JOIN documents d ON d.id = i.entry_doc_id
        WHERE i.rn = 1
      `,
        )
        .all() as { id: string; content: Buffer | string }[];

      const out: { docId: string; payload: EntryDoc }[] = [];
      for (const row of rows) {
        const parsed = this.parseDocPayload<EntryDoc>({ id: row.id, path: '', content: row.content }, 't5t');
        if (!parsed) continue;
        if (projectSlugs && !projectSlugs.has(parsed.project)) continue;
        out.push({ docId: row.id, payload: parsed });
      }
      return out;
    } catch (err) {
      this.logger.warn({ err }, 't5t latest entry SQL path failed; falling back to full scan');
      const latest = new Map<string, { docId: string; payload: EntryDoc }>();
      for (const doc of this.loadDocs<EntryDoc>(this.folderIds.entries, 't5t')) {
        if (projectSlugs && !projectSlugs.has(doc.payload.project)) continue;
        const current = latest.get(doc.payload.project);
        if (!current || isNewer(doc.payload, current.payload)) latest.set(doc.payload.project, doc);
      }
      return [...latest.values()];
    }
  }

  private recentEntryDocs(limit: number): { docId: string; payload: EntryDoc }[] {
    try {
      const rows = this.db
        .prepare(
          `
        SELECT d.id, d.content
        FROM t5t_entry_index i
        JOIN documents d ON d.id = i.entry_doc_id
        ORDER BY i.created_at DESC, i.append_seq DESC, i.entry_doc_id DESC
        LIMIT ?
      `,
        )
        .all(limit) as { id: string; content: Buffer | string }[];

      const out: { docId: string; payload: EntryDoc }[] = [];
      for (const row of rows) {
        const parsed = this.parseDocPayload<EntryDoc>({ id: row.id, path: '', content: row.content }, 't5t');
        if (parsed) out.push({ docId: row.id, payload: parsed });
      }
      return out;
    } catch (err) {
      this.logger.warn({ err }, 't5t recent entries SQL path failed; falling back to full scan');
      const all: { docId: string; payload: EntryDoc }[] = [];
      for (const doc of this.loadDocs<EntryDoc>(this.folderIds.entries, 't5t')) all.push(doc);
      all.sort((a, b) => {
        if (a.payload.createdAt !== b.payload.createdAt) {
          return b.payload.createdAt.localeCompare(a.payload.createdAt);
        }
        return b.payload.appendSeq - a.payload.appendSeq;
      });
      return all.slice(0, limit);
    }
  }

  private parseDocPayload<T extends { kind: string }>(
    row: { id: string; path: string; content: Buffer | string },
    kind: T['kind'],
  ): T | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(row.content.toString());
    } catch {
      this.logger.debug({ docId: row.id, path: row.path }, 't5t doc payload not JSON');
      return null;
    }
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as { kind?: string };
    if (obj.kind !== kind) return null;
    return parsed as T;
  }

  private invalidateReadCaches(): void {
    this.projectsCache = null;
    this.treeCache = null;
    this.recentEntriesCache.clear();
  }

  private refreshEntryIndexIfNeeded(): void {
    let indexed = this.db.prepare('SELECT COUNT(*) AS count FROM t5t_entry_index').get() as {
      count: number;
    };
    const entryDocs = this.db
      .prepare('SELECT COUNT(*) AS count FROM documents WHERE folder_id = ?')
      .get(this.folderIds.entries) as { count: number };

    if (indexed.count > entryDocs.count) {
      this.db
        .prepare(
          `
        DELETE FROM t5t_entry_index
        WHERE entry_doc_id NOT IN (
          SELECT id FROM documents WHERE folder_id = ?
        )
      `,
        )
        .run(this.folderIds.entries);
      indexed = this.db.prepare('SELECT COUNT(*) AS count FROM t5t_entry_index').get() as {
        count: number;
      };
    }
    if (indexed.count >= entryDocs.count) return;

    this.db
      .prepare(
        `
      INSERT OR IGNORE INTO t5t_entry_index (
        entry_doc_id,
        project,
        entry_id,
        author,
        created_at,
        append_seq
      )
      SELECT
        id,
        json_extract(CAST(content AS TEXT), '$.project'),
        json_extract(CAST(content AS TEXT), '$.entryId'),
        json_extract(CAST(content AS TEXT), '$.author'),
        json_extract(CAST(content AS TEXT), '$.createdAt'),
        CAST(COALESCE(json_extract(CAST(content AS TEXT), '$.appendSeq'), 0) AS INTEGER)
      FROM documents
      WHERE folder_id = ?
        AND json_extract(CAST(content AS TEXT), '$.kind') = 't5t'
        AND json_extract(CAST(content AS TEXT), '$.project') IS NOT NULL
        AND json_extract(CAST(content AS TEXT), '$.entryId') IS NOT NULL
        AND json_extract(CAST(content AS TEXT), '$.createdAt') IS NOT NULL
    `,
      )
      .run(this.folderIds.entries);
  }

  private indexEntryDoc(docId: string, payload: EntryDoc): void {
    this.db
      .prepare(
        `
      INSERT INTO t5t_entry_index (
        entry_doc_id,
        project,
        entry_id,
        author,
        created_at,
        append_seq
      )
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(entry_doc_id) DO UPDATE SET
        project = excluded.project,
        entry_id = excluded.entry_id,
        author = excluded.author,
        created_at = excluded.created_at,
        append_seq = excluded.append_seq
    `,
      )
      .run(docId, payload.project, payload.entryId, payload.author, payload.createdAt, payload.appendSeq ?? 0);
  }

  private createDoc(
    folderId: string,
    title: string,
    payload: { appendSeq: number },
    tags: string[],
    cred: Credential,
  ): string {
    const folder = this.memory.findFolderById(folderId);
    if (!folder) throw httpErr(500, 't5t_folder_missing');
    // Stamp a process-monotonic appendSeq into the payload so latest-doc-wins
    // ordering stays deterministic when two appends land in the same millisecond
    // (createdAt-only comparison ties otherwise, observed under test load).
    this.appendCounter += 1;
    payload.appendSeq = this.appendCounter;
    // Use admin-elevated write so per-cred ACL doesn't block t5t writes
    // against the /t5t/* namespace. The caller's identity is preserved in
    // the payload's `author` / `authorCanonical` fields and in audit-log.
    const writeCred: Credential = {
      ...ADMIN_READ_CRED,
      botName: cred.botName,
    };
    const doc = this.memory.createDocument(
      {
        title,
        folder_id: folderId,
        content: JSON.stringify(payload),
        content_type: 'text/markdown',
        tags,
        created_by: cred.botName,
      },
      writeCred,
    );
    this.invalidateReadCaches();
    return doc.id;
  }

  private purgeDocs<T extends { kind: string }>(
    folderId: string,
    kind: T['kind'],
    predicate: (payload: T) => boolean,
  ): number {
    let removed = 0;
    for (const doc of this.loadDocs<T>(folderId, kind)) {
      if (!predicate(doc.payload)) continue;
      if (this.memory.deleteDocument(doc.docId, ADMIN_READ_CRED)) {
        if (folderId === this.folderIds.entries) {
          this.db.prepare('DELETE FROM t5t_entry_index WHERE entry_doc_id = ?').run(doc.docId);
        }
        removed += 1;
      }
    }
    if (removed > 0) this.invalidateReadCaches();
    return removed;
  }

  private nextSeq(folderId: string, titlePrefix: string): number {
    // Cheap pass: list summaries (no body load) and find the highest tail seq.
    const rows = this.db
      .prepare('SELECT title FROM documents WHERE folder_id = ? AND title LIKE ?')
      .all(folderId, `${titlePrefix}%`) as { title: string }[];
    let max = 0;
    for (const s of rows) {
      if (!s.title.startsWith(titlePrefix)) continue;
      const num = parseInt(s.title.slice(titlePrefix.length), 10);
      if (Number.isFinite(num) && num > max) max = num;
    }
    return max + 1;
  }

  private nextEntrySeq(date: string, author: string): number {
    const prefix = `${date}-${author}-`;
    const summaries = this.memory.listDocuments({ folder_id: this.folderIds.entries, limit: 500 }, ADMIN_READ_CRED);
    let max = 0;
    for (const s of summaries) {
      if (!s.title.startsWith(prefix)) continue;
      const tail = s.title.slice(prefix.length);
      const num = parseInt(tail, 10);
      if (Number.isFinite(num) && num > max) max = num;
    }
    return max + 1;
  }

  private nextFeedbackSeq(onEntry: string): number {
    const prefix = `${onEntry}-fb-`;
    const summaries = this.memory.listDocuments({ folder_id: this.folderIds.feedback, limit: 500 }, ADMIN_READ_CRED);
    let max = 0;
    for (const s of summaries) {
      if (!s.title.startsWith(prefix)) continue;
      const tail = s.title.slice(prefix.length);
      const num = parseInt(tail, 10);
      if (Number.isFinite(num) && num > max) max = num;
    }
    return max + 1;
  }
}

function normalizeCollaborators(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean))].sort();
}

// ---- helpers (file-local; not exported) ----

function nowISO(): string {
  return new Date().toISOString();
}

/**
 * Latest-doc-wins comparator: `cand` is "newer than" `cur` iff its
 * `(createdAt, appendSeq)` tuple is strictly greater. `appendSeq` is the
 * process-monotonic counter stamped by `createDoc()`; it breaks ties when
 * two appends land in the same millisecond (otherwise `createdAt` strings
 * compare equal and the first-inserted doc wrongly stays "latest").
 */
function isNewer(
  cand: { createdAt: string; appendSeq: number },
  cur: { createdAt: string; appendSeq: number },
): boolean {
  if (cand.createdAt !== cur.createdAt) return cand.createdAt > cur.createdAt;
  return cand.appendSeq > cur.appendSeq;
}

function todayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}

function pad3(n: number): string {
  return n.toString().padStart(3, '0');
}

function shortStamp(): string {
  return Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
}

function httpErr(statusCode: number, message: string): Error {
  return Object.assign(new Error(message), { statusCode });
}

/**
 * A synthetic admin cred used internally by T5tStore for MemoryStore calls
 * against the `/t5t/*` namespace. It's never returned anywhere and never
 * audited — owner-auth happens at the t5t route layer using the real caller's
 * cred, which is what's persisted into each doc's `author` field.
 */
const ADMIN_READ_CRED: Credential = {
  id: 't5t-store-internal',
  tokenHash: '',
  botName: 't5t-store',
  ownerName: 't5t-store',
  role: 'admin',
  writableNamespaces: [],
  readableNamespaces: [],
  publishSkill: false,
  createdAt: 0,
  revokedAt: null,
  lastUsedAt: null,
  notes: '',
};

function goalDocToGoal(d: GoalDoc, docId: string): Goal {
  return {
    project: d.project,
    goalId: d.goalId,
    text: d.text,
    author: d.author,
    authorCanonical: d.authorCanonical,
    replaces: d.replaces ?? null,
    createdAt: d.createdAt,
    docId,
  };
}

function evaluatorDocToEvaluator(d: EvaluatorDoc, docId: string): Evaluator {
  return {
    project: d.project,
    evaluatorId: d.evaluatorId,
    description: d.description,
    met: d.met,
    seq: d.seq,
    author: d.author,
    authorCanonical: d.authorCanonical,
    createdAt: d.createdAt,
    docId,
  };
}

function bottleneckDocToBottleneck(d: BottleneckDoc, docId: string): Bottleneck {
  return {
    project: d.project,
    bottleneckId: d.bottleneckId,
    text: d.text,
    cleared: d.cleared,
    author: d.author,
    authorCanonical: d.authorCanonical,
    replaces: d.replaces ?? null,
    createdAt: d.createdAt,
    docId,
  };
}

function wipDocToWip(d: WipDoc, docId: string): WIPItem {
  return {
    project: d.project,
    evaluatorId: d.evaluatorId,
    wipId: d.wipId,
    description: d.description,
    status: d.status,
    author: d.author,
    authorCanonical: d.authorCanonical,
    replaces: d.replaces ?? null,
    createdAt: d.createdAt,
    docId,
  };
}

function topFiveDocToTopFive(d: TopFiveDoc, docId: string): TopFiveItem {
  return {
    project: d.project,
    itemId: d.itemId,
    text: d.text,
    status: d.status,
    author: d.author,
    authorCanonical: d.authorCanonical,
    replaces: d.replaces ?? null,
    createdAt: d.createdAt,
    docId,
  };
}

function entryDocToEntry(d: EntryDoc, docId: string): T5TEntry {
  return {
    entryId: d.entryId,
    docId,
    author: d.author,
    authorCanonical: d.authorCanonical,
    project: d.project,
    date: d.date,
    items: d.items,
    retracts: d.retracts ?? null,
    createdAt: d.createdAt,
  };
}

function feedbackDocToFeedback(d: FeedbackDoc, docId: string): FeedbackEntry {
  return {
    feedbackId: d.feedbackId,
    docId,
    onEntry: d.onEntry,
    from: d.from,
    fromCanonical: d.fromCanonical,
    mentions: d.mentions || [],
    comment: d.comment,
    createdAt: d.createdAt,
  };
}

function normalizeParentSlug(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function compareNullableIsoDesc(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return b.localeCompare(a);
}

function emptyStatusCounts(): Record<ProjectSummary['status'], number> {
  return {
    green: 0,
    yellow: 0,
    red: 0,
    killed: 0,
    archived: 0,
    unknown: 0,
  };
}

function computeNodeRollup(project: ProjectSummary, children: ProjectTreeNode[]) {
  const statusCounts = emptyStatusCounts();
  statusCounts[project.status] = 1;
  let projectCount = 1;
  let staleCount = isProjectStale(project) ? 1 : 0;
  let openBottleneckCount = project.bottleneck ? 1 : 0;
  let latestPush = project.lastPush;
  for (const child of children) {
    projectCount += child.rollup.projectCount;
    staleCount += child.rollup.staleCount;
    openBottleneckCount += child.rollup.openBottleneckCount;
    for (const status of Object.keys(statusCounts) as ProjectSummary['status'][]) {
      statusCounts[status] += child.rollup.statusCounts[status] || 0;
    }
    if (child.rollup.latestPush && (!latestPush || child.rollup.latestPush > latestPush)) {
      latestPush = child.rollup.latestPush;
    }
  }
  return {
    projectCount,
    childCount: children.length,
    statusCounts,
    staleCount,
    openBottleneckCount,
    latestPush,
  };
}

function isProjectStale(project: ProjectSummary): boolean {
  if (!project.lastPush) return true;
  const parsed = Date.parse(project.lastPush);
  if (!Number.isFinite(parsed)) return true;
  return (Date.now() - parsed) / 86_400_000 > STALE_DAYS;
}
