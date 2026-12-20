import type { Credential } from '../auth/credentials.js';
import type { RouteResult } from '../t5t/t5t-routes.js';
import type { ProjectStatus } from '../t5t/types.js';
import type { ProjectManagementStore } from './pm-store.js';
import type {
  BlockerSeverity,
  BlockerStatus,
  DependencyType,
  KpiDirection,
  ProjectLinkKind,
  ProjectLinkRole,
  ProjectPriority,
  ProjectStage,
} from './types.js';

function err(status: number, error: string): RouteResult {
  return { status, body: { error } };
}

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

function strOrNull(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v === 'string') return v.trim() || null;
  return undefined;
}

function numOrNull(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function strArray(v: unknown): string[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) return undefined;
  return v.filter((x): x is string => typeof x === 'string').map((s) => s.trim()).filter(Boolean);
}

const VALID_STATUSES: readonly ProjectStatus[] = ['green', 'yellow', 'red', 'killed', 'archived', 'unknown'];
const VALID_STAGES: readonly ProjectStage[] = ['discovery', 'active', 'verifying', 'done', 'paused', 'killed', 'archived'];
const VALID_PRIORITIES: readonly ProjectPriority[] = ['p0', 'p1', 'p2', 'p3'];
const VALID_KPI_DIRS: readonly KpiDirection[] = ['higher_is_better', 'lower_is_better', 'boolean'];
const VALID_SEVERITIES: readonly BlockerSeverity[] = ['p0', 'p1', 'p2'];
const VALID_BLOCKER_STATUSES: readonly BlockerStatus[] = ['open', 'mitigated', 'resolved'];
const VALID_DEP_TYPES: readonly DependencyType[] = ['blocks', 'feeds_data', 'uses_model', 'verifies'];
const VALID_LINK_KINDS: readonly ProjectLinkKind[] = [
  'memory_doc',
  'memory_folder',
  'feishu_wiki',
  'gitlab_repo',
  'dashboard',
  'other',
];
const VALID_LINK_ROLES: readonly ProjectLinkRole[] = ['charter', 'inventory', 'baseline', 'report', 'spec', 'other'];

export function getMyWorkspace(store: ProjectManagementStore, cred: Credential): RouteResult {
  return guarded(() => store.getMyWorkspace(cred));
}

export function getPortfolioAnalytics(store: ProjectManagementStore, cred: Credential): RouteResult {
  return guarded(() => store.getPortfolioAnalytics(cred));
}

export function getHomeConstellation(store: ProjectManagementStore, cred: Credential): RouteResult {
  return guarded(() => store.getHomeConstellation(cred));
}

export function listProjects(
  store: ProjectManagementStore,
  cred: Credential,
  opts?: { activeOnly?: boolean },
): RouteResult {
  return guarded(() => ({ projects: store.listProjects(cred, opts) }));
}

export function getProjectDetail(
  store: ProjectManagementStore,
  slug: string,
  cred: Credential,
  opts?: { entriesLimit?: number; entriesBefore?: string | null },
): RouteResult {
  const detail = store.getProjectDetail(slug, cred, opts);
  if (!detail) return err(404, 'project_not_found');
  return { status: 200, body: detail };
}

export function getProjectAnalytics(
  store: ProjectManagementStore,
  slug: string,
  cred: Credential,
): RouteResult {
  const analytics = store.getProjectAnalytics(slug, cred);
  if (!analytics) return err(404, 'project_not_found');
  return { status: 200, body: analytics };
}

export function patchProject(
  store: ProjectManagementStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const status =
    typeof body.status === 'string' && VALID_STATUSES.includes(body.status as ProjectStatus)
      ? (body.status as ProjectStatus)
      : undefined;
  const stage =
    typeof body.stage === 'string' && VALID_STAGES.includes(body.stage as ProjectStage)
      ? (body.stage as ProjectStage)
      : undefined;
  const priority =
    typeof body.priority === 'string' && VALID_PRIORITIES.includes(body.priority as ProjectPriority)
      ? (body.priority as ProjectPriority)
      : undefined;

  return guarded(() =>
    store.upsertProjectMeta(
      slug,
      {
        name: typeof body.name === 'string' ? body.name.trim() : undefined,
        status,
        leaderEmail: strOrNull(body.leaderEmail),
        parentSlug: strOrNull(body.parentSlug),
        killCriteria: strOrNull(body.killCriteria),
        archiveReason: strOrNull(body.archiveReason),
        milestoneSlug: strOrNull(body.milestoneSlug),
        workstreamId: strOrNull(body.workstreamId),
        workstreamSlug: strOrNull(body.workstreamSlug ?? body.workstream),
        stage,
        priority,
        optional: typeof body.optional === 'boolean' ? body.optional : undefined,
        gitlabUrl: strOrNull(body.gitlabUrl ?? body.gitlab),
        dataPath: strOrNull(body.dataPath ?? body.data),
        docPath: strOrNull(body.docPath ?? body.doc),
        description: strOrNull(body.description ?? body.desc),
        latestProgress: strOrNull(body.latestProgress ?? body.progress),
        registered: typeof body.registered === 'boolean' ? body.registered : undefined,
        summary: strOrNull(body.summary),
        statusText: strOrNull(body.statusText),
        nextStep: strOrNull(body.nextStep),
        owners: strArray(body.owners),
        inventoryDate: strOrNull(body.inventoryDate),
      },
      cred,
    ),
  );
}

export function postRegisterProject(
  store: ProjectManagementStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-') : '';
  if (!slug) return err(400, 'slug_required');
  const status =
    typeof body.status === 'string' && VALID_STATUSES.includes(body.status as ProjectStatus)
      ? (body.status as ProjectStatus)
      : 'green';
  const progressText = strOrNull(body.latestProgress ?? body.progress);
  return guarded(() => {
    const project = store.upsertProjectMeta(
      slug,
      {
        name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : slug,
        status,
        leaderEmail: strOrNull(body.leaderEmail) ?? cred.ownerName ?? cred.botName,
        parentSlug: strOrNull(body.parentSlug ?? body.parent) ?? null,
        milestoneSlug: strOrNull(body.milestoneSlug ?? body.milestone) ?? 'milestone-1',
        workstreamId: strOrNull(body.workstreamId),
        workstreamSlug: strOrNull(body.workstreamSlug ?? body.workstream),
        gitlabUrl: strOrNull(body.gitlabUrl ?? body.gitlab),
        dataPath: strOrNull(body.dataPath ?? body.data),
        docPath: strOrNull(body.docPath ?? body.doc),
        description: strOrNull(body.description ?? body.desc),
        latestProgress: progressText,
        nextStep: strOrNull(body.nextStep),
        owners: strArray(body.owners),
        registered: true,
      },
      cred,
    );
    if (progressText) {
      store.pushProjectProgress(slug, [progressText], cred);
      return store.listProjects(cred).find((p) => p.slug === slug) ?? project;
    }
    return project;
  });
}

export function postPushProgress(
  store: ProjectManagementStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const items = Array.isArray(body.items)
    ? body.items.filter((x): x is string => typeof x === 'string')
    : typeof body.text === 'string'
      ? [body.text]
      : typeof body.progress === 'string'
        ? [body.progress]
        : [];
  return guarded(() => store.pushProjectProgress(slug, items, cred));
}

export function postArchiveProject(
  store: ProjectManagementStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const reason = typeof body.reason === 'string' ? body.reason : typeof body.archiveReason === 'string' ? body.archiveReason : 'archived';
  return guarded(() => store.archiveProject(slug, reason, cred));
}

export function postArchiveAllLegacy(
  store: ProjectManagementStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const reason = typeof body.reason === 'string' ? body.reason : 'archived for fresh project registration';
  return guarded(() => store.archiveAllLegacyProjects(reason, cred));
}

export function listMilestones(store: ProjectManagementStore, cred: Credential): RouteResult {
  return guarded(() => ({ milestones: store.listMilestones(cred) }));
}

export function getMilestoneDetail(store: ProjectManagementStore, slug: string, cred: Credential): RouteResult {
  const detail = store.getMilestoneDetail(slug, cred);
  if (!detail) return err(404, 'milestone_not_found');
  return { status: 200, body: detail };
}

export function postMilestone(
  store: ProjectManagementStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const workstreams = Array.isArray(body.workstreams)
    ? body.workstreams
        .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
        .map((w) => ({
          slug: typeof w.slug === 'string' ? w.slug : typeof w.name === 'string' ? w.name : '',
          name: typeof w.name === 'string' ? w.name : '',
        }))
        .filter((w) => w.name.trim().length > 0)
    : undefined;

  return guarded(() =>
    store.createMilestone(
      {
        slug: typeof body.slug === 'string' ? body.slug : '',
        name: typeof body.name === 'string' ? body.name : '',
        timeframe: strOrNull(body.timeframe),
        summary: strOrNull(body.summary),
        charterUrl: strOrNull(body.charterUrl),
        inventoryPath: strOrNull(body.inventoryPath),
        goals: strArray(body.goals),
        workstreams,
      },
      cred,
    ),
  );
}

export function patchMilestone(
  store: ProjectManagementStore,
  slug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const status =
    body.status === 'active' || body.status === 'completed' || body.status === 'archived'
      ? body.status
      : undefined;
  return guarded(() =>
    store.updateMilestone(
      slug,
      {
        name: typeof body.name === 'string' ? body.name : undefined,
        timeframe: strOrNull(body.timeframe),
        summary: strOrNull(body.summary),
        charterUrl: strOrNull(body.charterUrl),
        inventoryPath: strOrNull(body.inventoryPath),
        status,
        goals: strArray(body.goals),
      },
      cred,
    ),
  );
}

export function postWorkstream(
  store: ProjectManagementStore,
  milestoneSlug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  return guarded(() =>
    store.createWorkstream(
      milestoneSlug,
      {
        slug: typeof body.slug === 'string' ? body.slug : undefined,
        name: typeof body.name === 'string' ? body.name : '',
        leadEmail: strOrNull(body.leadEmail),
      },
      cred,
    ),
  );
}

export function postKpi(
  store: ProjectManagementStore,
  target: { projectSlug?: string; milestoneSlug?: string },
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const direction =
    typeof body.direction === 'string' && VALID_KPI_DIRS.includes(body.direction as KpiDirection)
      ? (body.direction as KpiDirection)
      : 'higher_is_better';
  return guarded(() =>
    store.createKpi(
      {
        projectSlug: target.projectSlug ?? strOrNull(body.projectSlug) ?? null,
        milestoneSlug: target.milestoneSlug ?? strOrNull(body.milestoneSlug) ?? null,
        name: typeof body.name === 'string' ? body.name : '',
        unit: typeof body.unit === 'string' ? body.unit : '',
        baselineVal: numOrNull(body.baselineVal) ?? null,
        currentVal: numOrNull(body.currentVal) ?? null,
        targetVal: numOrNull(body.targetVal) ?? null,
        direction,
        evidencePath: strOrNull(body.evidencePath) ?? null,
        note: strOrNull(body.note) ?? null,
      },
      cred,
    ),
  );
}

export function patchKpi(
  store: ProjectManagementStore,
  id: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const direction =
    typeof body.direction === 'string' && VALID_KPI_DIRS.includes(body.direction as KpiDirection)
      ? (body.direction as KpiDirection)
      : undefined;
  return guarded(() =>
    store.updateKpi(
      id,
      {
        name: typeof body.name === 'string' ? body.name : undefined,
        unit: typeof body.unit === 'string' ? body.unit : undefined,
        baselineVal: numOrNull(body.baselineVal),
        currentVal: numOrNull(body.currentVal),
        targetVal: numOrNull(body.targetVal),
        direction,
        evidencePath: strOrNull(body.evidencePath),
        note: strOrNull(body.note),
      },
      cred,
    ),
  );
}

export function deleteKpi(store: ProjectManagementStore, id: string): RouteResult {
  return guarded(() => store.deleteKpi(id));
}

export function postBlocker(
  store: ProjectManagementStore,
  projectSlug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const severity =
    typeof body.severity === 'string' && VALID_SEVERITIES.includes(body.severity as BlockerSeverity)
      ? (body.severity as BlockerSeverity)
      : 'p1';
  return guarded(() =>
    store.createBlocker(
      projectSlug,
      {
        title: typeof body.title === 'string' ? body.title : '',
        severity,
        ownerEmail: strOrNull(body.ownerEmail) ?? null,
      },
      cred,
    ),
  );
}

export function patchBlocker(
  store: ProjectManagementStore,
  id: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const severity =
    typeof body.severity === 'string' && VALID_SEVERITIES.includes(body.severity as BlockerSeverity)
      ? (body.severity as BlockerSeverity)
      : undefined;
  const status =
    typeof body.status === 'string' && VALID_BLOCKER_STATUSES.includes(body.status as BlockerStatus)
      ? (body.status as BlockerStatus)
      : undefined;
  return guarded(() =>
    store.updateBlocker(
      id,
      {
        title: typeof body.title === 'string' ? body.title : undefined,
        severity,
        ownerEmail: strOrNull(body.ownerEmail),
        status,
      },
      cred,
    ),
  );
}

export function deleteBlocker(store: ProjectManagementStore, id: string): RouteResult {
  return guarded(() => store.deleteBlocker(id));
}

export function postDependency(
  store: ProjectManagementStore,
  body: Record<string, unknown>,
  cred: Credential,
  defaultToProject?: string,
): RouteResult {
  const depType =
    typeof body.depType === 'string' && VALID_DEP_TYPES.includes(body.depType as DependencyType)
      ? (body.depType as DependencyType)
      : 'blocks';
  return guarded(() =>
    store.createDependency(
      {
        fromProject: typeof body.fromProject === 'string' ? body.fromProject : '',
        toProject: typeof body.toProject === 'string' ? body.toProject : defaultToProject ?? '',
        depType,
        note: strOrNull(body.note) ?? null,
      },
      cred,
    ),
  );
}

export function deleteDependency(store: ProjectManagementStore, id: string): RouteResult {
  return guarded(() => store.deleteDependency(id));
}

export function postLink(
  store: ProjectManagementStore,
  projectSlug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const kind =
    typeof body.kind === 'string' && VALID_LINK_KINDS.includes(body.kind as ProjectLinkKind)
      ? (body.kind as ProjectLinkKind)
      : 'memory_doc';
  const role =
    typeof body.role === 'string' && VALID_LINK_ROLES.includes(body.role as ProjectLinkRole)
      ? (body.role as ProjectLinkRole)
      : 'report';
  return guarded(() =>
    store.createLink(
      projectSlug,
      {
        kind,
        ref: typeof body.ref === 'string' ? body.ref : '',
        title: typeof body.title === 'string' ? body.title : undefined,
        role,
        pinned: typeof body.pinned === 'boolean' ? body.pinned : true,
      },
      cred,
    ),
  );
}

export function deleteLink(store: ProjectManagementStore, id: string): RouteResult {
  return guarded(() => store.deleteLink(id));
}

export function postComment(
  store: ProjectManagementStore,
  projectSlug: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  return guarded(() =>
    store.createComment(
      projectSlug,
      {
        body: typeof body.body === 'string' ? body.body : '',
        mentions: strArray(body.mentions),
      },
      cred,
    ),
  );
}
