import type { Credential } from '../auth/credentials.js';
import type { T5tStore } from './t5t-store.js';
import type {
  BoardResponse,
  CliSearchResponse,
  ProjectDetailResponse,
  ProjectEntriesPageResponse,
  ProjectSummary,
  ProjectTreeResponse,
  T5TEntry,
  WhoamiResponse,
} from './types.js';
import {
  isValidationError,
  parseCliBottleneck,
  parseCliEvaluator,
  parseCliFeedback,
  parseCliGoal,
  parseCliPush,
  parseCliTopFive,
  parseCliWip,
  type CliBottleneckBody,
  type CliEvaluatorBody,
  type CliGoalBody,
  type CliPushBody,
  type CliWipBody,
} from './contracts.js';
import { requireManager, requireOwner } from './owner-auth.js';

export interface RouteResult {
  status: number;
  body: unknown;
}

function err(status: number, error: string): RouteResult {
  return { status, body: { error } };
}

/**
 * Wrap a store mutation so any `Object.assign(Error, { statusCode })` it
 * throws maps to a `RouteResult`; anything else rethrows to the server's
 * generic 500 handler.
 */
function guarded<T>(fn: () => T): RouteResult {
  try {
    return { status: 200, body: fn() };
  } catch (e) {
    const sc = (e as { statusCode?: number }).statusCode;
    if (typeof sc === 'number') {
      return err(sc, (e as Error).message || 'error');
    }
    throw e;
  }
}

const BOARD_RECENT_LIMIT = 25;

/**
 * CLI read scoping: projects with a push inside this window (and not killed)
 * are "active". Dormant projects dominate the corpus (~190 of ~200 projects)
 * and their no_goal/no_evaluator anomalies are pure noise for agents.
 */
const CLI_ACTIVE_WINDOW_DAYS = 14;

/** Board projects cap — active window keeps this theoretical for now. */
const CLI_BOARD_PROJECTS_CAP = 100;
/** Status summary: most-recently-pushed active projects surfaced. */
const CLI_STATUS_RECENT_PROJECTS = 20;
/** Status summary: anomalies cap (noise floor for agents). */
const CLI_STATUS_ANOMALIES_CAP = 50;

/** Newest-push-first ordering for ProjectSummary lists (null lastPush last). */
function byRecentPushDesc(a: ProjectSummary, b: ProjectSummary): number {
  return (b.lastPush ?? '').localeCompare(a.lastPush ?? '');
}

function isCliActiveProject(p: ProjectSummary, now: Date): boolean {
  if (p.status === 'killed' || p.status === 'archived') return false;
  if (!p.lastPush) return false;
  const pushedAt = Date.parse(p.lastPush);
  return Number.isFinite(pushedAt) && now.getTime() - pushedAt <= CLI_ACTIVE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * GET /api/t5t/board — list all visible projects + a global recent-entries
 * feed (newest-first) + computed anomalies. Open read: any authenticated
 * caller (Bearer member or web-identity) sees the same shape. v1 has no
 * per-project visibility filter; that arrives in MR3+ along with `private`
 * folders.
 */
export function getBoard(store: T5tStore, _cred: Credential): RouteResult {
  const projects = store.listProjects();
  const recentEntries = store.recentEntries(BOARD_RECENT_LIMIT);
  const anomalies = store.computeAnomaliesForProjects(projects);
  const body: BoardResponse = {
    generatedAt: new Date().toISOString(),
    projects,
    recentEntries,
    anomalies,
  };
  return { status: 200, body };
}

export function getTree(store: T5tStore, _cred: Credential): RouteResult {
  // The main tree is a current-work view. Dormant projects remain available
  // through the full CLI tree (`metabot t5t tree --all`) and direct project
  // pages, but should not make the default company tree stale and noisy.
  const now = new Date();
  const current = store.listProjects().filter((p) => isCliActiveProject(p, now));
  const body: ProjectTreeResponse = store.buildProjectTree(current);
  return { status: 200, body };
}

/**
 * GET /api/t5t/projects/:slug — project detail with entries (newest-first),
 * feedback (oldest-first per `listFeedbackForEntry`), and the WIP board
 * grouped by evaluator. Open read for any authenticated caller; owner-auth
 * only gates the write paths.
 *
 * Pass `entriesLimit` to paginate the timeline (keyset cursor via
 * `t5t_entry_index`): the response then carries only the newest page plus
 * `entriesTotal` / `nextEntriesCursor`, and feedback only for that page.
 * Without a limit the legacy full corpus is returned (CLI behavior).
 */
export function getProject(
  store: T5tStore,
  slug: string,
  _cred: Credential,
  opts?: { entriesLimit?: number; entriesBefore?: string | null },
): RouteResult {
  const decoded = (slug || '').trim();
  if (!decoded) return err(400, 'slug_required');
  const project = store.getProject(decoded);
  if (!project) return err(404, 'project_not_found');
  store.recordProjectClick(decoded);
  const usage = store.getProjectUsage(decoded);

  const limit = opts?.entriesLimit ?? 0;
  let entries: T5TEntry[];
  let entriesTotal: number | undefined;
  let nextEntriesCursor: string | null | undefined;
  if (limit > 0) {
    const page = store.listEntriesByProjectPage(decoded, limit, opts?.entriesBefore);
    entries = page.entries;
    entriesTotal = page.total;
    nextEntriesCursor = page.nextCursor;
  } else {
    entries = store.listEntriesByProject(decoded);
  }
  // Feedback per entry is fetched in ONE batched scan and concatenated; the
  // UI groups them back by `onEntry`. Order across entries is implicit (entry
  // order) but within each entry the list is chronological — matches
  // FeedbackThread's rendering shape in MR4.
  const feedback = store.listFeedbackForEntries(entries.map((entry) => entry.docId));
  const wipBoard = store.computeWipBoard(decoded);
  const topFive = store.listTopFiveItems(decoded);

  const body: ProjectDetailResponse = {
    project: { ...project, clickCount: usage.clickCount, lastClickedAt: usage.lastClickedAt },
    entries,
    feedback,
    wipBoard,
    topFive,
    ...(entriesTotal !== undefined ? { entriesTotal, nextEntriesCursor: nextEntriesCursor ?? null } : {}),
  };
  return { status: 200, body };
}

/**
 * GET /api/t5t/projects/:slug/entries?limit&before — one page of the project
 * timeline for infinite scroll. Same ordering and feedback shape as the
 * paginated branch of `getProject`.
 */
export function getProjectEntries(
  store: T5tStore,
  slug: string,
  query: { limit?: number; before?: string | null },
  _cred: Credential,
): RouteResult {
  const decoded = (slug || '').trim();
  if (!decoded) return err(400, 'slug_required');
  if (!store.getProject(decoded)) return err(404, 'project_not_found');

  const page = store.listEntriesByProjectPage(decoded, query.limit ?? 10, query.before);
  const body: ProjectEntriesPageResponse = {
    entries: page.entries,
    feedback: store.listFeedbackForEntries(page.entries.map((entry) => entry.docId)),
    total: page.total,
    nextCursor: page.nextCursor,
  };
  return { status: 200, body };
}

/**
 * POST /api/t5t/projects/:slug/kill (web)  and  POST /api/t5t/cli/kill (CLI)
 *   — append a new project doc with `status='killed'`. Owner-auth required
 * (project leader, allowedUsers, or admin). Append-only: prior project docs
 * stay intact; latest-doc-wins surfaces the killed state. Idempotent.
 *
 * Web shape takes `slug` from the URL; CLI shape takes `project` from the
 * body. Both converge on `store.killProject(slug, cred)`.
 */
export function postKillProject(
  store: T5tStore,
  slug: string,
  cred: Credential,
): RouteResult {
  const decoded = (slug || '').trim();
  if (!decoded) return err(400, 'slug_required');
  const gate = ownerGate(store, decoded, cred);
  if (gate) return gate;
  return guarded(() => store.killProject(decoded, cred));
}

export function postCliKill(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const project = typeof body.project === 'string' ? body.project.trim() : '';
  if (!project) return err(400, 'project_required');
  const gate = ownerGate(store, project, cred);
  if (gate) return gate;
  return guarded(() => store.killProject(project, cred));
}

/** Shared core for CLI `postCliReopen` and the M4 web op `POST /api/t5t/projects/:slug/reopen` (§D). */
export function t5tReopenCore(store: T5tStore, project: string, cred: Credential): RouteResult {
  const gate = ownerGate(store, project, cred);
  if (gate) return gate;
  return guarded(() => store.reopenProject(project, cred));
}

export function postCliReopen(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const project = typeof body.project === 'string' ? body.project.trim() : '';
  if (!project) return err(400, 'project_required');
  return t5tReopenCore(store, project, cred);
}

/**
 * POST /api/t5t/cli/delete — hard-delete smoke-test projects only. This is
 * intentionally narrower than kill: real project history remains append-only,
 * but users can clean up their own `smoke*` test projects from the board.
 */
export function postCliDelete(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const project = typeof body.project === 'string' ? body.project.trim() : '';
  if (!project) return err(400, 'project_required');
  if (!project.toLowerCase().startsWith('smoke')) {
    return err(400, 'only_smoke_projects_can_be_deleted');
  }
  const gate = ownerGate(store, project, cred);
  if (gate) return gate;
  return guarded(() => store.purgeSmokeProject(project));
}

export function postProjectCreate(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  if (!slug) return err(400, 'slug_required');
  if (store.getProject(slug)) return err(409, 'project_already_exists');
  return guarded(() =>
    store.appendProject(
      {
        slug,
        name: typeof body.name === 'string' ? body.name.trim() : undefined,
        leaderEmail: body.leaderEmail === undefined ? cred.botName : stringOrNull(body.leaderEmail),
        allowedUsers: stringArray(body.allowedUsers),
        status: parseStatus(body.status),
        killCriteria: stringOrNull(body.killCriteria),
        archiveReason: stringOrNull(body.archiveReason),
        parentSlug: stringOrNull(body.parentSlug),
        order: numberOrUndefined(body.order),
      },
      cred,
    ),
  );
}

export function postProjectMeta(
  store: T5tStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const decoded = (slug || '').trim();
  if (!decoded) return err(400, 'slug_required');
  const changesAccessControl = body.allowedUsers !== undefined || body.leaderEmail !== undefined;
  const gate = changesAccessControl
    ? managerGate(store, decoded, cred)
    : ownerGate(store, decoded, cred);
  if (gate) return gate;
  return guarded(() =>
    store.appendProjectMeta(
      {
        slug: decoded,
        name: typeof body.name === 'string' ? body.name.trim() : undefined,
        leaderEmail: body.leaderEmail === undefined ? undefined : stringOrNull(body.leaderEmail),
        allowedUsers: body.allowedUsers === undefined ? undefined : stringArray(body.allowedUsers),
        status: body.status === undefined ? undefined : parseStatus(body.status),
        killCriteria: body.killCriteria === undefined ? undefined : stringOrNull(body.killCriteria),
        archiveReason: body.archiveReason === undefined ? undefined : stringOrNull(body.archiveReason),
        parentSlug: body.parentSlug === undefined ? undefined : stringOrNull(body.parentSlug),
        order: body.order === undefined ? undefined : numberOrUndefined(body.order),
      },
      cred,
    ),
  );
}

export function postProjectMove(
  store: T5tStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const decoded = (slug || '').trim();
  if (!decoded) return err(400, 'slug_required');
  const gate = ownerGate(store, decoded, cred);
  if (gate) return gate;
  return guarded(() =>
    store.moveProject(
      decoded,
      stringOrNull(body.parentSlug),
      numberOrUndefined(body.order),
      cred,
    ),
  );
}

export function postCliProjectCreate(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  return postProjectCreate(store, body, cred);
}

export function postCliProjectMeta(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  if (!slug) return err(400, 'slug_required');
  return postProjectMeta(store, slug, body, cred);
}

export function postCliProjectMove(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  if (!slug) return err(400, 'slug_required');
  return postProjectMove(store, slug, body, cred);
}

/**
 * POST /api/t5t/feedback — append a feedback comment under an entry. The
 * `author`/`from` field is ALWAYS stamped server-side from `cred.botName`;
 * any client-supplied `author` / `from` in the body is ignored. This mirrors
 * the agent-routes pattern and prevents identity spoofing through the web
 * write surface.
 */
export function postFeedback(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const onEntry = typeof body.onEntry === 'string' ? body.onEntry.trim() : '';
  if (!onEntry) return err(400, 'on_entry_required');
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
  if (!comment) return err(400, 'comment_required');
  const mentions = Array.isArray(body.mentions)
    ? body.mentions.filter((m): m is string => typeof m === 'string')
    : [];

  return guarded(() => store.appendFeedback({ onEntry, comment, mentions }, cred));
}

// ---- CLI write/read handlers (Bearer-only; wired in server.ts) ----

/**
 * Shared core for CLI `postCliPush` and the M4 web op
 * `POST /api/t5t/web/push` (contract §D): append a daily T5T entry. If the
 * target project slug does not exist yet it is auto-created with the caller
 * as leader (`leaderEmail = cred.botName`). This is the only write path that
 * creates a project; goal/evaluator/bottleneck/wip require an existing,
 * owned project.
 */
export function t5tPushEntryCore(store: T5tStore, parsed: CliPushBody, cred: Credential): RouteResult {
  return guarded(() => {
    const existing = store.getProject(parsed.project);
    if (!existing) {
      store.appendProject(
        { slug: parsed.project, leaderEmail: cred.botName },
        cred,
      );
    } else {
      const failure = requireOwner(existing, cred);
      if (failure) throw Object.assign(new Error(failure.error), { statusCode: failure.status });
    }
    return store.appendEntry(
      {
        project: parsed.project,
        items: parsed.items,
        date: parsed.date,
        retracts: parsed.retracts,
      },
      cred,
    );
  });
}

export function postCliPush(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const parsed = parseCliPush(body);
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return t5tPushEntryCore(store, parsed, cred);
}

/**
 * Shared core for CLI `postCliCollaborators` and the M4 web op
 * `POST /api/t5t/projects/:slug/collaborators` (contract §D): add/remove a
 * collaborator (project manager only — `requireManager`).
 */
export function t5tCollaboratorsCore(
  store: T5tStore,
  input: { project: string; action: string; agent: string },
  cred: Credential,
): RouteResult {
  const gate = managerGate(store, input.project, cred);
  if (gate) return gate;
  return guarded(() => {
    const current = store.getProject(input.project)!;
    const collaborators = new Set(current.allowedUsers.map((item) => item.trim().toLowerCase()).filter(Boolean));
    if (input.action === 'add') collaborators.add(input.agent);
    else collaborators.delete(input.agent);
    return store.appendProjectMeta({ slug: input.project, allowedUsers: [...collaborators].sort() }, cred);
  });
}

export function postCliCollaborators(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const project = typeof body.project === 'string' ? body.project.trim() : '';
  const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';
  const agent = typeof body.agent === 'string' ? body.agent.trim().toLowerCase() : '';
  if (!project) return err(400, 'project_required');
  if (action !== 'add' && action !== 'remove') return err(400, 'invalid_collaborator_action');
  if (!agent) return err(400, 'agent_required');
  return t5tCollaboratorsCore(store, { project, action, agent }, cred);
}

function ownerGate(
  store: T5tStore,
  slug: string,
  cred: Credential,
): RouteResult | null {
  const project = store.getProject(slug);
  if (!project) return err(404, 'project_not_found');
  const failure = requireOwner(project, cred);
  if (failure) return err(failure.status, failure.error);
  return null;
}

function managerGate(
  store: T5tStore,
  slug: string,
  cred: Credential,
): RouteResult | null {
  const project = store.getProject(slug);
  if (!project) return err(404, 'project_not_found');
  const failure = requireManager(project, cred);
  if (failure) return err(failure.status, failure.error);
  return null;
}

/** Shared core for CLI `postCliGoal` and the M4 web op `POST /api/t5t/projects/:slug/goal` (§D). */
export function t5tGoalCore(store: T5tStore, parsed: CliGoalBody, cred: Credential): RouteResult {
  const gate = ownerGate(store, parsed.project, cred);
  if (gate) return gate;
  return guarded(() => store.appendGoal(parsed, cred));
}

export function postCliGoal(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const parsed = parseCliGoal(body);
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return t5tGoalCore(store, parsed, cred);
}

/** Shared core for CLI `postCliEvaluator` and the M4 web op `POST /api/t5t/projects/:slug/evaluators` (§D). */
export function t5tEvaluatorCore(store: T5tStore, parsed: CliEvaluatorBody, cred: Credential): RouteResult {
  const gate = ownerGate(store, parsed.project, cred);
  if (gate) return gate;
  return guarded(() =>
    store.appendEvaluator(
      {
        project: parsed.project,
        evaluatorId: parsed.evaluatorId,
        description: parsed.description ?? '',
        met: parsed.met,
      },
      cred,
    ),
  );
}

export function postCliEvaluator(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const parsed = parseCliEvaluator(body);
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return t5tEvaluatorCore(store, parsed, cred);
}

/** Shared core for CLI `postCliBottleneck` and the M4 web op `POST /api/t5t/projects/:slug/bottleneck` (§D). */
export function t5tBottleneckCore(store: T5tStore, parsed: CliBottleneckBody, cred: Credential): RouteResult {
  const gate = ownerGate(store, parsed.project, cred);
  if (gate) return gate;
  return guarded(() =>
    store.appendBottleneck(
      { project: parsed.project, text: parsed.text, clear: parsed.clear },
      cred,
    ),
  );
}

export function postCliBottleneck(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const parsed = parseCliBottleneck(body);
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return t5tBottleneckCore(store, parsed, cred);
}

/** Shared core for CLI `postCliWip` and the M4 web op `POST /api/t5t/projects/:slug/wip` (§D). */
export function t5tWipCore(store: T5tStore, parsed: CliWipBody, cred: Credential): RouteResult {
  const gate = ownerGate(store, parsed.project, cred);
  if (gate) return gate;
  return guarded(() =>
    store.appendWipItem(
      {
        project: parsed.project,
        evaluatorId: parsed.evaluatorId,
        description: parsed.description,
        status: parsed.status,
        wipId: parsed.wipId,
      },
      cred,
    ),
  );
}

export function postCliWip(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const parsed = parseCliWip(body);
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return t5tWipCore(store, parsed, cred);
}

/**
 * POST /api/t5t/topfive (web) and POST /api/t5t/cli/topfive (CLI) — append a
 * top-five todo item. Owner-gated on `project`. Body shape: `{ project, text?,
 * itemId?, status? }`. Without `itemId` a new item is created (text required);
 * with `itemId` the existing item's status / text is updated.
 */
export function postTopFive(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const parsed = parseCliTopFive(body);
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  const gate = ownerGate(store, parsed.project, cred);
  if (gate) return gate;
  return guarded(() =>
    store.appendTopFive(
      {
        project: parsed.project,
        text: parsed.text,
        itemId: parsed.itemId,
        status: parsed.status,
      },
      cred,
    ),
  );
}

export function postCliTopFive(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  return postTopFive(store, body, cred);
}

export function postCliFeedback(
  store: T5tStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const parsed = parseCliFeedback(body);
  if (isValidationError(parsed)) return err(parsed.status, parsed.error);
  return guarded(() =>
    store.appendFeedback(
      {
        onEntry: parsed.onEntry,
        comment: parsed.comment,
        mentions: parsed.mentions,
      },
      cred,
    ),
  );
}

/** GET /api/t5t/cli/board — board payload scoped to active projects by default. */
export function getCliBoard(store: T5tStore, cred: Credential, opts: { all?: boolean } = {}): RouteResult {
  const now = new Date();
  const allProjects = store.listProjects();
  // The cap only binds the default active scope — `?all=1` is the explicit
  // full-corpus escape (metabot t5t project list relies on it).
  const active = allProjects.filter((p) => isCliActiveProject(p, now));
  const projects = opts.all
    ? allProjects
    : [...active].sort(byRecentPushDesc).slice(0, CLI_BOARD_PROJECTS_CAP);
  const body: BoardResponse = {
    generatedAt: now.toISOString(),
    projects,
    recentEntries: store.recentEntries(BOARD_RECENT_LIMIT),
    anomalies: store.computeAnomaliesForProjects(opts.all ? allProjects : active, now),
    scope: opts.all ? 'all' : 'active',
    projectsTotal: allProjects.length,
    activeWindowDays: CLI_ACTIVE_WINDOW_DAYS,
    projectsTruncated: !opts.all && active.length > projects.length,
  };
  return { status: 200, body };
}

/**
 * CLI tree response = the web tree shape plus the same scoping metadata the
 * CLI board already reports. Kept as a local extension so the shared
 * `ProjectTreeResponse` (used by the web `/api/t5t/tree`) stays untouched.
 */
type CliTreeResponse = ProjectTreeResponse & {
  scope?: 'active' | 'all';
  projectsTotal?: number;
  activeWindowDays?: number;
  projectsTruncated?: boolean;
};

/**
 * GET /api/t5t/cli/tree — project hierarchy scoped like the CLI board:
 * default is active projects only (lastPush within CLI_ACTIVE_WINDOW_DAYS,
 * not killed), capped at CLI_BOARD_PROJECTS_CAP; `?all=1` returns the full
 * legacy corpus. The web SPA reads `/api/t5t/tree` (getTree), so only the
 * CLI default changes.
 *
 * Excluded-parent/active-child: the child is PROMOTED to a root (the same
 * rule buildProjectTree applies to a dangling parentSlug) instead of
 * synthesizing stub ancestor nodes — simpler, and the flat `projects` list
 * still carries the real parentSlug for clients that need it.
 */
export function getCliTree(store: T5tStore, cred: Credential, opts: { all?: boolean } = {}): RouteResult {
  const now = new Date();
  const allProjects = store.listProjects();
  const projects = opts.all ? allProjects : allProjects.filter(p => p.status !== 'archived' && p.status !== 'killed');
  const tree = opts.all ? store.getProjectTree() : store.buildProjectTree(projects);
  const body: CliTreeResponse = {
    ...tree,
    projects,
    scope: opts.all ? 'all' : 'active',
    projectsTotal: allProjects.length,
    activeWindowDays: CLI_ACTIVE_WINDOW_DAYS,
    projectsTruncated: false,
  };
  return { status: 200, body };
}

/**
 * GET /api/t5t/cli/status — SUMMARY dashboard for `metabot t5t status`:
 * counts + the most-recently-pushed active projects + capped anomalies.
 *
 * Deliberately NOT a project list: at company scale (thousands of projects)
 * any full-list endpoint is a context bomb, so discovery goes through
 * /api/t5t/cli/search and detail through /api/t5t/cli/project/:slug.
 */
export function getCliStatus(store: T5tStore, _cred: Credential): RouteResult {
  const now = new Date();
  const allProjects = store.listProjects();
  const active = allProjects.filter((p) => isCliActiveProject(p, now));
  const statusCounts: Record<string, number> = {};
  for (const p of active) statusCounts[p.status] = (statusCounts[p.status] ?? 0) + 1;
  const anomalies = store.computeAnomaliesForProjects(active, now);
  return {
    status: 200,
    body: {
      generatedAt: now.toISOString(),
      scope: 'summary',
      activeWindowDays: CLI_ACTIVE_WINDOW_DAYS,
      projectsTotal: allProjects.length,
      activeTotal: active.length,
      statusCounts,
      recentProjects: [...active].sort(byRecentPushDesc).slice(0, CLI_STATUS_RECENT_PROJECTS),
      anomalies: anomalies.slice(0, CLI_STATUS_ANOMALIES_CAP),
      anomaliesTotal: anomalies.length,
      hint: 'Find projects via GET /api/t5t/cli/search?q=<query> (metabot t5t search); full corpus via /api/t5t/cli/board?all=1.',
    },
  };
}

/**
 * GET /api/t5t/cli/search?q=...&limit=N — the scalable discovery path:
 * project-metadata hits (slug/name/goal/bottleneck, ranked) plus
 * entry-content hits (newest first), both bounded.
 */
export function getCliSearch(store: T5tStore, query: URLSearchParams, _cred: Credential): RouteResult {
  const q = (query.get('q') ?? '').trim();
  if (!q) return err(400, 'query_required');
  const raw = query.get('limit');
  const parsed = raw === null ? NaN : Number(raw);
  const limit = Number.isFinite(parsed) && parsed > 0 ? Math.min(100, Math.floor(parsed)) : 20;
  const body: CliSearchResponse = {
    query: q,
    limit,
    projects: store.searchProjects(q, limit),
    entries: store.searchEntries(q, Math.min(limit, 20)),
  };
  return { status: 200, body };
}

/**
 * GET /api/t5t/cli/whoami — echo the caller's resolved identity. `cred.botName`
 * is the canonical author identity (email-shape for the t5t-replacement token
 * trunks issues). Never reads anything from the request body.
 */
export function getCliWhoami(cred: Credential): RouteResult {
  const body: WhoamiResponse = {
    source: cred.authSource === 'web' ? 'web' : 'cli',
    canonicalEmail: cred.botName,
    botName: cred.botName,
    role: cred.role === 'admin' ? 'admin' : 'member',
  };
  return { status: 200, body };
}

/**
 * GET /api/t5t/cli/project/:slug — same detail shape as the web
 * `getProject`. Reused so the CLI and web detail views never diverge.
 *
 * Pagination: `entriesLimit` (keyset cursor via `entriesBefore`) bounds the
 * timeline. The server route defaults CLI reads to a bounded newest page —
 * the unbounded legacy corpus (1.8-2.5 MB for long-lived projects) blows up
 * agent context windows. `limit=0` explicitly restores the full corpus.
 */
export function getCliProject(
  store: T5tStore,
  slug: string,
  cred: Credential,
  opts?: { entriesLimit?: number; entriesBefore?: string | null },
): RouteResult {
  return getProject(store, slug, cred, opts);
}

/**
 * GET /api/t5t/cli/wip/:slug/:wipId — single WIP item (latest doc wins).
 * `slug` scopes the lookup so a wipId from another project can't be fetched
 * by guessing the id.
 */
export function getCliWipItem(
  store: T5tStore,
  slug: string,
  wipId: string,
  _cred: Credential,
): RouteResult {
  const s = (slug || '').trim();
  const id = (wipId || '').trim();
  if (!s || !id) return err(400, 'slug_and_wip_id_required');
  const item = store.getWipById(id);
  if (!item || item.project !== s) return err(404, 'wip_not_found');
  return { status: 200, body: item };
}

function stringOrNull(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean);
}

function numberOrUndefined(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function parseStatus(value: unknown): ProjectSummary['status'] | undefined {
  if (
    value === 'green'
    || value === 'yellow'
    || value === 'red'
    || value === 'killed'
    || value === 'archived'
    || value === 'unknown'
  ) {
    return value;
  }
  return undefined;
}
