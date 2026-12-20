import type {
  AnomalyItem,
  Bottleneck,
  Evaluator,
  FeedbackEntry,
  ProjectStatus,
  ProjectSummary,
  T5TEntry,
  TopFiveItem,
  WIPBoardColumn,
} from '../t5t/types.js';

export type ProjectStage =
  | 'discovery'
  | 'active'
  | 'verifying'
  | 'done'
  | 'paused'
  | 'killed'
  | 'archived';

export type ProjectPriority = 'p0' | 'p1' | 'p2' | 'p3';
export type HealthGrade = 'healthy' | 'watch' | 'risk' | 'critical';
export type KpiDirection = 'higher_is_better' | 'lower_is_better' | 'boolean';
export type BlockerSeverity = 'p0' | 'p1' | 'p2';
export type BlockerStatus = 'open' | 'mitigated' | 'resolved';
export type DependencyType = 'blocks' | 'feeds_data' | 'uses_model' | 'verifies';
export type ProjectLinkKind =
  | 'memory_doc'
  | 'memory_folder'
  | 'feishu_wiki'
  | 'gitlab_repo'
  | 'dashboard'
  | 'other';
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
  /** Enriched live metadata when kind === 'memory_doc'. */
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

export interface PmProjectMeta {
  projectSlug: string;
  milestoneSlug: string | null;
  workstreamId: string | null;
  stage: ProjectStage;
  priority: ProjectPriority;
  optional: boolean;
  gitlabUrl: string | null;
  dataPath: string | null;
  docPath: string | null;
  description: string | null;
  latestProgress: string | null;
  registered: boolean;
  summary: string | null;
  statusText: string | null;
  nextStep: string | null;
  owners: string[];
  inventoryDate: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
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
  /** True when backed by a T5T project record; false if milestone-only draft. */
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
  anomalies: AnomalyItem[];
  milestones: PmMilestoneSummary[];
  people: PersonWorkload[];
}

export interface MyWorkspaceResponse {
  generatedAt: string;
  user: {
    email: string;
    name: string;
    role: 'admin' | 'member';
  };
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

export interface RawT5tContext {
  projects: ProjectSummary[];
  recentEntries: T5TEntry[];
  anomalies: AnomalyItem[];
}
