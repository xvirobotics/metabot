import * as crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Logger } from 'pino';
import type { AgentStore } from '../agents/agent-store.js';
import type { Credential } from '../auth/credentials.js';
import type { MemoryStore } from '../memory/memory-store.js';
import type { T5tStore } from '../t5t/t5t-store.js';
import type { ProjectStatus, ProjectSummary, T5TEntry } from '../t5t/types.js';
import { resolveCanonicalPerson, samePerson } from './person-alias.js';
import type {
  BlockerSeverity,
  BlockerStatus,
  DailyActivityPoint,
  DependencyType,
  HealthBreakdown,
  HealthGrade,
  KpiDirection,
  MyWorkspaceResponse,
  PersonWorkload,
  PmMilestoneDetail,
  PmMilestoneSummary,
  PmPortfolioAnalytics,
  PmProjectAnalytics,
  PmProjectDetail,
  PmProjectMeta,
  PmProjectSummary,
  PmWorkstream,
  ProjectBlocker,
  ProjectComment,
  ProjectDependency,
  ProjectKpi,
  ProjectKpiHistoryPoint,
  ProjectLink,
  ProjectLinkKind,
  ProjectLinkRole,
  ProjectPriority,
  ProjectStage,
} from './types.js';

const STALE_DAYS = 7;

function nowISO(): string {
  return new Date().toISOString();
}

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

function daysBetween(fromIso: string, nowMs: number): number {
  const ts = Date.parse(fromIso);
  if (!Number.isFinite(ts)) return 0;
  return Math.max(0, Math.floor((nowMs - ts) / 86_400_000));
}

function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function httpErr(statusCode: number, message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode });
}

export function computeKpiAttainment(kpi: {
  baselineVal: number | null;
  currentVal: number | null;
  targetVal: number | null;
  direction: KpiDirection;
}): number | null {
  if (kpi.currentVal === null || kpi.targetVal === null) return null;
  if (kpi.direction === 'boolean') {
    return kpi.currentVal >= kpi.targetVal ? 100 : 0;
  }
  const base = kpi.baselineVal ?? 0;
  if (kpi.direction === 'higher_is_better') {
    const span = kpi.targetVal - base;
    if (span <= 0) return kpi.currentVal >= kpi.targetVal ? 100 : 0;
    return Math.max(0, Math.min(100, Math.round(((kpi.currentVal - base) / span) * 100)));
  }
  // lower_is_better
  if (kpi.currentVal <= kpi.targetVal) return 100;
  const span = base - kpi.targetVal;
  if (span <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round(((base - kpi.currentVal) / span) * 100)));
}

export function computeHealthBreakdown(input: {
  status: ProjectStatus;
  staleDays: number | null;
  openBlockers: ProjectBlocker[];
  hasLegacyBottleneck: boolean;
  legacyBottleneckDays: number;
  evaluatorDone: number;
  evaluatorTotal: number;
  kpiAvgPct: number | null;
  hasOwner: boolean;
  hasGoalOrSummary: boolean;
  hasEvidenceOrMetrics: boolean;
}): HealthBreakdown {
  if (input.status === 'killed' || input.status === 'archived') {
    return {
      score: 0,
      grade: 'watch',
      cadence: 0,
      progress: 0,
      blockers: 0,
      clarity: 0,
      reasons: [input.status === 'killed' ? '项目已终止' : '项目已归档'],
    };
  }

  const reasons: string[] = [];

  // 1. Cadence (0–30)
  let cadence: number;
  if (input.staleDays === null) {
    cadence = 8;
    reasons.push('尚未有进展推送记录');
  } else if (input.staleDays <= 3) {
    cadence = 30;
  } else if (input.staleDays <= 7) {
    cadence = 24;
  } else if (input.staleDays <= 14) {
    cadence = 15;
    reasons.push(`已有 ${input.staleDays} 天未推进`);
  } else if (input.staleDays <= 30) {
    cadence = 6;
    reasons.push(`停滞 ${input.staleDays} 天，需核对是否继续`);
  } else {
    cadence = 0;
    reasons.push(`长期停滞 (${input.staleDays} 天)`);
  }

  // 2. Progress (0–30)
  const evalPct = input.evaluatorTotal > 0 ? Math.round((input.evaluatorDone / input.evaluatorTotal) * 100) : null;
  let progressPct: number | null = null;
  if (evalPct !== null && input.kpiAvgPct !== null) {
    progressPct = Math.round((evalPct + input.kpiAvgPct) / 2);
  } else if (input.kpiAvgPct !== null) {
    progressPct = input.kpiAvgPct;
  } else if (evalPct !== null) {
    progressPct = evalPct;
  }
  const progress = progressPct !== null ? Math.round((progressPct / 100) * 30) : 18;
  if (progressPct === null) {
    reasons.push('尚未配置量化 KPI 或验收标准');
  } else if (progressPct < 30) {
    reasons.push(`指标/验收达成度偏低 (${progressPct}%)`);
  }

  // 3. Blockers (0–25)
  let blockers = 25;
  for (const b of input.openBlockers) {
    if (b.severity === 'p0') blockers -= 12;
    else if (b.severity === 'p1') blockers -= 7;
    else blockers -= 3;
    if (b.ageDays >= 5) blockers -= 3;
  }
  if (input.hasLegacyBottleneck && input.openBlockers.length === 0) {
    blockers -= input.legacyBottleneckDays >= 3 ? 10 : 6;
  }
  blockers = Math.max(0, blockers);
  const totalActiveBlockers = input.openBlockers.length + (input.hasLegacyBottleneck && input.openBlockers.length === 0 ? 1 : 0);
  if (totalActiveBlockers > 0) {
    reasons.push(`存在 ${totalActiveBlockers} 个未解决瓶颈`);
  }

  // 4. Clarity (0–15)
  let clarity = 0;
  if (input.hasOwner) clarity += 5;
  else reasons.push('缺少明确负责人');
  if (input.hasGoalOrSummary) clarity += 5;
  else reasons.push('缺少目标或进展摘要');
  if (input.hasEvidenceOrMetrics) clarity += 5;
  else reasons.push('缺少关联文档/证据支撑');

  let score = cadence + progress + blockers + clarity;
  if (input.status === 'red') {
    score = Math.min(score, 42);
    reasons.unshift('项目手动标记为高危 (Red)');
  } else if (input.status === 'yellow') {
    score = Math.min(score, 68);
    reasons.unshift('项目手动标记为有风险 (Yellow)');
  }

  let grade: HealthGrade = 'healthy';
  if (score < 45) grade = 'critical';
  else if (score < 65) grade = 'risk';
  else if (score < 80) grade = 'watch';

  return { score, grade, cadence, progress, blockers, clarity, reasons: reasons.slice(0, 4) };
}

function normalizeIdentity(val: string | null | undefined): string {
  return (val || '').trim().toLowerCase();
}

function identityMatches(userEmail: string, candidate: string | null | undefined): boolean {
  if (samePerson(userEmail, candidate)) return true;
  const u = normalizeIdentity(userEmail);
  const c = normalizeIdentity(candidate);
  if (!u || !c) return false;
  if (u === c) return true;
  const local = u.split('@')[0];
  if (local && (c === local || c.startsWith(`${local}@`))) return true;
  return false;
}

interface RawMilestoneRow {
  slug: string;
  name: string;
  timeframe: string | null;
  summary: string | null;
  charter_url: string | null;
  inventory_path: string | null;
  status: 'active' | 'completed' | 'archived';
  goals_json: string;
  order_num: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

interface RawWorkstreamRow {
  id: string;
  milestone_slug: string;
  slug: string;
  name: string;
  lead_email: string | null;
  order_num: number;
}

interface RawMetaRow {
  project_slug: string;
  milestone_slug: string | null;
  workstream_id: string | null;
  stage: ProjectStage;
  priority: ProjectPriority;
  optional: number;
  gitlab_url: string | null;
  data_path: string | null;
  doc_path: string | null;
  description: string | null;
  latest_progress: string | null;
  registered: number;
  summary: string | null;
  status_text: string | null;
  next_step: string | null;
  owners_json: string;
  inventory_date: string | null;
  updated_by: string | null;
  updated_at: string | null;
  display_name: string | null;
}

interface RawKpiRow {
  id: string;
  project_slug: string | null;
  milestone_slug: string | null;
  name: string;
  unit: string;
  baseline_val: number | null;
  current_val: number | null;
  target_val: number | null;
  direction: KpiDirection;
  evidence_path: string | null;
  note: string | null;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

interface RawBlockerRow {
  id: string;
  project_slug: string;
  title: string;
  severity: BlockerSeverity;
  owner_email: string | null;
  status: BlockerStatus;
  opened_by: string;
  opened_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
}

interface RawDependencyRow {
  id: string;
  from_project: string;
  to_project: string;
  dep_type: DependencyType;
  note: string | null;
  created_by: string;
  created_at: string;
}

interface RawLinkRow {
  id: string;
  project_slug: string;
  kind: ProjectLinkKind;
  ref: string;
  title: string;
  role: ProjectLinkRole;
  pinned: number;
  created_by: string;
  created_at: string;
}

interface RawCommentRow {
  id: string;
  project_slug: string;
  author: string;
  body: string;
  mentions_json: string;
  created_at: string;
}

export class ProjectManagementStore {
  private db: Database.Database;
  private t5t: T5tStore;
  private memory: MemoryStore;
  private agents: AgentStore;
  private logger: Logger;
  private projectsCache: {
    key: string;
    signature: string;
    expiresAt: number;
    data: PmProjectSummary[];
  } | null = null;

  constructor(
    db: Database.Database,
    t5t: T5tStore,
    memory: MemoryStore,
    agents: AgentStore,
    logger: Logger,
    opts?: { seedDefaultMilestone?: boolean },
  ) {
    this.db = db;
    this.t5t = t5t;
    this.memory = memory;
    this.agents = agents;
    this.logger = logger;
    this.initSchema();
    if (opts?.seedDefaultMilestone !== false) {
      this.seedDefaultMilestoneIfEmpty();
    }
  }

  private currentProjectionSignature(): string {
    try {
      const row = this.db
        .prepare(
          `SELECT
             (SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') FROM documents) AS d,
             (SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') FROM pm_project_meta) AS pm,
             (SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') FROM pm_kpis) AS k,
             (SELECT COUNT(*) || ':' || COALESCE(MAX(opened_at), '') || ':' || COALESCE(MAX(resolved_at), '') FROM pm_blockers) AS b,
             (SELECT COUNT(*) || ':' || COALESCE(MAX(created_at), '') FROM pm_links) AS l,
             (SELECT COUNT(*) || ':' || COALESCE(MAX(updated_at), '') FROM pm_workstreams) AS w`,
        )
        .get() as { d: string; pm: string; k: string; b: string; l: string; w: string };
      return `${row.d}|${row.pm}|${row.k}|${row.b}|${row.l}|${row.w}`;
    } catch {
      return String(Date.now());
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS pm_milestones (
        slug           TEXT PRIMARY KEY,
        name           TEXT NOT NULL,
        timeframe      TEXT,
        summary        TEXT,
        charter_url    TEXT,
        inventory_path TEXT,
        status         TEXT NOT NULL DEFAULT 'active',
        goals_json     TEXT NOT NULL DEFAULT '[]',
        order_num      INTEGER NOT NULL DEFAULT 0,
        created_by     TEXT NOT NULL,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pm_workstreams (
        id             TEXT PRIMARY KEY,
        milestone_slug TEXT NOT NULL,
        slug           TEXT NOT NULL,
        name           TEXT NOT NULL,
        lead_email     TEXT,
        order_num      INTEGER NOT NULL DEFAULT 0,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL,
        UNIQUE(milestone_slug, slug)
      );

      CREATE TABLE IF NOT EXISTS pm_project_meta (
        project_slug   TEXT PRIMARY KEY,
        display_name   TEXT,
        milestone_slug TEXT,
        workstream_id  TEXT,
        stage          TEXT NOT NULL DEFAULT 'active',
        priority       TEXT NOT NULL DEFAULT 'p1',
        optional       INTEGER NOT NULL DEFAULT 0,
        summary        TEXT,
        status_text    TEXT,
        next_step      TEXT,
        owners_json    TEXT NOT NULL DEFAULT '[]',
        inventory_date TEXT,
        updated_by     TEXT,
        updated_at     TEXT
      );

      CREATE TABLE IF NOT EXISTS pm_kpis (
        id             TEXT PRIMARY KEY,
        project_slug   TEXT,
        milestone_slug TEXT,
        name           TEXT NOT NULL,
        unit           TEXT NOT NULL DEFAULT '',
        baseline_val   REAL,
        current_val    REAL,
        target_val     REAL,
        direction      TEXT NOT NULL DEFAULT 'higher_is_better',
        evidence_path  TEXT,
        note           TEXT,
        updated_by     TEXT NOT NULL,
        created_at     TEXT NOT NULL,
        updated_at     TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS pm_kpis_project_idx ON pm_kpis(project_slug);
      CREATE INDEX IF NOT EXISTS pm_kpis_milestone_idx ON pm_kpis(milestone_slug);

      CREATE TABLE IF NOT EXISTS pm_kpi_history (
        id          TEXT PRIMARY KEY,
        kpi_id      TEXT NOT NULL,
        value       REAL NOT NULL,
        note        TEXT,
        recorded_by TEXT NOT NULL,
        recorded_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS pm_kpi_history_kpi_idx ON pm_kpi_history(kpi_id, recorded_at ASC);

      CREATE TABLE IF NOT EXISTS pm_blockers (
        id           TEXT PRIMARY KEY,
        project_slug TEXT NOT NULL,
        title        TEXT NOT NULL,
        severity     TEXT NOT NULL DEFAULT 'p1',
        owner_email  TEXT,
        status       TEXT NOT NULL DEFAULT 'open',
        opened_by    TEXT NOT NULL,
        opened_at    TEXT NOT NULL,
        resolved_at  TEXT,
        resolved_by  TEXT
      );
      CREATE INDEX IF NOT EXISTS pm_blockers_project_idx ON pm_blockers(project_slug, status);

      CREATE TABLE IF NOT EXISTS pm_dependencies (
        id           TEXT PRIMARY KEY,
        from_project TEXT NOT NULL,
        to_project   TEXT NOT NULL,
        dep_type     TEXT NOT NULL DEFAULT 'blocks',
        note         TEXT,
        created_by   TEXT NOT NULL,
        created_at   TEXT NOT NULL,
        UNIQUE(from_project, to_project, dep_type)
      );

      CREATE TABLE IF NOT EXISTS pm_links (
        id           TEXT PRIMARY KEY,
        project_slug TEXT NOT NULL,
        kind         TEXT NOT NULL,
        ref          TEXT NOT NULL,
        title        TEXT NOT NULL,
        role         TEXT NOT NULL DEFAULT 'report',
        pinned       INTEGER NOT NULL DEFAULT 1,
        created_by   TEXT NOT NULL,
        created_at   TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS pm_links_project_idx ON pm_links(project_slug);

      CREATE TABLE IF NOT EXISTS pm_comments (
        id            TEXT PRIMARY KEY,
        project_slug  TEXT NOT NULL,
        author        TEXT NOT NULL,
        body          TEXT NOT NULL,
        mentions_json TEXT NOT NULL DEFAULT '[]',
        created_at    TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS pm_comments_project_idx ON pm_comments(project_slug, created_at ASC);
    `);

    // Idempotent column migrations for core project registration fields
    const metaCols = this.db.prepare('PRAGMA table_info(pm_project_meta)').all() as Array<{ name: string }>;
    const ensureCol = (name: string, ddl: string) => {
      if (!metaCols.some((c) => c.name === name)) {
        this.db.exec(`ALTER TABLE pm_project_meta ADD COLUMN ${ddl}`);
      }
    };
    ensureCol('gitlab_url', 'gitlab_url TEXT');
    ensureCol('data_path', 'data_path TEXT');
    ensureCol('doc_path', 'doc_path TEXT');
    ensureCol('description', 'description TEXT');
    ensureCol('latest_progress', 'latest_progress TEXT');
    ensureCol('registered', 'registered INTEGER NOT NULL DEFAULT 0');

    // Idempotent workstream migrations: System0 -> WBC, Model -> VLM, add Hardware
    const now = nowISO();
    const hasWbcWs = this.db.prepare("SELECT id FROM pm_workstreams WHERE lower(slug) = 'wbc' LIMIT 1").get();
    if (!hasWbcWs) {
      this.db
        .prepare("UPDATE pm_workstreams SET slug = 'wbc', name = 'WBC', updated_at = ? WHERE lower(slug) = 'system0' OR lower(name) = 'system0'")
        .run(now);
    } else {
      this.db
        .prepare("UPDATE pm_workstreams SET name = 'WBC', updated_at = ? WHERE lower(slug) = 'wbc' AND name != 'WBC'")
        .run(now);
    }

    const hasVlmWs = this.db.prepare("SELECT id FROM pm_workstreams WHERE lower(slug) = 'vlm' LIMIT 1").get();
    if (!hasVlmWs) {
      this.db
        .prepare("UPDATE pm_workstreams SET slug = 'vlm', name = 'VLM', updated_at = ? WHERE lower(slug) = 'model' OR lower(name) = 'model'")
        .run(now);
    } else {
      this.db
        .prepare("UPDATE pm_workstreams SET name = 'VLM', updated_at = ? WHERE lower(slug) = 'vlm' AND name != 'VLM'")
        .run(now);
    }

    const hasMilestone1 = this.db.prepare("SELECT slug FROM pm_milestones WHERE slug = 'milestone-1'").get();
    if (hasMilestone1) {
      const hasHardwareWs = this.db
        .prepare("SELECT id FROM pm_workstreams WHERE milestone_slug = 'milestone-1' AND lower(slug) = 'hardware' LIMIT 1")
        .get();
      if (!hasHardwareWs) {
        this.db
          .prepare(
            `INSERT INTO pm_workstreams (id, milestone_slug, slug, name, lead_email, order_num, created_at, updated_at)
             VALUES ('ws-milestone-1-hardware', 'milestone-1', 'hardware', 'Hardware', NULL, 3, ?, ?)`,
          )
          .run(now, now);
      }
      // Keep canonical ordering: Data(0), VLM(1), WBC(2), Hardware(3), Infra(4), Benchmark(5)
      const orderMap: Array<[string, number]> = [
        ['data', 0],
        ['vlm', 1],
        ['wbc', 2],
        ['hardware', 3],
        ['infra', 4],
        ['benchmark', 5],
      ];
      for (const [slugKey, ord] of orderMap) {
        this.db
          .prepare("UPDATE pm_workstreams SET order_num = ? WHERE milestone_slug = 'milestone-1' AND lower(slug) = ?")
          .run(ord, slugKey);
      }
      this.db
        .prepare(
          `UPDATE pm_milestones
           SET summary = '完成 Data、VLM、WBC、Hardware、Infra 与 Benchmark 六条主线的关键能力交付。', updated_at = ?
           WHERE slug = 'milestone-1' AND (summary LIKE '%System0%' OR summary LIKE '%Model%' OR summary LIKE '%五条主线%')`,
        )
        .run(now);
    }
  }

  private seedDefaultMilestoneIfEmpty(): void {
    // Personal Edition does not auto-seed company-specific milestones or projects.
    return;
  }

  // ---- internal helpers ----

  private mapKpi(row: RawKpiRow): ProjectKpi {
    return {
      id: row.id,
      projectSlug: row.project_slug,
      milestoneSlug: row.milestone_slug,
      name: row.name,
      unit: row.unit,
      baselineVal: row.baseline_val,
      currentVal: row.current_val,
      targetVal: row.target_val,
      direction: row.direction,
      attainmentPct: computeKpiAttainment({
        baselineVal: row.baseline_val,
        currentVal: row.current_val,
        targetVal: row.target_val,
        direction: row.direction,
      }),
      evidencePath: row.evidence_path,
      note: row.note,
      updatedBy: row.updated_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapBlocker(row: RawBlockerRow, nowMs: number): ProjectBlocker {
    const endMs = row.resolved_at ? Date.parse(row.resolved_at) : nowMs;
    return {
      id: row.id,
      projectSlug: row.project_slug,
      title: row.title,
      severity: row.severity,
      ownerEmail: row.owner_email,
      status: row.status,
      openedBy: row.opened_by,
      openedAt: row.opened_at,
      resolvedAt: row.resolved_at,
      resolvedBy: row.resolved_by,
      ageDays: daysBetween(row.opened_at, Number.isFinite(endMs) ? endMs : nowMs),
    };
  }

  private mapDependency(row: RawDependencyRow): ProjectDependency {
    return {
      id: row.id,
      fromProject: row.from_project,
      toProject: row.to_project,
      depType: row.dep_type,
      note: row.note,
      createdBy: row.created_by,
      createdAt: row.created_at,
    };
  }

  private enrichLinks(rows: RawLinkRow[], cred: Credential): ProjectLink[] {
    const docPaths = rows.filter((r) => r.kind === 'memory_doc').map((r) => r.ref);
    const metaByPath = new Map<string, { title: string; updatedAt: string }>();
    for (const p of new Set(docPaths)) {
      try {
        const doc = this.memory.getDocument(p, cred);
        if (doc) metaByPath.set(p, { title: doc.title, updatedAt: doc.updated_at });
      } catch {
        // ignore ACL or missing path
      }
    }
    return rows.map((r) => {
      const live = r.kind === 'memory_doc' ? metaByPath.get(r.ref) : undefined;
      return {
        id: r.id,
        projectSlug: r.project_slug,
        kind: r.kind,
        ref: r.ref,
        title: live?.title || r.title,
        role: r.role,
        pinned: r.pinned === 1,
        createdBy: r.created_by,
        createdAt: r.created_at,
        docUpdatedAt: live?.updatedAt ?? null,
        docTitle: live?.title ?? null,
      };
    });
  }

  private mapMeta(row: RawMetaRow): PmProjectMeta & { displayName: string | null } {
    return {
      projectSlug: row.project_slug,
      displayName: row.display_name,
      milestoneSlug: row.milestone_slug,
      workstreamId: row.workstream_id,
      stage: row.stage,
      priority: row.priority,
      optional: row.optional === 1,
      gitlabUrl: row.gitlab_url ?? null,
      dataPath: row.data_path ?? null,
      docPath: row.doc_path ?? null,
      description: row.description ?? null,
      latestProgress: row.latest_progress ?? null,
      registered: row.registered === 1,
      summary: row.summary,
      statusText: row.status_text,
      nextStep: row.next_step,
      owners: parseJsonArray(row.owners_json),
      inventoryDate: row.inventory_date,
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    };
  }

  // ---- unified project projection ----

  listProjects(cred: Credential, opts?: { activeOnly?: boolean }): PmProjectSummary[] {
    const nowMs = Date.now();
    const cacheKey = `${cred.role}:${cred.readableNamespaces.join(',')}`;
    const signature = this.currentProjectionSignature();
    let all: PmProjectSummary[];

    if (
      this.projectsCache &&
      this.projectsCache.key === cacheKey &&
      this.projectsCache.signature === signature &&
      this.projectsCache.expiresAt > nowMs
    ) {
      all = this.projectsCache.data;
    } else {
      all = this.computeProjectsList(cred, nowMs);
      this.projectsCache = {
        key: cacheKey,
        signature,
        expiresAt: nowMs + 10_000,
        data: all,
      };
    }

    if (opts?.activeOnly) {
      return all.filter((p) => p.status !== 'archived' && p.status !== 'killed');
    }
    return all;
  }

  /**
   * Single-round-trip bootstrap payload for the home Project Constellation view.
   * Computes the project projection once and returns only active projects alongside
   * milestone summaries and the primary milestone's workstream tree.
   */
  getHomeConstellation(cred: Credential): {
    projects: PmProjectSummary[];
    milestones: PmMilestoneSummary[];
    activeMilestone: PmMilestoneDetail | null;
  } {
    const activeProjects = this.listProjects(cred, { activeOnly: true });
    const milestones = this.listMilestones(cred);
    const firstSlug = milestones[0]?.slug ?? null;
    const activeMilestone = firstSlug ? this.getMilestoneDetail(firstSlug, cred) : null;
    return {
      projects: activeProjects,
      milestones,
      activeMilestone,
    };
  }

  private computeProjectsList(cred: Credential, nowMs: number): PmProjectSummary[] {
    const t5tProjects = this.t5t.listProjects();
    const t5tBySlug = new Map<string, ProjectSummary>(t5tProjects.map((p) => [p.slug, p]));

    const metaRows = this.db.prepare('SELECT * FROM pm_project_meta').all() as RawMetaRow[];
    const metaBySlug = new Map(metaRows.map((r) => [r.project_slug, this.mapMeta(r)]));

    const wsRows = this.db.prepare('SELECT * FROM pm_workstreams').all() as RawWorkstreamRow[];
    const wsNameById = new Map(wsRows.map((w) => [w.id, w.name]));

    const kpiRows = this.db
      .prepare('SELECT * FROM pm_kpis WHERE project_slug IS NOT NULL ORDER BY created_at ASC')
      .all() as RawKpiRow[];
    const kpisBySlug = new Map<string, ProjectKpi[]>();
    for (const row of kpiRows) {
      if (!row.project_slug) continue;
      const list = kpisBySlug.get(row.project_slug) ?? [];
      list.push(this.mapKpi(row));
      kpisBySlug.set(row.project_slug, list);
    }

    const blockerRows = this.db
      .prepare('SELECT * FROM pm_blockers ORDER BY CASE severity WHEN \'p0\' THEN 0 WHEN \'p1\' THEN 1 ELSE 2 END, opened_at ASC')
      .all() as RawBlockerRow[];
    const blockersBySlug = new Map<string, ProjectBlocker[]>();
    for (const row of blockerRows) {
      const list = blockersBySlug.get(row.project_slug) ?? [];
      list.push(this.mapBlocker(row, nowMs));
      blockersBySlug.set(row.project_slug, list);
    }

    const pinnedLinkRows = this.db
      .prepare('SELECT * FROM pm_links WHERE pinned = 1 ORDER BY created_at DESC')
      .all() as RawLinkRow[];
    const enrichedPinnedLinks = this.enrichLinks(pinnedLinkRows, cred);
    const linksBySlug = new Map<string, ProjectLink[]>();
    for (const link of enrichedPinnedLinks) {
      const list = linksBySlug.get(link.projectSlug) ?? [];
      list.push(link);
      linksBySlug.set(link.projectSlug, list);
    }

    const allSlugs = new Set<string>([...t5tBySlug.keys(), ...metaBySlug.keys()]);
    const result: PmProjectSummary[] = [];

    for (const slug of allSlugs) {
      const t5t = t5tBySlug.get(slug);
      const meta = metaBySlug.get(slug);
      const status: ProjectStatus =
        meta?.stage === 'archived'
          ? 'archived'
          : meta?.stage === 'killed'
            ? 'killed'
            : t5t?.status ?? 'unknown';
      const stage: ProjectStage =
        status === 'killed' ? 'killed' : status === 'archived' ? 'archived' : meta?.stage ?? 'active';
      const owners =
        meta?.owners && meta.owners.length > 0
          ? meta.owners
          : t5t?.leaderEmail
            ? [t5t.leaderEmail]
            : [];
      const leaderEmail = t5t?.leaderEmail ?? owners[0] ?? null;
      const blockers = blockersBySlug.get(slug) ?? [];
      const openBlockers = blockers.filter((b) => b.status === 'open');
      const kpis = kpisBySlug.get(slug) ?? [];
      const scoredKpis = kpis.map((k) => k.attainmentPct).filter((v): v is number => v !== null);
      const kpiAvgPct =
        scoredKpis.length > 0 ? Math.round(scoredKpis.reduce((a, b) => a + b, 0) / scoredKpis.length) : null;
      const evaluators = t5t?.evaluators ?? [];
      const evaluatorDone = evaluators.filter((e) => e.met).length;
      const evaluatorTotal = evaluators.length;
      const pinnedLinks = linksBySlug.get(slug) ?? [];
      const latestLinkUpdate = pinnedLinks.map((l) => l.docUpdatedAt).filter(Boolean).sort().at(-1) ?? null;
      const effectivePush = t5t?.lastPush ?? latestLinkUpdate ?? meta?.updatedAt ?? null;
      const staleDays = effectivePush ? daysBetween(effectivePush, nowMs) : null;
      const isInactive = status === 'killed' || status === 'archived';
      const isStale = !isInactive && (staleDays === null || staleDays >= STALE_DAYS);
      const legacyBn = t5t?.bottleneck ?? null;
      const legacyBnDays = legacyBn ? daysBetween(legacyBn.createdAt, nowMs) : 0;

      const hasGoalOrSummary = Boolean(t5t?.goal || meta?.description || meta?.summary || meta?.statusText);
      const hasEvidenceOrMetrics =
        Boolean(meta?.gitlabUrl || meta?.dataPath || meta?.docPath) ||
        pinnedLinks.length > 0 ||
        kpis.length > 0 ||
        evaluatorTotal > 0;

      const health = computeHealthBreakdown({
        status,
        staleDays,
        openBlockers,
        hasLegacyBottleneck: Boolean(legacyBn),
        legacyBottleneckDays: legacyBnDays,
        evaluatorDone,
        evaluatorTotal,
        kpiAvgPct,
        hasOwner: owners.length > 0 || Boolean(leaderEmail),
        hasGoalOrSummary,
        hasEvidenceOrMetrics,
      });

      const openBlockersCount = openBlockers.length + (legacyBn && openBlockers.length === 0 ? 1 : 0);

      result.push({
        slug,
        name: t5t?.name || meta?.displayName || slug,
        status,
        stage,
        priority: meta?.priority ?? 'p1',
        optional: meta?.optional ?? false,
        leaderEmail,
        owners,
        collaborators: t5t?.collaborators ?? [],
        parentSlug: t5t?.parentSlug ?? null,
        order: t5t?.order ?? 0,
        milestoneSlug: meta?.milestoneSlug ?? null,
        workstreamId: meta?.workstreamId ?? null,
        workstreamName: meta?.workstreamId ? wsNameById.get(meta.workstreamId) ?? null : null,
        gitlabUrl: meta?.gitlabUrl ?? null,
        dataPath: meta?.dataPath ?? null,
        docPath: meta?.docPath ?? pinnedLinks[0]?.ref ?? null,
        description: meta?.description ?? meta?.summary ?? t5t?.goal ?? null,
        latestProgress: meta?.latestProgress ?? meta?.statusText ?? null,
        registered: meta?.registered ?? false,
        goal: t5t?.goal ?? null,
        statusText: meta?.statusText ?? null,
        summary: meta?.summary ?? null,
        nextStep: meta?.nextStep ?? null,
        inventoryDate: meta?.inventoryDate ?? null,
        killCriteria: t5t?.killCriteria ?? null,
        archiveReason: t5t?.archiveReason ?? null,
        lastPush: t5t?.lastPush ?? null,
        lastAuthor: t5t?.lastAuthor ?? null,
        staleDays,
        isStale,
        clickCount: t5t?.clickCount ?? 0,
        lastClickedAt: t5t?.lastClickedAt ?? null,
        legacyBottleneck: legacyBn,
        openBlockersCount,
        blockers,
        evaluators,
        evaluatorDone,
        evaluatorTotal,
        kpis,
        kpiAvgPct,
        pinnedLinks,
        health,
        hasT5tRecord: Boolean(t5t),
      });
    }

    // Active projects first, then by health risk/recency
    result.sort((a, b) => {
      const aInactive = a.status === 'killed' || a.status === 'archived';
      const bInactive = b.status === 'killed' || b.status === 'archived';
      if (aInactive !== bInactive) return aInactive ? 1 : -1;
      const aTime = a.lastPush ?? '';
      const bTime = b.lastPush ?? '';
      if (aTime !== bTime) return bTime.localeCompare(aTime);
      return a.name.localeCompare(b.name);
    });

    return result;
  }

  getProjectDetail(
    slug: string,
    cred: Credential,
    opts?: { entriesLimit?: number; entriesBefore?: string | null },
  ): PmProjectDetail | null {
    const all = this.listProjects(cred);
    const bySlug = new Map(all.map((p) => [p.slug, p]));
    const summary = bySlug.get(slug);
    if (!summary) return null;

    let entries: T5TEntry[] = [];
    let entriesTotal = 0;
    let nextEntriesCursor: string | null = null;
    let feedback: PmProjectDetail['feedback'] = [];
    let wipBoard: PmProjectDetail['wipBoard'] = [];
    let topFive: PmProjectDetail['topFive'] = [];

    if (summary.hasT5tRecord) {
      this.t5t.recordProjectClick(slug);
      const usage = this.t5t.getProjectUsage(slug);
      summary.clickCount = usage.clickCount;
      summary.lastClickedAt = usage.lastClickedAt;
      const limit = opts?.entriesLimit ?? 25;
      const page = this.t5t.listEntriesByProjectPage(slug, limit, opts?.entriesBefore);
      entries = page.entries;
      entriesTotal = page.total;
      nextEntriesCursor = page.nextCursor;
      feedback = this.t5t.listFeedbackForEntries(entries.map((e) => e.docId));
      wipBoard = this.t5t.computeWipBoard(slug);
      topFive = this.t5t.listTopFiveItems(slug);
    }

    const linkRows = this.db
      .prepare('SELECT * FROM pm_links WHERE project_slug = ? ORDER BY pinned DESC, created_at DESC')
      .all(slug) as RawLinkRow[];
    const links = this.enrichLinks(linkRows, cred);

    // Also include Memory docs matched by legacy t5t:<slug> tag or /users/*/t5t/<slug>/*
    try {
      const legacyDocs = this.memory.listDocuments({ project: slug, limit: 30 }, cred);
      const existingRefs = new Set(links.map((l) => l.ref));
      for (const doc of legacyDocs) {
        if (existingRefs.has(doc.path)) continue;
        links.push({
          id: `auto-doc-${doc.id}`,
          projectSlug: slug,
          kind: 'memory_doc',
          ref: doc.path,
          title: doc.title,
          role: 'report',
          pinned: false,
          createdBy: doc.created_by,
          createdAt: doc.created_at,
          docUpdatedAt: doc.updated_at,
          docTitle: doc.title,
        });
      }
    } catch {
      // ignore
    }

    const commentRows = this.db
      .prepare('SELECT * FROM pm_comments WHERE project_slug = ? ORDER BY created_at ASC')
      .all(slug) as RawCommentRow[];
    const comments: ProjectComment[] = commentRows.map((c) => ({
      id: c.id,
      projectSlug: c.project_slug,
      author: c.author,
      body: c.body,
      mentions: parseJsonArray(c.mentions_json),
      createdAt: c.created_at,
    }));

    const upstreamRows = this.db
      .prepare('SELECT * FROM pm_dependencies WHERE to_project = ? ORDER BY created_at ASC')
      .all(slug) as RawDependencyRow[];
    const downstreamRows = this.db
      .prepare('SELECT * FROM pm_dependencies WHERE from_project = ? ORDER BY created_at ASC')
      .all(slug) as RawDependencyRow[];

    const upstream = upstreamRows.map((r) => {
      const target = bySlug.get(r.from_project);
      return {
        ...this.mapDependency(r),
        targetName: target?.name ?? r.from_project,
        targetStatus: target?.status ?? ('unknown' as ProjectStatus),
        targetHealth: target?.health.score ?? 50,
      };
    });
    const downstream = downstreamRows.map((r) => {
      const target = bySlug.get(r.to_project);
      return {
        ...this.mapDependency(r),
        targetName: target?.name ?? r.to_project,
        targetStatus: target?.status ?? ('unknown' as ProjectStatus),
        targetHealth: target?.health.score ?? 50,
      };
    });

    const kpiHistory: Record<string, ProjectKpiHistoryPoint[]> = {};
    for (const kpi of summary.kpis) {
      const hRows = this.db
        .prepare('SELECT * FROM pm_kpi_history WHERE kpi_id = ? ORDER BY recorded_at ASC')
        .all(kpi.id) as Array<{
        id: string;
        kpi_id: string;
        value: number;
        note: string | null;
        recorded_by: string;
        recorded_at: string;
      }>;
      kpiHistory[kpi.id] = hRows.map((h) => ({
        id: h.id,
        kpiId: h.kpi_id,
        value: h.value,
        note: h.note,
        recordedBy: h.recorded_by,
        recordedAt: h.recorded_at,
      }));
    }

    const children = all.filter((p) => p.parentSlug === slug);

    return {
      project: summary,
      entries,
      entriesTotal,
      nextEntriesCursor,
      feedback,
      comments,
      wipBoard,
      topFive,
      links,
      dependencies: { upstream, downstream },
      kpiHistory,
      children,
    };
  }

  upsertProjectMeta(
    slug: string,
    input: {
      name?: string;
      status?: ProjectStatus;
      leaderEmail?: string | null;
      parentSlug?: string | null;
      killCriteria?: string | null;
      archiveReason?: string | null;
      milestoneSlug?: string | null;
      workstreamId?: string | null;
      workstreamSlug?: string | null;
      stage?: ProjectStage;
      priority?: ProjectPriority;
      optional?: boolean;
      gitlabUrl?: string | null;
      dataPath?: string | null;
      docPath?: string | null;
      description?: string | null;
      latestProgress?: string | null;
      registered?: boolean;
      summary?: string | null;
      statusText?: string | null;
      nextStep?: string | null;
      owners?: string[];
      inventoryDate?: string | null;
    },
    cred: Credential,
  ): PmProjectSummary {
    const cleanSlug = slug.trim();
    if (!cleanSlug) throw httpErr(400, 'slug_required');

    // Resolve workstreamId from workstreamSlug if supplied (with System0 -> WBC, Model -> VLM, HW -> Hardware aliases)
    let resolvedWorkstreamId = input.workstreamId;
    let resolvedMilestoneSlug = input.milestoneSlug;
    if (resolvedWorkstreamId === undefined && input.workstreamSlug) {
      const rawWs = input.workstreamSlug.trim().toLowerCase();
      const wsSlug =
        rawWs === 'system0' || rawWs === '运控'
          ? 'wbc'
          : rawWs === 'model' || rawWs === '模型'
            ? 'vlm'
            : rawWs === 'hw' || rawWs === '硬件'
              ? 'hardware'
              : rawWs;
      const wsRow = (
        resolvedMilestoneSlug
          ? this.db
              .prepare(
                'SELECT id, milestone_slug FROM pm_workstreams WHERE milestone_slug = ? AND (lower(slug) = ? OR lower(name) = ?)',
              )
              .get(resolvedMilestoneSlug, wsSlug, wsSlug)
          : this.db
              .prepare('SELECT id, milestone_slug FROM pm_workstreams WHERE lower(slug) = ? OR lower(name) = ? LIMIT 1')
              .get(wsSlug, wsSlug)
      ) as { id: string; milestone_slug: string } | undefined;
      if (wsRow) {
        resolvedWorkstreamId = wsRow.id;
        if (resolvedMilestoneSlug === undefined) resolvedMilestoneSlug = wsRow.milestone_slug;
      }
    }

    // Ensure underlying T5T project exists if status/name/leaderEmail/parentSlug/killCriteria updated or registering
    const existingT5t = this.t5t.getProject(cleanSlug);
    const existingMetaRow = this.db
      .prepare('SELECT * FROM pm_project_meta WHERE project_slug = ?')
      .get(cleanSlug) as RawMetaRow | undefined;

    if (
      input.registered ||
      input.name !== undefined ||
      input.status !== undefined ||
      input.leaderEmail !== undefined ||
      input.parentSlug !== undefined ||
      input.killCriteria !== undefined ||
      input.archiveReason !== undefined
    ) {
      if (existingT5t) {
        this.t5t.appendProjectMeta(
          {
            slug: cleanSlug,
            name: input.name,
            status: input.status ?? (input.registered ? 'green' : undefined),
            leaderEmail: input.leaderEmail,
            parentSlug: input.parentSlug,
            killCriteria: input.killCriteria,
            archiveReason: input.archiveReason,
          },
          cred,
          { bypassPortfolioRootGuard: true },
        );
      } else {
        this.t5t.appendProject(
          {
            slug: cleanSlug,
            name: input.name || existingMetaRow?.display_name || cleanSlug,
            status: input.status || 'green',
            leaderEmail: input.leaderEmail ?? cred.ownerName ?? cred.botName,
            parentSlug: input.parentSlug ?? null,
            killCriteria: input.killCriteria ?? null,
            archiveReason: input.archiveReason ?? null,
          },
          cred,
          { bypassPortfolioRootGuard: true },
        );
      }
    }

    const now = nowISO();
    const cur = existingMetaRow ? this.mapMeta(existingMetaRow) : null;
    const defaultOwners =
      cur?.owners && cur.owners.length > 0
        ? cur.owners
        : [cred.ownerName || cred.botName].filter(Boolean);
    const nextOwners = input.owners !== undefined ? input.owners : defaultOwners;
    const nextGitlab = input.gitlabUrl !== undefined ? input.gitlabUrl : cur?.gitlabUrl ?? null;
    const nextData = input.dataPath !== undefined ? input.dataPath : cur?.dataPath ?? null;
    const nextDoc = input.docPath !== undefined ? input.docPath : cur?.docPath ?? null;
    const nextDesc = input.description !== undefined ? input.description : cur?.description ?? null;
    const nextProgress = input.latestProgress !== undefined ? input.latestProgress : cur?.latestProgress ?? null;
    const nextRegistered = input.registered !== undefined ? (input.registered ? 1 : 0) : cur?.registered ? 1 : 0;

    this.db
      .prepare(
        `INSERT INTO pm_project_meta
         (project_slug, display_name, milestone_slug, workstream_id, stage, priority, optional,
          gitlab_url, data_path, doc_path, description, latest_progress, registered,
          summary, status_text, next_step, owners_json, inventory_date, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_slug) DO UPDATE SET
           display_name    = excluded.display_name,
           milestone_slug  = excluded.milestone_slug,
           workstream_id   = excluded.workstream_id,
           stage           = excluded.stage,
           priority        = excluded.priority,
           optional        = excluded.optional,
           gitlab_url      = excluded.gitlab_url,
           data_path       = excluded.data_path,
           doc_path        = excluded.doc_path,
           description     = excluded.description,
           latest_progress = excluded.latest_progress,
           registered      = excluded.registered,
           summary         = excluded.summary,
           status_text     = excluded.status_text,
           next_step       = excluded.next_step,
           owners_json     = excluded.owners_json,
           inventory_date  = excluded.inventory_date,
           updated_by      = excluded.updated_by,
           updated_at      = excluded.updated_at`,
      )
      .run(
        cleanSlug,
        input.name ?? cur?.displayName ?? existingT5t?.name ?? cleanSlug,
        resolvedMilestoneSlug !== undefined ? resolvedMilestoneSlug : cur?.milestoneSlug ?? null,
        resolvedWorkstreamId !== undefined ? resolvedWorkstreamId : cur?.workstreamId ?? null,
        input.stage ?? cur?.stage ?? 'active',
        input.priority ?? cur?.priority ?? 'p1',
        input.optional !== undefined ? (input.optional ? 1 : 0) : cur?.optional ? 1 : 0,
        nextGitlab,
        nextData,
        nextDoc,
        nextDesc,
        nextProgress,
        nextRegistered,
        input.summary !== undefined ? input.summary : nextDesc ?? cur?.summary ?? null,
        input.statusText !== undefined ? input.statusText : nextProgress ?? cur?.statusText ?? null,
        input.nextStep !== undefined ? input.nextStep : cur?.nextStep ?? null,
        JSON.stringify(nextOwners),
        input.inventoryDate !== undefined ? input.inventoryDate : cur?.inventoryDate ?? null,
        cred.botName,
        now,
      );

    // Sync description to T5T goal if provided
    if (input.description && input.description.trim()) {
      try {
        this.t5t.appendGoal({ project: cleanSlug, text: input.description.trim() }, cred);
      } catch {
        // ignore
      }
    }

    // Sync docPath into pinned pm_links so it appears automatically in linked docs
    if (input.docPath && input.docPath.trim()) {
      const ref = input.docPath.trim();
      const existsLink = this.db
        .prepare('SELECT id FROM pm_links WHERE project_slug = ? AND ref = ?')
        .get(cleanSlug, ref);
      if (!existsLink) {
        const kind: ProjectLinkKind = ref.startsWith('/')
          ? 'memory_doc'
          : ref.includes('feishu.cn') || ref.includes('larkoffice.com')
            ? 'feishu_wiki'
            : 'other';
        this.createLink(cleanSlug, { kind, ref, title: '项目核心文档', role: 'spec', pinned: true }, cred);
      }
    }

    return this.listProjects(cred).find((p) => p.slug === cleanSlug)!;
  }

  pushProjectProgress(slug: string, items: string[], cred: Credential): { project: PmProjectSummary; entry: T5TEntry } {
    const cleanSlug = slug.trim();
    if (!cleanSlug) throw httpErr(400, 'slug_required');
    const cleanItems = items.map((s) => s.trim()).filter(Boolean);
    if (cleanItems.length === 0) throw httpErr(400, 'progress_items_required');

    const existingT5t = this.t5t.getProject(cleanSlug);
    if (!existingT5t) {
      const metaRow = this.db
        .prepare('SELECT display_name FROM pm_project_meta WHERE project_slug = ?')
        .get(cleanSlug) as { display_name: string | null } | undefined;
      this.t5t.appendProject(
        { slug: cleanSlug, name: metaRow?.display_name || cleanSlug, status: 'green', leaderEmail: cred.ownerName || cred.botName },
        cred,
        { bypassPortfolioRootGuard: true },
      );
    }

    const entry = this.t5t.appendEntry({ project: cleanSlug, items: cleanItems }, cred);
    const latestText = cleanItems.join('；');
    const project = this.upsertProjectMeta(
      cleanSlug,
      { latestProgress: latestText, statusText: latestText },
      cred,
    );
    return { project, entry };
  }

  archiveProject(slug: string, reason: string, cred: Credential): PmProjectSummary {
    const cleanSlug = slug.trim();
    const cleanReason = reason.trim() || 'archived by user';
    const existingT5t = this.t5t.getProject(cleanSlug);
    let rootProtected = false;
    if (existingT5t) {
      try {
        this.t5t.appendProjectMeta(
          { slug: cleanSlug, status: 'archived', archiveReason: cleanReason },
          cred,
          { bypassPortfolioRootGuard: true },
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg === 'portfolio_root_protected') {
          rootProtected = true;
        } else {
          throw err;
        }
      }
    }
    return this.upsertProjectMeta(
      cleanSlug,
      rootProtected ? { stage: 'archived' } : { stage: 'archived', status: 'archived', archiveReason: cleanReason },
      cred,
    );
  }

  /**
   * Admin reset: archive all existing legacy/unregistered projects in topological
   * leaf-first order so children are archived before parents. Preserves full
   * append-only history and keeps Milestone-1 workstreams ready for fresh registration.
   */
  archiveAllLegacyProjects(reason: string, cred: Credential): { archived: string[]; skipped: string[] } {
    if (cred.role !== 'admin') throw httpErr(403, 'admin_required');
    const cleanReason = reason.trim() || 'archived for fresh project registration';
    const archived: string[] = [];
    const skipped: string[] = [];
    const pmArchivedRootSlugs = new Set<string>();

    // 1. Archive active T5T projects leaf-first (up to 6 passes for nested trees)
    for (let pass = 0; pass < 6; pass++) {
      const current = this.t5t
        .listProjects()
        .filter((p) => p.status !== 'archived' && p.status !== 'killed' && !pmArchivedRootSlugs.has(p.slug));
      if (current.length === 0) break;
      const parents = new Set(current.map((p) => p.parentSlug).filter(Boolean));
      const leaves = current.filter((p) => !parents.has(p.slug));
      if (leaves.length === 0) break;
      let progressed = false;
      for (const leaf of leaves) {
        const metaRow = this.db
          .prepare('SELECT registered, stage FROM pm_project_meta WHERE project_slug = ?')
          .get(leaf.slug) as { registered: number; stage: string } | undefined;
        if (metaRow?.registered === 1) {
          if (!skipped.includes(leaf.slug)) skipped.push(leaf.slug);
          continue;
        }
        if (metaRow?.stage === 'archived') {
          pmArchivedRootSlugs.add(leaf.slug);
          continue;
        }
        try {
          this.t5t.appendProjectMeta({ slug: leaf.slug, status: 'archived', archiveReason: cleanReason }, cred);
          archived.push(leaf.slug);
          progressed = true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg === 'portfolio_root_protected') {
            this.upsertProjectMeta(leaf.slug, { stage: 'archived' }, cred);
            pmArchivedRootSlugs.add(leaf.slug);
            archived.push(leaf.slug);
            progressed = true;
          } else if (!skipped.includes(leaf.slug)) {
            skipped.push(leaf.slug);
          }
        }
      }
      if (!progressed) break;
    }

    // 2. Remove unregistered seed-only pm_project_meta rows & their seed links/dependencies
    //    (keep stage='archived' override rows such as protected portfolio roots)
    const unregisteredRows = this.db
      .prepare("SELECT project_slug FROM pm_project_meta WHERE registered = 0 AND stage != 'archived'")
      .all() as Array<{ project_slug: string }>;
    for (const row of unregisteredRows) {
      this.db.prepare('DELETE FROM pm_links WHERE project_slug = ? AND created_by = ?').run(row.project_slug, 'system-seed');
      this.db
        .prepare("DELETE FROM pm_project_meta WHERE project_slug = ? AND registered = 0 AND stage != 'archived'")
        .run(row.project_slug);
      if (!archived.includes(row.project_slug)) archived.push(row.project_slug);
    }
    this.db.prepare('DELETE FROM pm_dependencies WHERE created_by = ?').run('system-seed');

    return { archived, skipped };
  }

  // ---- milestones & workstreams ----

  listMilestones(cred: Credential): PmMilestoneSummary[] {
    const rows = this.db
      .prepare('SELECT * FROM pm_milestones ORDER BY order_num ASC, created_at ASC')
      .all() as RawMilestoneRow[];
    const allProjects = this.listProjects(cred);
    const kpiRows = this.db
      .prepare('SELECT * FROM pm_kpis WHERE milestone_slug IS NOT NULL ORDER BY created_at ASC')
      .all() as RawKpiRow[];

    return rows.map((m) => {
      const mProjects = allProjects.filter((p) => p.milestoneSlug === m.slug);
      const mKpis = kpiRows.filter((k) => k.milestone_slug === m.slug).map((k) => this.mapKpi(k));
      const scoredKpis = mKpis.map((k) => k.attainmentPct).filter((v): v is number => v !== null);
      const kpiAvgPct =
        scoredKpis.length > 0 ? Math.round(scoredKpis.reduce((a, b) => a + b, 0) / scoredKpis.length) : null;
      const healthyCount = mProjects.filter((p) => p.health.grade === 'healthy').length;
      const riskCount = mProjects.filter((p) => p.health.grade === 'risk' || p.health.grade === 'critical').length;
      const openBlockersCount = mProjects.reduce((sum, p) => sum + p.openBlockersCount, 0);
      const avgHealthScore =
        mProjects.length > 0
          ? Math.round(mProjects.reduce((sum, p) => sum + p.health.score, 0) / mProjects.length)
          : 0;

      return {
        slug: m.slug,
        name: m.name,
        timeframe: m.timeframe,
        summary: m.summary,
        charterUrl: m.charter_url,
        inventoryPath: m.inventory_path,
        status: m.status,
        goals: parseJsonArray(m.goals_json),
        order: m.order_num,
        projectCount: mProjects.length,
        healthyCount,
        riskCount,
        openBlockersCount,
        avgHealthScore,
        kpiAvgPct,
        kpis: mKpis,
        createdAt: m.created_at,
        updatedAt: m.updated_at,
      };
    });
  }

  getMilestoneDetail(slug: string, cred: Credential): PmMilestoneDetail | null {
    const summary = this.listMilestones(cred).find((m) => m.slug === slug);
    if (!summary) return null;

    const allProjects = this.listProjects(cred).filter((p) => p.milestoneSlug === slug);
    const wsRows = this.db
      .prepare('SELECT * FROM pm_workstreams WHERE milestone_slug = ? ORDER BY order_num ASC, name ASC')
      .all(slug) as RawWorkstreamRow[];

    const workstreamIds = new Set(wsRows.map((w) => w.id));
    const workstreams: PmWorkstream[] = wsRows.map((w) => ({
      id: w.id,
      milestoneSlug: w.milestone_slug,
      slug: w.slug,
      name: w.name,
      leadEmail: w.lead_email,
      order: w.order_num,
      projects: allProjects.filter((p) => p.workstreamId === w.id),
    }));

    const unassignedProjects = allProjects.filter((p) => !p.workstreamId || !workstreamIds.has(p.workstreamId));

    const projectSlugs = new Set(allProjects.map((p) => p.slug));
    const depRows = this.db.prepare('SELECT * FROM pm_dependencies ORDER BY created_at ASC').all() as RawDependencyRow[];
    const dependencies = depRows
      .filter((d) => projectSlugs.has(d.from_project) || projectSlugs.has(d.to_project))
      .map((d) => this.mapDependency(d));

    return {
      ...summary,
      workstreams,
      unassignedProjects,
      dependencies,
    };
  }

  createMilestone(
    input: {
      slug: string;
      name: string;
      timeframe?: string | null;
      summary?: string | null;
      charterUrl?: string | null;
      inventoryPath?: string | null;
      goals?: string[];
      workstreams?: Array<{ slug: string; name: string }>;
    },
    cred: Credential,
  ): PmMilestoneDetail {
    const slug = input.slug.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
    if (!slug) throw httpErr(400, 'slug_required');
    const name = input.name.trim();
    if (!name) throw httpErr(400, 'name_required');
    const exists = this.db.prepare('SELECT slug FROM pm_milestones WHERE slug = ?').get(slug);
    if (exists) throw httpErr(409, 'milestone_already_exists');

    const now = nowISO();
    const count = (this.db.prepare('SELECT COUNT(*) AS n FROM pm_milestones').get() as { n: number }).n;
    this.db
      .prepare(
        `INSERT INTO pm_milestones (slug, name, timeframe, summary, charter_url, inventory_path, status, goals_json, order_num, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
      )
      .run(
        slug,
        name,
        input.timeframe ?? null,
        input.summary ?? null,
        input.charterUrl ?? null,
        input.inventoryPath ?? null,
        JSON.stringify(input.goals ?? []),
        count,
        cred.botName,
        now,
        now,
      );

    for (const [idx, ws] of (input.workstreams ?? []).entries()) {
      const wsSlug = ws.slug.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
      if (!wsSlug || !ws.name.trim()) continue;
      this.db
        .prepare(
          `INSERT OR IGNORE INTO pm_workstreams (id, milestone_slug, slug, name, lead_email, order_num, created_at, updated_at)
           VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
        )
        .run(`ws-${slug}-${wsSlug}`, slug, wsSlug, ws.name.trim(), idx, now, now);
    }

    return this.getMilestoneDetail(slug, cred)!;
  }

  updateMilestone(
    slug: string,
    input: {
      name?: string;
      timeframe?: string | null;
      summary?: string | null;
      charterUrl?: string | null;
      inventoryPath?: string | null;
      status?: 'active' | 'completed' | 'archived';
      goals?: string[];
    },
    cred: Credential,
  ): PmMilestoneDetail {
    const cur = this.db.prepare('SELECT * FROM pm_milestones WHERE slug = ?').get(slug) as RawMilestoneRow | undefined;
    if (!cur) throw httpErr(404, 'milestone_not_found');
    const now = nowISO();
    this.db
      .prepare(
        `UPDATE pm_milestones
         SET name = ?, timeframe = ?, summary = ?, charter_url = ?, inventory_path = ?, status = ?, goals_json = ?, updated_at = ?
         WHERE slug = ?`,
      )
      .run(
        input.name?.trim() || cur.name,
        input.timeframe !== undefined ? input.timeframe : cur.timeframe,
        input.summary !== undefined ? input.summary : cur.summary,
        input.charterUrl !== undefined ? input.charterUrl : cur.charter_url,
        input.inventoryPath !== undefined ? input.inventoryPath : cur.inventory_path,
        input.status ?? cur.status,
        input.goals !== undefined ? JSON.stringify(input.goals) : cur.goals_json,
        now,
        slug,
      );
    return this.getMilestoneDetail(slug, cred)!;
  }

  createWorkstream(
    milestoneSlug: string,
    input: { slug?: string; name: string; leadEmail?: string | null },
    cred: Credential,
  ): PmMilestoneDetail {
    const exists = this.db.prepare('SELECT slug FROM pm_milestones WHERE slug = ?').get(milestoneSlug);
    if (!exists) throw httpErr(404, 'milestone_not_found');
    const name = input.name.trim();
    if (!name) throw httpErr(400, 'name_required');
    const wsSlug = (input.slug || name).trim().toLowerCase().replace(/[^a-z0-9-_]+/g, '-') || crypto.randomUUID().slice(0, 6);
    const id = `ws-${milestoneSlug}-${wsSlug}`;
    const count = (
      this.db.prepare('SELECT COUNT(*) AS n FROM pm_workstreams WHERE milestone_slug = ?').get(milestoneSlug) as {
        n: number;
      }
    ).n;
    const now = nowISO();
    this.db
      .prepare(
        `INSERT INTO pm_workstreams (id, milestone_slug, slug, name, lead_email, order_num, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(milestone_slug, slug) DO UPDATE SET name = excluded.name, lead_email = excluded.lead_email, updated_at = excluded.updated_at`,
      )
      .run(id, milestoneSlug, wsSlug, name, input.leadEmail ?? null, count, now, now);
    return this.getMilestoneDetail(milestoneSlug, cred)!;
  }

  // ---- KPIs ----

  createKpi(
    input: {
      projectSlug?: string | null;
      milestoneSlug?: string | null;
      name: string;
      unit?: string;
      baselineVal?: number | null;
      currentVal?: number | null;
      targetVal?: number | null;
      direction?: KpiDirection;
      evidencePath?: string | null;
      note?: string | null;
    },
    cred: Credential,
  ): ProjectKpi {
    const name = input.name.trim();
    if (!name) throw httpErr(400, 'name_required');
    if (!input.projectSlug && !input.milestoneSlug) throw httpErr(400, 'project_or_milestone_required');
    const id = `kpi-${crypto.randomUUID().slice(0, 8)}`;
    const now = nowISO();
    this.db
      .prepare(
        `INSERT INTO pm_kpis (id, project_slug, milestone_slug, name, unit, baseline_val, current_val, target_val, direction, evidence_path, note, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectSlug ?? null,
        input.milestoneSlug ?? null,
        name,
        input.unit ?? '',
        input.baselineVal ?? null,
        input.currentVal ?? null,
        input.targetVal ?? null,
        input.direction ?? 'higher_is_better',
        input.evidencePath ?? null,
        input.note ?? null,
        cred.botName,
        now,
        now,
      );
    if (typeof input.currentVal === 'number' && Number.isFinite(input.currentVal)) {
      this.db
        .prepare(
          `INSERT INTO pm_kpi_history (id, kpi_id, value, note, recorded_by, recorded_at) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(`kh-${crypto.randomUUID().slice(0, 8)}`, id, input.currentVal, input.note ?? '初始值', cred.botName, now);
    }
    const row = this.db.prepare('SELECT * FROM pm_kpis WHERE id = ?').get(id) as RawKpiRow;
    return this.mapKpi(row);
  }

  updateKpi(
    id: string,
    input: {
      name?: string;
      unit?: string;
      baselineVal?: number | null;
      currentVal?: number | null;
      targetVal?: number | null;
      direction?: KpiDirection;
      evidencePath?: string | null;
      note?: string | null;
    },
    cred: Credential,
  ): ProjectKpi {
    const cur = this.db.prepare('SELECT * FROM pm_kpis WHERE id = ?').get(id) as RawKpiRow | undefined;
    if (!cur) throw httpErr(404, 'kpi_not_found');
    const now = nowISO();
    const nextCurrent = input.currentVal !== undefined ? input.currentVal : cur.current_val;
    this.db
      .prepare(
        `UPDATE pm_kpis
         SET name = ?, unit = ?, baseline_val = ?, current_val = ?, target_val = ?, direction = ?, evidence_path = ?, note = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.name?.trim() || cur.name,
        input.unit !== undefined ? input.unit : cur.unit,
        input.baselineVal !== undefined ? input.baselineVal : cur.baseline_val,
        nextCurrent,
        input.targetVal !== undefined ? input.targetVal : cur.target_val,
        input.direction ?? cur.direction,
        input.evidencePath !== undefined ? input.evidencePath : cur.evidence_path,
        input.note !== undefined ? input.note : cur.note,
        cred.botName,
        now,
        id,
      );
    if (
      input.currentVal !== undefined &&
      input.currentVal !== null &&
      Number.isFinite(input.currentVal) &&
      input.currentVal !== cur.current_val
    ) {
      this.db
        .prepare(
          `INSERT INTO pm_kpi_history (id, kpi_id, value, note, recorded_by, recorded_at) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(`kh-${crypto.randomUUID().slice(0, 8)}`, id, input.currentVal, input.note ?? null, cred.botName, now);
    }
    return this.mapKpi(this.db.prepare('SELECT * FROM pm_kpis WHERE id = ?').get(id) as RawKpiRow);
  }

  deleteKpi(id: string): { deleted: boolean } {
    this.db.prepare('DELETE FROM pm_kpi_history WHERE kpi_id = ?').run(id);
    const res = this.db.prepare('DELETE FROM pm_kpis WHERE id = ?').run(id);
    if (res.changes === 0) throw httpErr(404, 'kpi_not_found');
    return { deleted: true };
  }

  // ---- Blockers ----

  createBlocker(
    projectSlug: string,
    input: { title: string; severity?: BlockerSeverity; ownerEmail?: string | null },
    cred: Credential,
  ): ProjectBlocker {
    const title = input.title.trim();
    if (!title) throw httpErr(400, 'title_required');
    const id = `blk-${crypto.randomUUID().slice(0, 8)}`;
    const now = nowISO();
    this.db
      .prepare(
        `INSERT INTO pm_blockers (id, project_slug, title, severity, owner_email, status, opened_by, opened_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?, ?)`,
      )
      .run(id, projectSlug, title, input.severity ?? 'p1', input.ownerEmail ?? null, cred.botName, now);
    const row = this.db.prepare('SELECT * FROM pm_blockers WHERE id = ?').get(id) as RawBlockerRow;
    return this.mapBlocker(row, Date.now());
  }

  updateBlocker(
    id: string,
    input: { title?: string; severity?: BlockerSeverity; ownerEmail?: string | null; status?: BlockerStatus },
    cred: Credential,
  ): ProjectBlocker {
    const cur = this.db.prepare('SELECT * FROM pm_blockers WHERE id = ?').get(id) as RawBlockerRow | undefined;
    if (!cur) throw httpErr(404, 'blocker_not_found');
    const nextStatus = input.status ?? cur.status;
    const now = nowISO();
    const resolvedAt =
      nextStatus === 'resolved' ? cur.resolved_at ?? now : nextStatus === 'open' ? null : cur.resolved_at;
    const resolvedBy =
      nextStatus === 'resolved' ? cur.resolved_by ?? cred.botName : nextStatus === 'open' ? null : cur.resolved_by;
    this.db
      .prepare(
        `UPDATE pm_blockers SET title = ?, severity = ?, owner_email = ?, status = ?, resolved_at = ?, resolved_by = ? WHERE id = ?`,
      )
      .run(
        input.title?.trim() || cur.title,
        input.severity ?? cur.severity,
        input.ownerEmail !== undefined ? input.ownerEmail : cur.owner_email,
        nextStatus,
        resolvedAt,
        resolvedBy,
        id,
      );
    const row = this.db.prepare('SELECT * FROM pm_blockers WHERE id = ?').get(id) as RawBlockerRow;
    return this.mapBlocker(row, Date.now());
  }

  deleteBlocker(id: string): { deleted: boolean } {
    const res = this.db.prepare('DELETE FROM pm_blockers WHERE id = ?').run(id);
    if (res.changes === 0) throw httpErr(404, 'blocker_not_found');
    return { deleted: true };
  }

  // ---- Dependencies ----

  createDependency(
    input: { fromProject: string; toProject: string; depType?: DependencyType; note?: string | null },
    cred: Credential,
  ): ProjectDependency {
    const fromProject = input.fromProject.trim();
    const toProject = input.toProject.trim();
    if (!fromProject || !toProject) throw httpErr(400, 'projects_required');
    if (fromProject === toProject) throw httpErr(400, 'self_dependency_forbidden');
    const depType: DependencyType = input.depType ?? 'blocks';
    const id = `dep-${crypto.randomUUID().slice(0, 8)}`;
    const now = nowISO();
    this.db
      .prepare(
        `INSERT INTO pm_dependencies (id, from_project, to_project, dep_type, note, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(from_project, to_project, dep_type) DO UPDATE SET note = excluded.note`,
      )
      .run(id, fromProject, toProject, depType, input.note ?? null, cred.botName, now);
    const row = this.db
      .prepare('SELECT * FROM pm_dependencies WHERE from_project = ? AND to_project = ? AND dep_type = ?')
      .get(fromProject, toProject, depType) as RawDependencyRow;
    return this.mapDependency(row);
  }

  deleteDependency(id: string): { deleted: boolean } {
    const res = this.db.prepare('DELETE FROM pm_dependencies WHERE id = ?').run(id);
    if (res.changes === 0) throw httpErr(404, 'dependency_not_found');
    return { deleted: true };
  }

  // ---- Explicit Typed Links ----

  createLink(
    projectSlug: string,
    input: { kind: ProjectLinkKind; ref: string; title?: string; role?: ProjectLinkRole; pinned?: boolean },
    cred: Credential,
  ): ProjectLink {
    const ref = input.ref.trim();
    if (!ref) throw httpErr(400, 'ref_required');
    const id = `lnk-${crypto.randomUUID().slice(0, 8)}`;
    const now = nowISO();
    const title = input.title?.trim() || ref.split('/').filter(Boolean).at(-1) || ref;
    this.db
      .prepare(
        `INSERT INTO pm_links (id, project_slug, kind, ref, title, role, pinned, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, projectSlug, input.kind, ref, title, input.role ?? 'report', input.pinned === false ? 0 : 1, cred.botName, now);
    const row = this.db.prepare('SELECT * FROM pm_links WHERE id = ?').get(id) as RawLinkRow;
    return this.enrichLinks([row], cred)[0];
  }

  deleteLink(id: string): { deleted: boolean } {
    const res = this.db.prepare('DELETE FROM pm_links WHERE id = ?').run(id);
    if (res.changes === 0) throw httpErr(404, 'link_not_found');
    return { deleted: true };
  }

  // ---- Standalone Comments ----

  createComment(
    projectSlug: string,
    input: { body: string; mentions?: string[] },
    cred: Credential,
  ): ProjectComment {
    const body = input.body.trim();
    if (!body) throw httpErr(400, 'body_required');
    const id = `cmt-${crypto.randomUUID().slice(0, 8)}`;
    const now = nowISO();
    const mentions = (input.mentions ?? []).filter((m) => typeof m === 'string' && m.trim().length > 0);
    this.db
      .prepare(
        `INSERT INTO pm_comments (id, project_slug, author, body, mentions_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, projectSlug, cred.botName, body, JSON.stringify(mentions), now);
    return { id, projectSlug, author: cred.botName, body, mentions, createdAt: now };
  }

  // ---- Analytics & Cockpit ----

  getProjectAnalytics(slug: string, cred: Credential): PmProjectAnalytics | null {
    const detail = this.getProjectDetail(slug, cred, { entriesLimit: 200 });
    if (!detail) return null;

    const nowMs = Date.now();
    const days = 30;
    const buckets = new Map<string, DailyActivityPoint>();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(nowMs - i * 86_400_000).toISOString().slice(0, 10);
      buckets.set(d, { date: d, pushes: 0, kpiUpdates: 0, blockerEvents: 0, total: 0 });
    }

    let pushCount7d = 0;
    let pushCount30d = 0;
    for (const entry of detail.entries) {
      const d = dayKey(entry.createdAt);
      const age = daysBetween(entry.createdAt, nowMs);
      if (age <= 7) pushCount7d += 1;
      if (age <= 30) pushCount30d += 1;
      const bucket = buckets.get(d);
      if (bucket) {
        bucket.pushes += 1;
        bucket.total += 1;
      }
    }

    for (const pts of Object.values(detail.kpiHistory)) {
      for (const pt of pts) {
        const bucket = buckets.get(dayKey(pt.recordedAt));
        if (bucket) {
          bucket.kpiUpdates += 1;
          bucket.total += 1;
        }
      }
    }

    const resolvedDurations: number[] = [];
    for (const b of detail.project.blockers) {
      const openBucket = buckets.get(dayKey(b.openedAt));
      if (openBucket) {
        openBucket.blockerEvents += 1;
        openBucket.total += 1;
      }
      if (b.status === 'resolved' && b.resolvedAt) {
        resolvedDurations.push(b.ageDays);
      }
    }

    const todos = detail.topFive.filter((t) => t.status !== 'removed');
    const wipItems = detail.wipBoard.flatMap((c) => c.items);

    return {
      slug,
      health: detail.project.health,
      activity30d: [...buckets.values()],
      pushCount7d,
      pushCount30d,
      todoOpen: todos.filter((t) => t.status === 'open').length,
      todoDone: todos.filter((t) => t.status === 'done').length,
      wipQueued: wipItems.filter((w) => w.status === 'queued').length,
      wipDoing: wipItems.filter((w) => w.status === 'doing').length,
      wipDone: wipItems.filter((w) => w.status === 'done').length,
      blockerStats: {
        open: detail.project.blockers.filter((b) => b.status === 'open').length,
        mitigated: detail.project.blockers.filter((b) => b.status === 'mitigated').length,
        resolved: detail.project.blockers.filter((b) => b.status === 'resolved').length,
        avgResolveDays:
          resolvedDurations.length > 0
            ? Math.round((resolvedDurations.reduce((a, b) => a + b, 0) / resolvedDurations.length) * 10) / 10
            : null,
      },
      kpiHistory: detail.kpiHistory,
    };
  }

  getMyWorkspace(cred: Credential): MyWorkspaceResponse {
    const email = cred.ownerName || cred.botName;
    const allProjects = this.listProjects(cred);
    const activeProjects = allProjects.filter((p) => p.status !== 'killed' && p.status !== 'archived');

    const myProjects = activeProjects.filter(
      (p) =>
        identityMatches(email, p.leaderEmail) ||
        p.owners.some((o) => identityMatches(email, o)) ||
        p.collaborators.some((c) => identityMatches(email, c)),
    );

    const ownedCount = myProjects.filter(
      (p) => identityMatches(email, p.leaderEmail) || p.owners.some((o) => identityMatches(email, o)),
    ).length;

    const attentionItems: MyWorkspaceResponse['attentionItems'] = [];
    for (const p of myProjects) {
      if (p.health.grade === 'critical' || p.status === 'red') {
        attentionItems.push({
          kind: 'critical',
          projectSlug: p.slug,
          projectName: p.name,
          severity: 'high',
          detail: p.health.reasons[0] || '项目处于高危状态',
          timestamp: p.lastPush,
        });
      }
      for (const b of p.blockers.filter((blk) => blk.status === 'open')) {
        attentionItems.push({
          kind: 'blocker',
          projectSlug: p.slug,
          projectName: p.name,
          severity: b.severity === 'p0' ? 'high' : 'medium',
          detail: `[${b.severity.toUpperCase()}] ${b.title} (${b.ageDays}d)`,
          timestamp: b.openedAt,
        });
      }
      if (p.legacyBottleneck && p.blockers.filter((b) => b.status === 'open').length === 0) {
        attentionItems.push({
          kind: 'blocker',
          projectSlug: p.slug,
          projectName: p.name,
          severity: 'high',
          detail: p.legacyBottleneck.text,
          timestamp: p.legacyBottleneck.createdAt,
        });
      }
      if (p.isStale) {
        attentionItems.push({
          kind: 'stale',
          projectSlug: p.slug,
          projectName: p.name,
          severity: 'medium',
          detail: p.staleDays !== null ? `已 ${p.staleDays} 天未更新进展` : '尚未推送过任何进展',
          timestamp: p.lastPush,
        });
      }
      if (!p.goal && !p.summary) {
        attentionItems.push({
          kind: 'no_goal',
          projectSlug: p.slug,
          projectName: p.name,
          severity: 'medium',
          detail: '项目缺少目标或进展摘要',
          timestamp: null,
        });
      }
    }

    const mySlugs = new Set(myProjects.map((p) => p.slug));
    const recentAll = this.t5t.recentEntries(60);
    const recentEntries = (mySlugs.size > 0 ? recentAll.filter((e) => mySlugs.has(e.project)) : recentAll).slice(0, 20);
    const nowMs = Date.now();
    const pushes7d = recentEntries.filter((e) => daysBetween(e.createdAt, nowMs) <= 7).length;

    const allAgents = this.agents.search();
    const myAgents = allAgents.filter((a) => identityMatches(email, a.ownerName));
    const myAgentsOnline = myAgents.filter((a) => nowMs - Date.parse(a.lastSeenAt) < 5 * 60_000).length;

    return {
      generatedAt: nowISO(),
      user: {
        email,
        name: email.split('@')[0] || email,
        role: cred.role,
      },
      summary: {
        myProjectsCount: myProjects.length,
        ownedCount,
        openBlockersCount: myProjects.reduce((sum, p) => sum + p.openBlockersCount, 0),
        staleProjectsCount: myProjects.filter((p) => p.isStale).length,
        pushes7d,
        myAgentsOnline,
        myAgentsTotal: myAgents.length,
      },
      myProjects,
      attentionItems: attentionItems.slice(0, 25),
      recentEntries,
      milestones: this.listMilestones(cred),
    };
  }

  getPortfolioAnalytics(cred: Credential): PmPortfolioAnalytics {
    const nowMs = Date.now();
    const allProjects = this.listProjects(cred);
    const active = allProjects.filter((p) => p.status !== 'killed' && p.status !== 'archived');

    const statusMap = new Map<ProjectStatus, number>([
      ['green', 0],
      ['yellow', 0],
      ['red', 0],
      ['unknown', 0],
      ['killed', 0],
      ['archived', 0],
    ]);
    for (const p of allProjects) {
      statusMap.set(p.status, (statusMap.get(p.status) ?? 0) + 1);
    }

    const healthMap = new Map<HealthGrade, number>([
      ['healthy', 0],
      ['watch', 0],
      ['risk', 0],
      ['critical', 0],
    ]);
    for (const p of active) {
      healthMap.set(p.health.grade, (healthMap.get(p.health.grade) ?? 0) + 1);
    }

    // 14-day activity series across all projects
    const buckets = new Map<string, DailyActivityPoint>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(nowMs - i * 86_400_000).toISOString().slice(0, 10);
      buckets.set(d, { date: d, pushes: 0, kpiUpdates: 0, blockerEvents: 0, total: 0 });
    }
    const recentEntries = this.t5t.recentEntries(200);
    let pushes7d = 0;
    const pushesByAuthor7d = new Map<string, number>();
    for (const entry of recentEntries) {
      const age = daysBetween(entry.createdAt, nowMs);
      if (age <= 7) {
        pushes7d += 1;
        const key = normalizeIdentity(entry.authorCanonical || entry.author);
        pushesByAuthor7d.set(key, (pushesByAuthor7d.get(key) ?? 0) + 1);
      }
      const bucket = buckets.get(dayKey(entry.createdAt));
      if (bucket) {
        bucket.pushes += 1;
        bucket.total += 1;
      }
    }

    const recentKpiHist = this.db
      .prepare('SELECT recorded_at FROM pm_kpi_history ORDER BY recorded_at DESC LIMIT 200')
      .all() as Array<{ recorded_at: string }>;
    for (const row of recentKpiHist) {
      const bucket = buckets.get(dayKey(row.recorded_at));
      if (bucket) {
        bucket.kpiUpdates += 1;
        bucket.total += 1;
      }
    }

    const recentBlockers = this.db
      .prepare('SELECT opened_at FROM pm_blockers ORDER BY opened_at DESC LIMIT 200')
      .all() as Array<{ opened_at: string }>;
    for (const row of recentBlockers) {
      const bucket = buckets.get(dayKey(row.opened_at));
      if (bucket) {
        bucket.blockerEvents += 1;
        bucket.total += 1;
      }
    }

    // Owner workload matrix
    const allAgents = this.agents.search();
    const personMap = new Map<string, PersonWorkload>();

    const ensurePerson = (rawId: string): PersonWorkload => {
      const resolved = resolveCanonicalPerson(rawId);
      const key = resolved?.key ?? rawId.trim().toLowerCase();
      let existing = personMap.get(key);
      if (!existing) {
        const displayName = resolved?.displayName ?? (rawId.includes('@') ? rawId.split('@')[0] : rawId.trim());
        const email = resolved?.email ?? (rawId.includes('@') ? rawId.trim() : null);
        existing = {
          id: key,
          name: displayName,
          email,
          ownedProjects: 0,
          collaboratingProjects: 0,
          healthyCount: 0,
          riskCount: 0,
          staleCount: 0,
          openBlockers: 0,
          pushes7d: pushesByAuthor7d.get(key) ?? (email ? pushesByAuthor7d.get(email.toLowerCase()) ?? 0 : 0),
          agentsCount: 0,
          onlineAgentsCount: 0,
          projects: [],
        };
        personMap.set(key, existing);
      }
      return existing;
    };

    for (const p of active) {
      const owners = p.owners.length > 0 ? p.owners : p.leaderEmail ? [p.leaderEmail] : [];
      const seenForProject = new Set<string>();
      for (const owner of owners) {
        const k = resolveCanonicalPerson(owner)?.key ?? owner.trim().toLowerCase();
        if (!k || seenForProject.has(k)) continue;
        seenForProject.add(k);
        const person = ensurePerson(owner);
        person.ownedProjects += 1;
        if (p.health.grade === 'healthy') person.healthyCount += 1;
        if (p.health.grade === 'risk' || p.health.grade === 'critical') person.riskCount += 1;
        if (p.isStale) person.staleCount += 1;
        person.openBlockers += p.openBlockersCount;
        person.projects.push({
          slug: p.slug,
          name: p.name,
          status: p.status,
          healthScore: p.health.score,
          openBlockers: p.openBlockersCount,
          isStale: p.isStale,
          lastPush: p.lastPush,
          role: 'owner',
        });
      }
      for (const col of p.collaborators) {
        const k = resolveCanonicalPerson(col)?.key ?? col.trim().toLowerCase();
        if (!k || seenForProject.has(k) || !col.includes('@')) continue;
        seenForProject.add(k);
        const person = ensurePerson(col);
        person.collaboratingProjects += 1;
        person.projects.push({
          slug: p.slug,
          name: p.name,
          status: p.status,
          healthScore: p.health.score,
          openBlockers: p.openBlockersCount,
          isStale: p.isStale,
          lastPush: p.lastPush,
          role: 'collaborator',
        });
      }
    }

    for (const agent of allAgents) {
      if (!agent.ownerName) continue;
      const person = ensurePerson(agent.ownerName);
      person.agentsCount += 1;
      if (nowMs - Date.parse(agent.lastSeenAt) < 5 * 60_000) {
        person.onlineAgentsCount += 1;
      }
    }

    const people = [...personMap.values()].sort(
      (a, b) => b.ownedProjects - a.ownedProjects || b.openBlockers - a.openBlockers || a.name.localeCompare(b.name),
    );

    const avgHealthScore =
      active.length > 0 ? Math.round(active.reduce((sum, p) => sum + p.health.score, 0) / active.length) : 0;

    return {
      generatedAt: nowISO(),
      totals: {
        totalProjects: allProjects.length,
        activeProjects: active.length,
        healthyCount: healthMap.get('healthy') ?? 0,
        watchCount: healthMap.get('watch') ?? 0,
        riskCount: healthMap.get('risk') ?? 0,
        criticalCount: healthMap.get('critical') ?? 0,
        staleCount: active.filter((p) => p.isStale).length,
        openBlockers: active.reduce((sum, p) => sum + p.openBlockersCount, 0),
        avgHealthScore,
        pushes7d,
      },
      statusDistribution: [...statusMap.entries()].map(([status, count]) => ({ status, count })),
      healthDistribution: [...healthMap.entries()].map(([grade, count]) => ({ grade, count })),
      activity14d: [...buckets.values()],
      anomalies: this.t5t.computeAnomalies(),
      milestones: this.listMilestones(cred),
      people,
    };
  }
}
