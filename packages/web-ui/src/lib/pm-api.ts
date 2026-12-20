import { clearApiToken, getApiToken } from './auth';
import { ApiError, type Bottleneck, type Evaluator, type FeedbackEntry, type ProjectStatus, type T5TEntry, type TopFiveItem, type WIPBoardColumn } from './api';

export type ProjectStage = 'discovery' | 'active' | 'verifying' | 'done' | 'paused' | 'killed' | 'archived';
export type ProjectPriority = 'p0' | 'p1' | 'p2' | 'p3';
export type HealthGrade = 'healthy' | 'watch' | 'risk' | 'critical';
export type KpiDirection = 'higher_is_better' | 'lower_is_better' | 'boolean';
export type BlockerSeverity = 'p0' | 'p1' | 'p2';
export type BlockerStatus = 'open' | 'mitigated' | 'resolved';
export type DependencyType = 'blocks' | 'feeds_data' | 'uses_model' | 'verifies';
export type ProjectLinkKind = 'memory_doc' | 'memory_folder' | 'feishu_wiki' | 'gitlab_repo' | 'dashboard' | 'other';
export type ProjectLinkRole = 'charter' | 'inventory' | 'baseline' | 'report' | 'spec' | 'other';

export interface HealthBreakdown {
  score: number;
  grade: HealthGrade;
  cadence: number;
  progress: number;
  blockers: number;
  clarity: number;
  reasons: string[];
}

export interface ProjectKpi {
  id: string;
  projectSlug: string | null;
  milestoneSlug: string | null;
  name: string;
  unit: string;
  baselineVal: number | null;
  currentVal: number | null;
  targetVal: number | null;
  direction: KpiDirection;
  attainmentPct: number | null;
  evidencePath: string | null;
  note: string | null;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectKpiHistoryPoint {
  id: string;
  kpiId: string;
  value: number;
  note: string | null;
  recordedBy: string;
  recordedAt: string;
}

export interface ProjectBlocker {
  id: string;
  projectSlug: string;
  title: string;
  severity: BlockerSeverity;
  ownerEmail: string | null;
  status: BlockerStatus;
  openedBy: string;
  openedAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  ageDays: number;
}

export interface ProjectDependency {
  id: string;
  fromProject: string;
  toProject: string;
  depType: DependencyType;
  note: string | null;
  createdBy: string;
  createdAt: string;
}

export interface ProjectLink {
  id: string;
  projectSlug: string;
  kind: ProjectLinkKind;
  ref: string;
  title: string;
  role: ProjectLinkRole;
  pinned: boolean;
  createdBy: string;
  createdAt: string;
  docUpdatedAt?: string | null;
  docTitle?: string | null;
}

export interface ProjectComment {
  id: string;
  projectSlug: string;
  author: string;
  body: string;
  mentions: string[];
  createdAt: string;
}

export interface PmProjectSummary {
  slug: string;
  name: string;
  status: ProjectStatus;
  stage: ProjectStage;
  priority: ProjectPriority;
  optional: boolean;
  leaderEmail: string | null;
  owners: string[];
  collaborators: string[];
  parentSlug: string | null;
  order: number;
  milestoneSlug: string | null;
  workstreamId: string | null;
  workstreamName: string | null;
  gitlabUrl: string | null;
  dataPath: string | null;
  docPath: string | null;
  description: string | null;
  latestProgress: string | null;
  registered: boolean;
  goal: string | null;
  statusText: string | null;
  summary: string | null;
  nextStep: string | null;
  inventoryDate: string | null;
  killCriteria: string | null;
  archiveReason: string | null;
  lastPush: string | null;
  lastAuthor: string | null;
  staleDays: number | null;
  isStale: boolean;
  clickCount: number;
  lastClickedAt: string | null;
  legacyBottleneck: Bottleneck | null;
  openBlockersCount: number;
  blockers: ProjectBlocker[];
  evaluators: Evaluator[];
  evaluatorDone: number;
  evaluatorTotal: number;
  kpis: ProjectKpi[];
  kpiAvgPct: number | null;
  pinnedLinks: ProjectLink[];
  health: HealthBreakdown;
  hasT5tRecord: boolean;
}

export interface PmWorkstream {
  id: string;
  milestoneSlug: string;
  slug: string;
  name: string;
  leadEmail: string | null;
  order: number;
  projects: PmProjectSummary[];
}

export interface PmMilestoneSummary {
  slug: string;
  name: string;
  timeframe: string | null;
  summary: string | null;
  charterUrl: string | null;
  inventoryPath: string | null;
  status: 'active' | 'completed' | 'archived';
  goals: string[];
  order: number;
  projectCount: number;
  healthyCount: number;
  riskCount: number;
  openBlockersCount: number;
  avgHealthScore: number;
  kpiAvgPct: number | null;
  kpis: ProjectKpi[];
  createdAt: string;
  updatedAt: string;
}

export interface PmMilestoneDetail extends PmMilestoneSummary {
  workstreams: PmWorkstream[];
  unassignedProjects: PmProjectSummary[];
  dependencies: ProjectDependency[];
}

export interface PmProjectDetail {
  project: PmProjectSummary;
  entries: T5TEntry[];
  entriesTotal: number;
  nextEntriesCursor: string | null;
  feedback: FeedbackEntry[];
  comments: ProjectComment[];
  wipBoard: WIPBoardColumn[];
  topFive: TopFiveItem[];
  links: ProjectLink[];
  dependencies: {
    upstream: Array<ProjectDependency & { targetName: string; targetStatus: ProjectStatus; targetHealth: number }>;
    downstream: Array<ProjectDependency & { targetName: string; targetStatus: ProjectStatus; targetHealth: number }>;
  };
  kpiHistory: Record<string, ProjectKpiHistoryPoint[]>;
  children: PmProjectSummary[];
}

export interface DailyActivityPoint {
  date: string;
  pushes: number;
  kpiUpdates: number;
  blockerEvents: number;
  total: number;
}

export interface PmProjectAnalytics {
  slug: string;
  health: HealthBreakdown;
  activity30d: DailyActivityPoint[];
  pushCount7d: number;
  pushCount30d: number;
  todoOpen: number;
  todoDone: number;
  wipQueued: number;
  wipDoing: number;
  wipDone: number;
  blockerStats: {
    open: number;
    mitigated: number;
    resolved: number;
    avgResolveDays: number | null;
  };
  kpiHistory: Record<string, ProjectKpiHistoryPoint[]>;
}

export interface PersonWorkload {
  id: string;
  name: string;
  email: string | null;
  ownedProjects: number;
  collaboratingProjects: number;
  healthyCount: number;
  riskCount: number;
  staleCount: number;
  openBlockers: number;
  pushes7d: number;
  agentsCount: number;
  onlineAgentsCount: number;
  projects: Array<{
    slug: string;
    name: string;
    status: ProjectStatus;
    healthScore: number;
    openBlockers: number;
    isStale: boolean;
    lastPush: string | null;
    role: 'owner' | 'collaborator';
  }>;
}

export interface PmPortfolioAnalytics {
  generatedAt: string;
  totals: {
    totalProjects: number;
    activeProjects: number;
    healthyCount: number;
    watchCount: number;
    riskCount: number;
    criticalCount: number;
    staleCount: number;
    openBlockers: number;
    avgHealthScore: number;
    pushes7d: number;
  };
  statusDistribution: Array<{ status: ProjectStatus; count: number }>;
  healthDistribution: Array<{ grade: HealthGrade; count: number }>;
  activity14d: DailyActivityPoint[];
  anomalies: Array<{ project: string; reason: string; detail: string; lastPush: string | null }>;
  milestones: PmMilestoneSummary[];
  people: PersonWorkload[];
}

export interface MyWorkspaceResponse {
  generatedAt: string;
  user: { email: string; name: string; role: 'admin' | 'member' };
  summary: {
    myProjectsCount: number;
    ownedCount: number;
    openBlockersCount: number;
    staleProjectsCount: number;
    pushes7d: number;
    myAgentsOnline: number;
    myAgentsTotal: number;
  };
  myProjects: PmProjectSummary[];
  attentionItems: Array<{
    kind: 'blocker' | 'stale' | 'no_goal' | 'critical';
    projectSlug: string;
    projectName: string;
    severity: 'high' | 'medium';
    detail: string;
    timestamp: string | null;
  }>;
  recentEntries: T5TEntry[];
  milestones: PmMilestoneSummary[];
}

async function pmFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getApiToken();
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }
  if (!res.ok) {
    if (res.status === 401) {
      clearApiToken(true);
      throw new ApiError(401, 'unauthenticated');
    }
    const code =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : res.statusText || 'request_failed';
    throw new ApiError(res.status, code);
  }
  return parsed as T;
}

export interface PmHomeConstellationResponse {
  projects: PmProjectSummary[];
  milestones: PmMilestoneSummary[];
  activeMilestone: PmMilestoneDetail | null;
}

export const pmApi = {
  getHomeConstellation: () => pmFetch<PmHomeConstellationResponse>('/api/pm/home'),
  getMyWorkspace: () => pmFetch<MyWorkspaceResponse>('/api/pm/my-workspace'),
  getPortfolioAnalytics: () => pmFetch<PmPortfolioAnalytics>('/api/pm/analytics'),
  listProjects: (opts?: { activeOnly?: boolean }) =>
    pmFetch<{ projects: PmProjectSummary[] }>(opts?.activeOnly ? '/api/pm/projects?activeOnly=1' : '/api/pm/projects'),
  getProjectDetail: (slug: string, opts?: { limit?: number; before?: string | null }) => {
    const qs = new URLSearchParams();
    if (opts?.limit) qs.set('limit', String(opts.limit));
    if (opts?.before) qs.set('before', opts.before);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return pmFetch<PmProjectDetail>(`/api/pm/projects/${encodeURIComponent(slug)}${suffix}`);
  },
  getProjectAnalytics: (slug: string) =>
    pmFetch<PmProjectAnalytics>(`/api/pm/projects/${encodeURIComponent(slug)}/analytics`),
  patchProject: (slug: string, body: Record<string, unknown>) =>
    pmFetch<PmProjectSummary>(`/api/pm/projects/${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  registerProject: (body: {
    slug: string;
    name?: string;
    gitlabUrl?: string | null;
    dataPath?: string | null;
    docPath?: string | null;
    description?: string | null;
    latestProgress?: string | null;
    workstreamSlug?: string | null;
    parentSlug?: string | null;
    milestoneSlug?: string | null;
    owners?: string[];
    status?: ProjectStatus;
  }) =>
    pmFetch<PmProjectSummary>('/api/projects/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  pushProgress: (slug: string, items: string[]) =>
    pmFetch<{ project: PmProjectSummary }>(`/api/projects/${encodeURIComponent(slug)}/progress`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  archiveProject: (slug: string, reason: string) =>
    pmFetch<PmProjectSummary>(`/api/projects/${encodeURIComponent(slug)}/archive`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  listMilestones: () => pmFetch<{ milestones: PmMilestoneSummary[] }>('/api/pm/milestones'),
  getMilestoneDetail: (slug: string) => pmFetch<PmMilestoneDetail>(`/api/pm/milestones/${encodeURIComponent(slug)}`),
  createMilestone: (body: {
    slug: string;
    name: string;
    timeframe?: string;
    summary?: string;
    charterUrl?: string;
    goals?: string[];
    workstreams?: Array<{ slug?: string; name: string }>;
  }) => pmFetch<PmMilestoneDetail>('/api/pm/milestones', { method: 'POST', body: JSON.stringify(body) }),
  updateMilestone: (slug: string, body: Record<string, unknown>) =>
    pmFetch<PmMilestoneDetail>(`/api/pm/milestones/${encodeURIComponent(slug)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  createWorkstream: (milestoneSlug: string, body: { name: string; slug?: string; leadEmail?: string }) =>
    pmFetch<PmMilestoneDetail>(`/api/pm/milestones/${encodeURIComponent(milestoneSlug)}/workstreams`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createProjectKpi: (
    slug: string,
    body: {
      name: string;
      unit?: string;
      baselineVal?: number | null;
      currentVal?: number | null;
      targetVal?: number | null;
      direction?: KpiDirection;
      evidencePath?: string | null;
      note?: string | null;
    },
  ) =>
    pmFetch<ProjectKpi>(`/api/pm/projects/${encodeURIComponent(slug)}/kpis`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  createMilestoneKpi: (
    milestoneSlug: string,
    body: {
      name: string;
      unit?: string;
      baselineVal?: number | null;
      currentVal?: number | null;
      targetVal?: number | null;
      direction?: KpiDirection;
      evidencePath?: string | null;
      note?: string | null;
    },
  ) =>
    pmFetch<ProjectKpi>(`/api/pm/milestones/${encodeURIComponent(milestoneSlug)}/kpis`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateKpi: (id: string, body: Record<string, unknown>) =>
    pmFetch<ProjectKpi>(`/api/pm/kpis/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteKpi: (id: string) => pmFetch<{ deleted: boolean }>(`/api/pm/kpis/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  createBlocker: (slug: string, body: { title: string; severity?: BlockerSeverity; ownerEmail?: string | null }) =>
    pmFetch<ProjectBlocker>(`/api/pm/projects/${encodeURIComponent(slug)}/blockers`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateBlocker: (id: string, body: Record<string, unknown>) =>
    pmFetch<ProjectBlocker>(`/api/pm/blockers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteBlocker: (id: string) =>
    pmFetch<{ deleted: boolean }>(`/api/pm/blockers/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  createDependency: (body: { fromProject: string; toProject: string; depType?: DependencyType; note?: string }) =>
    pmFetch<ProjectDependency>('/api/pm/dependencies', { method: 'POST', body: JSON.stringify(body) }),
  deleteDependency: (id: string) =>
    pmFetch<{ deleted: boolean }>(`/api/pm/dependencies/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  createLink: (
    slug: string,
    body: { kind: ProjectLinkKind; ref: string; title?: string; role?: ProjectLinkRole; pinned?: boolean },
  ) =>
    pmFetch<ProjectLink>(`/api/pm/projects/${encodeURIComponent(slug)}/links`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteLink: (id: string) =>
    pmFetch<{ deleted: boolean }>(`/api/pm/links/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  createComment: (slug: string, body: { body: string; mentions?: string[] }) =>
    pmFetch<ProjectComment>(`/api/pm/projects/${encodeURIComponent(slug)}/comments`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
