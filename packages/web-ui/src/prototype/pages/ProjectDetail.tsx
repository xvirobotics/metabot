import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Archive,
  ArrowLeft,
  BarChart3,
  CheckCircle2,
  Circle,
  ExternalLink,
  FileText,
  GitBranch,
  Kanban,
  Link2,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  Target,
  Trash2,
  ChevronDown,
} from 'lucide-react';
import { Link, useParams } from 'react-router';
import { SimpleBarChart, SimpleLineChart } from '@/components/pm/LightCharts';
import { api, type ProjectStatus, type WipStatus } from '../../lib/api';
import {
  pmApi,
  type BlockerSeverity,
  type DependencyType,
  type KpiDirection,
  type PmMilestoneSummary,
  type PmProjectAnalytics,
  type PmProjectDetail,
  type PmProjectSummary,
  type ProjectKpi,
  type ProjectLinkKind,
  type ProjectLinkRole,
} from '../../lib/pm-api';
import { t5tApi } from '../../lib/t5t-api';
import { memoryDocumentUrl } from '../../lib/memory-link';
import { useToast } from '@/components/shared/useToast';
import PageSkeleton from '@/components/shared/PageSkeleton';
import { formatDisplayName } from '@/lib/display-name';
import {
  CorePathsBlock,
  formatRelativeZh,
  HealthScoreBadge,
  KpiProgressBar,
  PmStatusPill,
  QuickPushModal,
  SEVERITY_META,
  SimpleModal,
} from '@/components/pm/PmPrimitives';
import ProjectsSubNav from '@/components/pm/ProjectsSubNav';
import { cn } from '@/lib/utils';

type DetailTab = 'overview' | 'metrics' | 'tasks' | 'timeline' | 'analytics';

const LINK_ROLE_LABEL: Record<string, string> = {
  baseline: '基线',
  report: '报告',
  spec: '规格',
  demo: '演示',
  doc: '文档',
  other: '资料',
};

const LINK_KIND_LABEL: Record<string, string> = {
  memory_doc: '知识库',
  gitlab_repo: 'GitLab 仓库',
  url: '外部链接',
  other: '链接',
};

function renderLinkified(text: string) {
  const parts = text.split(/(https?:\/\/[^\s)）>]+)/g);
  return parts.map((part, idx) =>
    /^https?:\/\//.test(part) ? (
      <a
        key={idx}
        href={part}
        target="_blank"
        rel="noreferrer"
        className="text-[var(--accent-ink)] underline-offset-2 hover:underline"
      >
        {part}
      </a>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export default function ProjectDetail() {
  const { slug = '' } = useParams<{ slug: string }>();
  const toast = useToast();

  const [detail, setDetail] = useState<PmProjectDetail | null>(null);
  const [analytics, setAnalytics] = useState<PmProjectAnalytics | null>(null);
  const [allProjects, setAllProjects] = useState<PmProjectSummary[]>([]);
  const [milestones, setMilestones] = useState<PmMilestoneSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState<DetailTab>('overview');

  // Pagination for entries
  const [extraEntries, setExtraEntries] = useState<PmProjectDetail['entries']>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Modals & drafts
  const [pushOpen, setPushOpen] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const [editMetaOpen, setEditMetaOpen] = useState(false);
  const [metaName, setMetaName] = useState('');
  const [metaGitlabUrl, setMetaGitlabUrl] = useState('');
  const [metaDataPath, setMetaDataPath] = useState('');
  const [metaDocPath, setMetaDocPath] = useState('');
  const [metaDescription, setMetaDescription] = useState('');
  const [metaLatestProgress, setMetaLatestProgress] = useState('');
  const [metaGoal, setMetaGoal] = useState('');
  const [metaStatusText, setMetaStatusText] = useState('');
  const [metaSummary, setMetaSummary] = useState('');
  const [metaNextStep, setMetaNextStep] = useState('');
  const [metaOwners, setMetaOwners] = useState('');
  const [metaMilestone, setMetaMilestone] = useState('');

  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiveReason, setArchiveReason] = useState('');
  const [archiving, setArchiving] = useState(false);

  const [blockerOpen, setBlockerOpen] = useState(false);
  const [blockerTitle, setBlockerTitle] = useState('');
  const [blockerSeverity, setBlockerSeverity] = useState<BlockerSeverity>('p1');
  const [blockerOwner, setBlockerOwner] = useState('');

  const [kpiModalOpen, setKpiModalOpen] = useState(false);
  const [editingKpi, setEditingKpi] = useState<ProjectKpi | null>(null);
  const [kpiName, setKpiName] = useState('');
  const [kpiUnit, setKpiUnit] = useState('');
  const [kpiBase, setKpiBase] = useState('0');
  const [kpiCur, setKpiCur] = useState('');
  const [kpiTarget, setKpiTarget] = useState('');
  const [kpiDir, setKpiDir] = useState<KpiDirection>('higher_is_better');
  const [kpiNote, setKpiNote] = useState('');

  const [evalOpen, setEvalOpen] = useState(false);
  const [evalId, setEvalId] = useState('');
  const [evalDesc, setEvalDesc] = useState('');

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkKind, setLinkKind] = useState<ProjectLinkKind>('memory_doc');
  const [linkRef, setLinkRef] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkRole, setLinkRole] = useState<ProjectLinkRole>('report');

  const [depOpen, setDepOpen] = useState(false);
  const [depDirection, setDepDirection] = useState<'upstream' | 'downstream'>('upstream');
  const [depPeer, setDepPeer] = useState('');
  const [depType, setDepType] = useState<DependencyType>('blocks');
  const [depNote, setDepNote] = useState('');

  const [todoDraft, setTodoDraft] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [collabDraft, setCollabDraft] = useState('');

  const load = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setLoadError('');
    try {
      const [d, a, listRes, msRes] = await Promise.all([
        pmApi.getProjectDetail(slug, { limit: 20 }),
        pmApi.getProjectAnalytics(slug).catch(() => null),
        pmApi.listProjects().catch(() => ({ projects: [] })),
        pmApi.listMilestones().catch(() => ({ milestones: [] })),
      ]);
      setDetail(d);
      setAnalytics(a);
      setAllProjects(listRes.projects);
      setMilestones(msRes.milestones);
      setExtraEntries([]);
      setNextCursor(d.nextEntriesCursor);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  const allEntries = useMemo(() => (detail ? [...detail.entries, ...extraEntries] : []), [detail, extraEntries]);

  const openEditMeta = () => {
    if (!detail) return;
    const p = detail.project;
    setMetaName(p.name);
    setMetaGitlabUrl(p.gitlabUrl || '');
    setMetaDataPath(p.dataPath || '');
    setMetaDocPath(p.docPath || '');
    setMetaDescription(p.description || p.goal || '');
    setMetaLatestProgress(p.latestProgress || p.statusText || '');
    setMetaGoal(p.goal || '');
    setMetaStatusText(p.statusText || '');
    setMetaSummary(p.summary || '');
    setMetaNextStep(p.nextStep || '');
    setMetaOwners(p.owners.join(', '));
    setMetaMilestone(p.milestoneSlug || '');
    setEditMetaOpen(true);
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    try {
      const owners = metaOwners
        .split(/[,，/\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await pmApi.patchProject(detail.project.slug, {
        name: metaName.trim() || detail.project.slug,
        gitlabUrl: metaGitlabUrl.trim() || null,
        dataPath: metaDataPath.trim() || null,
        docPath: metaDocPath.trim() || null,
        description: metaDescription.trim() || null,
        latestProgress: metaLatestProgress.trim() || null,
        statusText: (metaStatusText.trim() || metaLatestProgress.trim()) || null,
        summary: metaSummary.trim() || null,
        nextStep: metaNextStep.trim() || null,
        owners,
        milestoneSlug: metaMilestone || null,
      });
      const nextGoal = metaGoal.trim() || metaDescription.trim();
      if (nextGoal && nextGoal !== (detail.project.goal || '')) {
        await t5tApi.setGoal(detail.project.slug, nextGoal).catch(() => {});
      }
      setEditMetaOpen(false);
      toast('项目档案已更新');
      await load();
    } catch {
      toast('更新项目信息失败');
    }
  };

  const handleArchiveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || archiving) return;
    setArchiving(true);
    try {
      await pmApi.archiveProject(detail.project.slug, archiveReason.trim() || 'archived from web');
      setArchiveOpen(false);
      setArchiveReason('');
      toast('项目已归档（历史记录保留）');
      await load();
    } catch {
      toast('归档失败，请检查权限');
    } finally {
      setArchiving(false);
    }
  };

  const handleStatusChange = async (nextStatus: ProjectStatus) => {
    if (!detail) return;
    try {
      await pmApi.patchProject(detail.project.slug, { status: nextStatus });
      toast('项目状态已切换');
      await load();
    } catch {
      toast('状态切换失败');
    }
  };

  const handleAddBlocker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !blockerTitle.trim()) return;
    try {
      await pmApi.createBlocker(detail.project.slug, {
        title: blockerTitle.trim(),
        severity: blockerSeverity,
        ownerEmail: blockerOwner.trim() || null,
      });
      setBlockerTitle('');
      setBlockerOwner('');
      setBlockerOpen(false);
      toast('瓶颈已添加');
      await load();
    } catch {
      toast('添加瓶颈失败');
    }
  };

  const openKpiCreate = () => {
    setEditingKpi(null);
    setKpiName('');
    setKpiUnit('');
    setKpiBase('0');
    setKpiCur('');
    setKpiTarget('');
    setKpiDir('higher_is_better');
    setKpiNote('');
    setKpiModalOpen(true);
  };

  const openKpiEdit = (k: ProjectKpi) => {
    setEditingKpi(k);
    setKpiName(k.name);
    setKpiUnit(k.unit);
    setKpiBase(k.baselineVal !== null ? String(k.baselineVal) : '0');
    setKpiCur(k.currentVal !== null ? String(k.currentVal) : '');
    setKpiTarget(k.targetVal !== null ? String(k.targetVal) : '');
    setKpiDir(k.direction);
    setKpiNote(k.note || '');
    setKpiModalOpen(true);
  };

  const handleSaveKpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !kpiName.trim()) return;
    const payload = {
      name: kpiName.trim(),
      unit: kpiUnit.trim(),
      baselineVal: kpiBase !== '' ? Number(kpiBase) : null,
      currentVal: kpiCur !== '' ? Number(kpiCur) : null,
      targetVal: kpiTarget !== '' ? Number(kpiTarget) : null,
      direction: kpiDir,
      note: kpiNote.trim() || null,
    };
    try {
      if (editingKpi) {
        await pmApi.updateKpi(editingKpi.id, payload);
        toast('KPI 已更新并记录历史');
      } else {
        await pmApi.createProjectKpi(detail.project.slug, payload);
        toast('KPI 已添加');
      }
      setKpiModalOpen(false);
      await load();
    } catch {
      toast('KPI 保存失败');
    }
  };

  const handleAddEvaluator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !evalId.trim() || !evalDesc.trim()) return;
    try {
      if (!detail.project.hasT5tRecord) {
        await pmApi.patchProject(detail.project.slug, { name: detail.project.name, status: detail.project.status });
      }
      await t5tApi.upsertEvaluator(detail.project.slug, {
        evaluatorId: evalId.trim(),
        description: evalDesc.trim(),
        met: false,
      });
      setEvalId('');
      setEvalDesc('');
      setEvalOpen(false);
      toast('验收标准已添加');
      await load();
    } catch {
      toast('添加验收标准失败，请检查项目权限');
    }
  };

  const handleAddLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !linkRef.trim()) return;
    try {
      await pmApi.createLink(detail.project.slug, {
        kind: linkKind,
        ref: linkRef.trim(),
        title: linkTitle.trim() || undefined,
        role: linkRole,
        pinned: true,
      });
      setLinkRef('');
      setLinkTitle('');
      setLinkOpen(false);
      toast('资料链接已挂载');
      await load();
    } catch {
      toast('挂载失败');
    }
  };

  const handleAddDependency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !depPeer) return;
    try {
      await pmApi.createDependency({
        fromProject: depDirection === 'upstream' ? depPeer : detail.project.slug,
        toProject: depDirection === 'upstream' ? detail.project.slug : depPeer,
        depType,
        note: depNote.trim() || undefined,
      });
      setDepPeer('');
      setDepNote('');
      setDepOpen(false);
      toast('依赖已添加');
      await load();
    } catch {
      toast('添加依赖失败');
    }
  };

  const handleAddTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !todoDraft.trim()) return;
    try {
      await api.postT5tTopFive({ project: detail.project.slug, text: todoDraft.trim() });
      setTodoDraft('');
      toast('待办已添加');
      await load();
    } catch {
      toast('添加待办失败');
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !commentDraft.trim()) return;
    const mentions = [...commentDraft.matchAll(/@([A-Za-z0-9_.-]+(?:@[A-Za-z0-9_.-]+)?)/g)].map((m) => m[1]);
    try {
      await pmApi.createComment(detail.project.slug, { body: commentDraft.trim(), mentions });
      setCommentDraft('');
      toast('讨论已发送');
      await load();
    } catch {
      toast('发送失败');
    }
  };

  const handleLoadMoreEntries = async () => {
    if (!detail || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await api.getT5tProjectEntries(detail.project.slug, nextCursor, 20);
      setExtraEntries((prev) => [...prev, ...page.entries]);
      setNextCursor(page.nextCursor);
    } finally {
      setLoadingMore(false);
    }
  };

  if (loading && !detail) {
    return (
      <div className="mx-auto max-w-[1320px] px-4 py-8 sm:px-6">
        <PageSkeleton variant="page" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="mx-auto max-w-[900px] px-6 py-16 text-center">
        <div className="text-[16px] font-semibold text-1">未找到项目 {slug}</div>
        <p className="mt-1 text-[12.5px] text-3">{loadError || '该项目可能不存在或尚未创建。'}</p>
        <Link
          to="/projects"
          className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-strong)] px-3 text-[12px] text-2 hover:text-1"
        >
          <ArrowLeft size={13} /> 返回全部项目
        </Link>
      </div>
    );
  }

  const p = detail.project;
  const openBlockers = p.blockers.filter((b) => b.status === 'open');
  const resolvedBlockers = p.blockers.filter((b) => b.status !== 'open');
  const openTodos = detail.topFive.filter((t) => t.status !== 'removed');
  const allWipItems = detail.wipBoard.flatMap((c) => c.items);

  return (
    <div className="min-h-full bg-[var(--bg-0)]">
      <ProjectsSubNav />
      <div className="mx-auto max-w-[1320px] px-4 py-8 sm:px-6">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-3">
            <Link to="/projects" className="inline-flex items-center gap-1 hover:text-1">
              <ArrowLeft size={12} /> 全部项目
            </Link>
            {p.milestoneSlug && (
              <>
                <span>/</span>
                <Link to={`/milestones/${encodeURIComponent(p.milestoneSlug)}`} className="hover:text-1 hover:underline">
                  {p.milestoneSlug}
                </Link>
              </>
            )}
            {p.parentSlug && (
              <>
                <span>/</span>
                <Link to={`/projects/${encodeURIComponent(p.parentSlug)}`} className="hover:text-1">
                  {p.parentSlug}
                </Link>
              </>
            )}
            <span>/</span>
            <span className="font-mono text-2">{p.slug}</span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-1">{p.name}</h1>
            <label className="relative inline-flex cursor-pointer items-center" title="切换项目状态">
              <PmStatusPill status={p.status} className="pr-6" />
              <ChevronDown size={12} className="pointer-events-none absolute right-2 text-3" />
              <select
                aria-label="切换项目状态"
                value={p.status}
                onChange={(e) => void handleStatusChange(e.target.value as ProjectStatus)}
                className="absolute inset-0 cursor-pointer opacity-0"
              >
                <option value="green">推进中</option>
                <option value="yellow">有风险</option>
                <option value="red">受阻</option>
                <option value="unknown">待评估</option>
                <option value="archived">已归档</option>
                <option value="killed">已终止</option>
              </select>
            </label>
            <HealthScoreBadge health={p.health} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPushOpen(true)}
            className="xvi-btn-primary h-8 px-3 text-[12.5px]"
          >
            <Send size={12} /> 更新进展
          </button>
          <button
            type="button"
            onClick={() => setBlockerOpen(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--danger)]/35 bg-[var(--danger-soft)] px-3 text-[12.5px] font-medium text-danger transition-opacity hover:opacity-85"
          >
            <ShieldAlert size={12} /> 标记瓶颈
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreActionsOpen((v) => !v)}
              aria-label="更多操作"
              title="更多操作"
              className="xvi-btn-ghost h-8 w-8 px-0"
            >
              <MoreHorizontal size={15} />
            </button>
            {moreActionsOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setMoreActionsOpen(false)} />
                <div className="absolute right-0 top-full z-30 mt-1.5 w-36 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elev)] p-1 shadow-[var(--elev-shadow)]">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreActionsOpen(false);
                      openEditMeta();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-1 transition-colors hover:bg-[var(--bg-2)]"
                  >
                    <Pencil size={12} className="text-3" /> 编辑档案
                  </button>
                  {p.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreActionsOpen(false);
                        setArchiveOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-warn transition-colors hover:bg-[var(--bg-2)]"
                    >
                      <Archive size={12} /> 归档项目
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 3 Core Project Paths (GitLab / Data / Doc) */}
      <div className="xvi-panel mt-4 p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <span className="text-[12.5px] font-semibold text-1">三大核心路径</span>
          <button
            type="button"
            onClick={openEditMeta}
            className="text-[12px] text-3 transition-colors hover:text-1"
          >
            编辑路径 →
          </button>
        </div>
        <CorePathsBlock gitlabUrl={p.gitlabUrl} dataPath={p.dataPath} docPath={p.docPath} />
      </div>

      {/* Tabs */}
      <div className="mt-3 flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)] pb-2">
        {[
          { id: 'overview' as const, label: '概览', icon: FileText },
          {
            id: 'metrics' as const,
            label: `指标与验收 (${p.kpis.length + p.evaluatorTotal})`,
            icon: Target,
          },
          {
            id: 'tasks' as const,
            label: `任务与看板 (${openTodos.filter((t) => t.status === 'open').length})`,
            icon: Kanban,
          },
          {
            id: 'timeline' as const,
            label: `进展与讨论 (${detail.entriesTotal + detail.comments.length})`,
            icon: Activity,
          },
          { id: 'analytics' as const, label: '项目分析', icon: BarChart3 },
        ].map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors',
              tab === id ? 'bg-[var(--bg-3)] text-1' : 'text-3 hover:text-2',
            )}
          >
            <Icon size={13} />
            {label}
          </button>
        ))}
      </div>

      {/* 2-Column Body */}
      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* Left Main Area */}
        <div className="min-w-0 space-y-5">
          {/* TAB 1: OVERVIEW */}
          {tab === 'overview' && (
            <>
              {/* Goal & Status Summary */}
              <section className="xvi-panel p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold text-1">项目介绍与最新进展</h2>
                  <button
                    type="button"
                    onClick={openEditMeta}
                    className="text-[11.5px] text-3 hover:text-1"
                  >
                    编辑
                  </button>
                </div>
                <div className="mt-3 space-y-3 text-[13px]">
                  <div>
                    <div className="text-[12px] font-medium text-3">项目介绍 / 目标</div>
                    <p className="mt-0.5 leading-relaxed text-1">
                      {p.description || p.goal ? renderLinkified(p.description || p.goal || '') : <span className="text-3">暂未注册项目介绍</span>}
                    </p>
                  </div>
                  {(p.latestProgress || p.statusText) && (
                    <div className="rounded-xl bg-[var(--accent-soft)] px-3.5 py-2.5">
                      <div className="text-[12px] font-medium text-[var(--accent-ink)]">最新进展</div>
                      <p className="mt-0.5 leading-relaxed text-1">{p.latestProgress || p.statusText}</p>
                    </div>
                  )}
                  {p.summary && p.summary.trim() !== (p.description || p.goal || '').trim() && (
                    <div>
                      <div className="text-[12px] font-medium text-3">阶段摘要</div>
                      <p className="mt-0.5 leading-relaxed text-2">{p.summary}</p>
                    </div>
                  )}
                  {p.nextStep && (
                    <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2">
                      <div className="text-[12px] font-medium text-3">下一步行动</div>
                      <p className="mt-0.5 text-[12.5px] leading-relaxed text-2">{p.nextStep}</p>
                    </div>
                  )}
                </div>
              </section>

              {/* Multi-Blocker Panel */}
              <section className="xvi-panel p-5">
                <div className="flex items-center justify-between">
                  <h2 className="flex items-center gap-1.5 text-[15px] font-semibold text-1">
                    <ShieldAlert size={14} className={openBlockers.length || p.legacyBottleneck ? 'text-danger' : 'text-ok'} />
                    当前瓶颈 ({openBlockers.length + (p.legacyBottleneck && openBlockers.length === 0 ? 1 : 0)})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setBlockerOpen(true)}
                    className="inline-flex items-center gap-1 text-[11.5px] text-3 hover:text-1"
                  >
                    <Plus size={12} /> 添加瓶颈
                  </button>
                </div>

                {openBlockers.length === 0 && !p.legacyBottleneck ? (
                  <p className="mt-3 text-[12.5px] text-ok">当前无未解决瓶颈，推进畅通。</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {openBlockers.map((b) => (
                      <div
                        key={b.id}
                        className="flex flex-wrap items-center gap-2.5 rounded-md border border-transparent bg-[var(--danger-soft)] px-3 py-2.5"
                      >
                        <span className={cn('rounded border px-1.5 py-0.5 font-mono text-[11px]', SEVERITY_META[b.severity].cls)}>
                          {SEVERITY_META[b.severity].label}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium text-1">{b.title}</div>
                          <div className="mt-0.5 text-[11.5px] text-3">
                            停留 {b.ageDays} 天 · 责任人 {formatDisplayName(b.ownerEmail)} · 提出人 {formatDisplayName(b.openedBy)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void pmApi.updateBlocker(b.id, { status: 'resolved' }).then(() => {
                              toast('瓶颈已标记解决');
                              void load();
                            });
                          }}
                          className="rounded-md border border-transparent px-2.5 py-1 text-[11px] font-medium text-ok hover:bg-[var(--ok-soft)]"
                        >
                          标记已解决
                        </button>
                      </div>
                    ))}
                    {p.legacyBottleneck && openBlockers.length === 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-transparent bg-[var(--danger-soft)] px-3 py-2.5">
                        <div className="text-[13px] text-1">{p.legacyBottleneck.text}</div>
                        <button
                          type="button"
                          onClick={() => {
                            void t5tApi.clearBottleneck(p.slug).then(() => {
                              toast('T5T 瓶颈已清除');
                              void load();
                            });
                          }}
                          className="rounded-md border border-transparent px-2.5 py-1 text-[11px] text-ok"
                        >
                          清除
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {resolvedBlockers.length > 0 && (
                  <div className="mt-3 border-t border-[var(--border-subtle)] pt-2.5 text-[11.5px] text-3">
                    已解决历史瓶颈：{resolvedBlockers.length} 条
                  </div>
                )}
              </section>

              {/* Quick KPI Preview */}
              {p.kpis.length > 0 && (
                <section>
                  <div className="mb-2 flex items-center justify-between">
                    <h2 className="text-[15px] font-semibold text-1">量化 KPI</h2>
                    <button type="button" onClick={() => setTab('metrics')} className="text-[11.5px] text-3 hover:text-1">
                      全部指标与验收 →
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {p.kpis.map((kpi) => (
                      <KpiProgressBar key={kpi.id} kpi={kpi} onEdit={() => openKpiEdit(kpi)} />
                    ))}
                  </div>
                </section>
              )}

              {/* Recent Entries preview */}
              <section className="xvi-panel p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold text-1">最近进展记录</h2>
                  <button type="button" onClick={() => setTab('timeline')} className="text-[11.5px] text-3 hover:text-1">
                    查看全部 ({detail.entriesTotal}) →
                  </button>
                </div>
                <div className="mt-3 space-y-2.5">
                  {allEntries.slice(0, 5).map((entry) => (
                    <div key={entry.entryId} className="border-b border-[var(--border-subtle)] pb-2.5 last:border-0 last:pb-0">
                      <div className="flex items-center justify-between text-[11.5px] tabular-nums text-3">
                        <span>{entry.authorCanonical || entry.author}</span>
                        <span>{entry.date} · {formatRelativeZh(entry.createdAt)}</span>
                      </div>
                      <ul className="mt-1 space-y-1 text-[12.5px] text-2">
                        {entry.items.map((item, idx) => (
                          <li key={idx}>• {item}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  {allEntries.length === 0 && <div className="py-3 text-[12px] text-3">暂无进展记录，点击右上角「记录进展」。</div>}
                </div>
              </section>
            </>
          )}

          {/* TAB 2: METRICS & ACCEPTANCE */}
          {tab === 'metrics' && (
            <>
              <section className="xvi-panel p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold text-1">量化指标 (KPI)</h2>
                  <button
                    type="button"
                    onClick={openKpiCreate}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-accent px-2.5 text-[11.5px] font-medium text-[var(--bg-0)]"
                  >
                    <Plus size={12} /> 新增 KPI
                  </button>
                </div>
                {p.kpis.length === 0 ? (
                  <p className="mt-3 text-[12.5px] text-3">尚未配置量化指标，添加后将自动记录历史曲线并纳入健康度评分。</p>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {p.kpis.map((kpi) => (
                      <div key={kpi.id} className="relative">
                        <KpiProgressBar kpi={kpi} onEdit={() => openKpiEdit(kpi)} />
                        <button
                          type="button"
                          onClick={() => {
                            void pmApi.deleteKpi(kpi.id).then(() => {
                              toast('KPI 已删除');
                              void load();
                            });
                          }}
                          aria-label="删除 KPI"
                          className="absolute right-2 top-2 rounded p-1 text-3 hover:bg-[var(--bg-3)] hover:text-danger"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="xvi-panel p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold text-1">
                    验收标准 ({p.evaluatorDone}/{p.evaluatorTotal})
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEvalOpen(true)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2.5 text-[11.5px] text-2 hover:border-accent hover:text-1"
                  >
                    <Plus size={12} /> 新增验收项
                  </button>
                </div>
                <div className="mt-3 space-y-1.5">
                  {p.evaluators.map((ev) => (
                    <div
                      key={ev.evaluatorId}
                      className="flex items-center gap-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          void t5tApi
                            .upsertEvaluator(p.slug, {
                              evaluatorId: ev.evaluatorId,
                              description: ev.description,
                              met: !ev.met,
                            })
                            .then(() => {
                              toast(ev.met ? '已重置为未达成' : '已标记达成');
                              void load();
                            })
                            .catch(() => toast('更新失败，请检查权限'));
                        }}
                        className="shrink-0 text-3 hover:text-ok"
                      >
                        {ev.met ? <CheckCircle2 size={16} className="text-ok" /> : <Circle size={16} />}
                      </button>
                      <span className="font-mono text-[11px] text-3">{ev.evaluatorId}</span>
                      <span className={cn('flex-1 text-[13px]', ev.met ? 'text-2 line-through' : 'text-1')}>
                        {ev.description}
                      </span>
                      <span className="font-mono text-[11px] text-3">{ev.met ? '已达成' : '待验证'}</span>
                    </div>
                  ))}
                  {p.evaluators.length === 0 && <div className="py-4 text-[12.5px] text-3">暂无验收标准</div>}
                </div>
              </section>
            </>
          )}

          {/* TAB 3: TASKS & WIP */}
          {tab === 'tasks' && (
            <>
              <section className="xvi-panel p-5">
                <h2 className="text-[15px] font-semibold text-1">项目待办 (TODO)</h2>
                <form onSubmit={(e) => void handleAddTodo(e)} className="mt-3 flex gap-2">
                  <input
                    value={todoDraft}
                    onChange={(e) => setTodoDraft(e.target.value)}
                    placeholder="新增待办事项…"
                    className="h-8 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1 outline-none focus:border-accent"
                  />
                  <button
                    type="submit"
                    disabled={!todoDraft.trim()}
                    className="h-8 rounded-md bg-accent px-3 text-[12px] font-medium text-[var(--bg-0)] disabled:opacity-40"
                  >
                    添加
                  </button>
                </form>
                <div className="mt-3 space-y-1.5">
                  {openTodos.map((item) => {
                    const done = item.status === 'done';
                    return (
                      <div
                        key={item.itemId}
                        className="flex items-center gap-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            void api
                              .postT5tTopFive({ project: p.slug, itemId: item.itemId, status: done ? 'open' : 'done' })
                              .then(() => load());
                          }}
                          className="shrink-0 text-3 hover:text-ok"
                        >
                          {done ? <CheckCircle2 size={15} className="text-ok" /> : <Circle size={15} />}
                        </button>
                        <span className={cn('flex-1 text-[13px]', done ? 'text-3 line-through' : 'text-1')}>
                          {item.text}
                        </span>
                      </div>
                    );
                  })}
                  {openTodos.length === 0 && <div className="py-4 text-[12px] text-3">暂无待办项</div>}
                </div>
              </section>

              <section className="xvi-panel p-5">
                <h2 className="text-[15px] font-semibold text-1">WIP 状态看板</h2>
                {allWipItems.length === 0 ? (
                  <p className="mt-3 text-[12px] text-3">暂无 WIP 任务项。</p>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
                    {(['queued', 'doing', 'done'] as WipStatus[]).map((col) => {
                      const items = allWipItems.filter((w) => w.status === col);
                      return (
                        <div key={col} className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] p-2.5">
                          <div className="mb-2 flex items-center justify-between font-mono text-[11px] uppercase text-3">
                            <span>{col}</span>
                            <span>{items.length}</span>
                          </div>
                          <div className="space-y-2">
                            {items.map((w) => (
                              <div
                                key={w.wipId}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-1)] p-2.5 text-[12px]"
                              >
                                <div className="text-1">{w.description}</div>
                                <div className="mt-2 flex items-center justify-between">
                                  <span className="font-mono text-[11px] text-3">{w.evaluatorId}</span>
                                  <select
                                    value={w.status}
                                    onChange={(e) => {
                                      void t5tApi
                                        .transitionWip(p.slug, w.wipId, e.target.value as WipStatus)
                                        .then(() => load());
                                    }}
                                    className="rounded border border-[var(--border-subtle)] bg-[var(--bg-0)] px-1.5 py-0.5 font-mono text-[11px] text-2"
                                  >
                                    <option value="queued">queued</option>
                                    <option value="doing">doing</option>
                                    <option value="done">done</option>
                                  </select>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {/* TAB 4: TIMELINE & DISCUSSION */}
          {tab === 'timeline' && (
            <>
              <section className="xvi-panel p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold text-1">项目讨论区 ({detail.comments.length})</h2>
                  <span className="text-[11px] text-3">独立挂载于项目，支持 @提及</span>
                </div>
                <div className="mt-3 space-y-2.5">
                  {detail.comments.map((c) => (
                    <div key={c.id} className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2.5">
                      <div className="flex items-center justify-between font-mono text-[11px] text-3">
                        <span className="text-2">{c.author}</span>
                        <span>{formatRelativeZh(c.createdAt)}</span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-1">{c.body}</p>
                    </div>
                  ))}
                  {detail.comments.length === 0 && (
                    <p className="py-2 text-[12px] text-3">暂无讨论，发一条评论同步想法或 @同事复盘。</p>
                  )}
                </div>
                <form onSubmit={(e) => void handleAddComment(e)} className="mt-3 flex gap-2">
                  <input
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    placeholder="输入讨论内容，支持 @邮箱或姓名…"
                    className="h-8 flex-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1 outline-none focus:border-accent"
                  />
                  <button
                    type="submit"
                    disabled={!commentDraft.trim()}
                    className="inline-flex h-8 items-center gap-1 rounded-md bg-accent px-3 text-[12px] font-medium text-[var(--bg-0)] disabled:opacity-40"
                  >
                    <MessageSquare size={12} /> 发送
                  </button>
                </form>
              </section>

              <section className="xvi-panel p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold text-1">进展时间线 ({detail.entriesTotal})</h2>
                  <button
                    type="button"
                    onClick={() => setPushOpen(true)}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2.5 text-[11.5px] text-2 hover:border-accent hover:text-1"
                  >
                    <Plus size={12} /> 推送条目
                  </button>
                </div>
                <div className="mt-3 space-y-3">
                  {allEntries.map((entry) => (
                    <div key={entry.entryId} className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] p-3">
                      <div className="flex items-center justify-between font-mono text-[11px] text-3">
                        <span className="text-2">{entry.authorCanonical || entry.author}</span>
                        <span>{entry.date} · {new Date(entry.createdAt).toLocaleString('zh-CN')}</span>
                      </div>
                      <ul className="mt-1.5 space-y-1 text-[13px] leading-relaxed text-1">
                        {entry.items.map((it, idx) => (
                          <li key={idx}>• {it}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  {nextCursor && (
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => void handleLoadMoreEntries()}
                      className="w-full rounded-md border border-[var(--border-subtle)] py-2 font-mono text-[12px] text-2 hover:border-accent hover:text-1"
                    >
                      {loadingMore ? '加载中…' : '加载更早记录'}
                    </button>
                  )}
                </div>
              </section>
            </>
          )}

          {/* TAB 5: ANALYTICS */}
          {tab === 'analytics' && (
            <>
              {/* 4-Dimension Health Breakdown */}
              <section className="xvi-panel p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold text-1">客观健康度拆解（总分 {p.health.score}/100）</h2>
                  <HealthScoreBadge health={p.health} />
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { label: '推进节奏', val: p.health.cadence, max: 30 },
                    { label: '指标与验收', val: p.health.progress, max: 30 },
                    { label: '瓶颈通畅度', val: p.health.blockers, max: 25 },
                    { label: '信息完整度', val: p.health.clarity, max: 15 },
                  ].map((d) => (
                    <div key={d.label} className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] p-3">
                      <div className="flex items-baseline justify-between text-[11.5px]">
                        <span className="text-2">{d.label}</span>
                        <span className="font-mono font-semibold text-1">
                          {d.val}/{d.max}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-3)]">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{ width: `${Math.round((d.val / d.max) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {p.health.reasons.length > 0 && (
                  <div className="mt-3 rounded-lg bg-[var(--warn-soft)] px-3 py-2 text-[12px] text-warn">
                    <span className="font-semibold">诊断提示：</span>
                    {p.health.reasons.join('；')}
                  </div>
                )}
              </section>

              {/* 30-Day Momentum Chart */}
              <section className="xvi-panel p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13.5px] font-semibold text-1">近 30 天项目推进动量</h2>
                  <span className="text-[11.5px] tabular-nums text-3">
                    7d 推送 {analytics?.pushCount7d ?? 0} · 30d 推送 {analytics?.pushCount30d ?? 0}
                  </span>
                </div>
                <div className="mt-4">
                  <SimpleBarChart
                    height={190}
                    data={(analytics?.activity30d ?? []).map((d) => ({
                      label: d.date.slice(5),
                      value: d.pushes + d.kpiUpdates + d.blockerEvents,
                    }))}
                  />
                </div>
              </section>

              {/* KPI History Charts */}
              {p.kpis.some((k) => (detail.kpiHistory[k.id]?.length ?? 0) > 0) && (
                <section className="xvi-panel p-4">
                  <h2 className="text-[13.5px] font-semibold text-1">KPI 演进趋势</h2>
                  <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                    {p.kpis.map((kpi) => {
                      const hist = detail.kpiHistory[kpi.id] ?? [];
                      if (hist.length === 0) return null;
                      return (
                        <div key={kpi.id} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] p-3">
                          <div className="mb-2 flex items-center justify-between text-[12px]">
                            <span className="font-medium text-1">{kpi.name}</span>
                            <span className="tabular-nums text-3">
                              目标 {kpi.targetVal} {kpi.unit}
                            </span>
                          </div>
                          <SimpleLineChart
                            height={150}
                            data={hist.map((h) => ({ label: h.recordedAt.slice(5, 10), value: h.value }))}
                          />
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Execution & Blocker Summary */}
              {analytics && (
                <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] p-3">
                    <div className="text-[11px] text-3">待办完成率</div>
                    <div className="mt-1 font-mono text-[18px] font-semibold text-1">
                      {analytics.todoDone}/{analytics.todoDone + analytics.todoOpen}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] p-3">
                    <div className="text-[11px] text-3">WIP 进行中</div>
                    <div className="mt-1 font-mono text-[18px] font-semibold text-accent">{analytics.wipDoing}</div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] p-3">
                    <div className="text-[11px] text-3">已解瓶颈</div>
                    <div className="mt-1 font-mono text-[18px] font-semibold text-ok">
                      {analytics.blockerStats.resolved}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] p-3">
                    <div className="text-[11px] text-3">瓶颈平均解决耗时</div>
                    <div className="mt-1 font-mono text-[18px] font-semibold text-1">
                      {analytics.blockerStats.avgResolveDays !== null ? `${analytics.blockerStats.avgResolveDays}d` : '—'}
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        {/* Right Sticky Inspector */}
        <aside className="space-y-4">
          {/* Properties */}
          <section className="xvi-panel p-5 text-[12px]">
            <h3 className="font-semibold text-1">项目属性</h3>
            <dl className="mt-3 space-y-2.5">
              <div className="flex justify-between gap-2">
                <dt className="text-3">负责人</dt>
                <dd className="text-right text-1" title={p.owners.join(' / ') || p.leaderEmail || undefined}>
                  {p.owners.length
                    ? p.owners.map((o) => formatDisplayName(o)).join(' / ')
                    : formatDisplayName(p.leaderEmail)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-3">所属里程碑</dt>
                <dd className="text-right">
                  {p.milestoneSlug ? (
                    <Link to={`/milestones/${encodeURIComponent(p.milestoneSlug)}`} className="text-accent hover:underline">
                      {p.milestoneSlug}
                    </Link>
                  ) : (
                    <span className="text-3">未归属</span>
                  )}
                </dd>
              </div>
              {p.workstreamName && (
                <div className="flex justify-between gap-2">
                  <dt className="text-3">业务主线</dt>
                  <dd className="text-2">{p.workstreamName}</dd>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <dt className="text-3">最近更新</dt>
                <dd className="tabular-nums text-2">{formatRelativeZh(p.lastPush)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-3">访问热度</dt>
                <dd className="tabular-nums text-2">{p.clickCount} 次</dd>
              </div>
            </dl>
          </section>

          {/* Linked Evidence & Docs */}
          <section className="xvi-panel p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-1">
                <Link2 size={13} className="text-accent" />
                关联资料与证据 ({detail.links.length})
              </h3>
              <button
                type="button"
                onClick={() => setLinkOpen(true)}
                className="text-[11px] text-3 hover:text-1"
              >
                + 挂载
              </button>
            </div>
            <div className="mt-2.5 space-y-1.5">
              {detail.links.map((lnk) => {
                const isExternal = lnk.ref.startsWith('http://') || lnk.ref.startsWith('https://');
                const href = lnk.kind === 'memory_doc' && !isExternal ? memoryDocumentUrl(lnk.ref) : lnk.ref;
                return (
                  <div
                    key={lnk.id}
                    className="group flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      {isExternal ? (
                        <a
                          href={href}
                          target="_blank"
                          rel="noreferrer"
                          className="line-clamp-2 text-[12px] font-medium leading-snug text-1 transition-colors hover:text-[var(--accent-ink)] hover:underline"
                        >
                          {lnk.title}
                          <ExternalLink size={10} className="ml-1 inline-block -translate-y-px opacity-75" />
                        </a>
                      ) : (
                        <Link
                          to={href}
                          className="line-clamp-2 text-[12px] font-medium leading-snug text-1 transition-colors hover:text-[var(--accent-ink)] hover:underline"
                        >
                          {lnk.docTitle || lnk.title}
                        </Link>
                      )}
                      <div className="mt-0.5 truncate text-[11.5px] text-3">
                        {LINK_ROLE_LABEL[lnk.role] || lnk.role} ·{' '}
                        {lnk.docUpdatedAt ? formatRelativeZh(lnk.docUpdatedAt) : LINK_KIND_LABEL[lnk.kind] || lnk.kind}
                      </div>
                    </div>
                    {!lnk.id.startsWith('auto-doc-') && (
                      <button
                        type="button"
                        onClick={() => {
                          void pmApi.deleteLink(lnk.id).then(() => {
                            toast('链接已移除');
                            void load();
                          });
                        }}
                        className="opacity-0 text-3 hover:text-danger group-hover:opacity-100"
                        aria-label="移除链接"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                );
              })}
              {detail.links.length === 0 && <p className="py-2 text-[11.5px] text-3">暂无关联文档，点击右上角挂载任意 MetaMemory 文档或外部链接。</p>}
            </div>
          </section>

          {/* Dependencies */}
          <section className="xvi-panel p-5">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-1">
                <GitBranch size={13} className="text-2" />
                上下游依赖
              </h3>
              <button type="button" onClick={() => setDepOpen(true)} className="text-[11px] text-3 hover:text-1">
                + 添加
              </button>
            </div>
            <div className="mt-2.5 space-y-2 text-[12px]">
              {detail.dependencies.upstream.length > 0 && (
                <div>
                  <div className="mb-1 text-[11.5px] font-medium text-3">依赖上游 ({detail.dependencies.upstream.length})</div>
                  {detail.dependencies.upstream.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-2 py-1">
                      <Link to={`/projects/${encodeURIComponent(d.fromProject)}`} className="truncate text-1 hover:text-1">
                        ← {d.targetName}
                      </Link>
                      <PmStatusPill status={d.targetStatus} />
                    </div>
                  ))}
                </div>
              )}
              {detail.dependencies.downstream.length > 0 && (
                <div>
                  <div className="mb-1 text-[11.5px] font-medium text-3">供给下游 ({detail.dependencies.downstream.length})</div>
                  {detail.dependencies.downstream.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-2 py-1">
                      <Link to={`/projects/${encodeURIComponent(d.toProject)}`} className="truncate text-1 hover:text-1">
                        → {d.targetName}
                      </Link>
                      <PmStatusPill status={d.targetStatus} />
                    </div>
                  ))}
                </div>
              )}
              {detail.dependencies.upstream.length === 0 && detail.dependencies.downstream.length === 0 && (
                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-[12px] text-3">暂无依赖关系</span>
                  <button
                    type="button"
                    onClick={() => setDepOpen(true)}
                    className="text-[12px] font-medium text-[var(--accent-ink)] hover:underline"
                  >
                    + 添加依赖
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Collaborators */}
          <section className="xvi-panel p-5">
            <h3 className="text-[12.5px] font-semibold text-1">协作者（人 / Agent）</h3>
            <div className="mt-2 space-y-1">
              {p.collaborators.map((c) => {
                const isHuman = c.includes('@');
                return (
                  <div key={c} className="flex items-center justify-between gap-2 py-1 text-[12px]">
                    <span className="truncate font-mono text-2">{c}</span>
                    <span className="shrink-0 rounded bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[11px] text-3">
                      {isHuman ? '成员' : 'Agent'}
                    </span>
                  </div>
                );
              })}
              {p.collaborators.length === 0 && <p className="text-[11.5px] text-3">暂无额外协作者</p>}
            </div>
            {p.hasT5tRecord && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!collabDraft.trim()) return;
                  void t5tApi
                    .setCollaborator(p.slug, 'add', collabDraft.trim())
                    .then(() => {
                      setCollabDraft('');
                      toast('协作者已添加');
                      void load();
                    })
                    .catch(() => toast('添加失败，仅负责人或管理员可操作'));
                }}
                className="mt-2.5 flex gap-1.5"
              >
                <input
                  value={collabDraft}
                  onChange={(e) => setCollabDraft(e.target.value)}
                  placeholder="邮箱或 Agent 名"
                  className="h-7 flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[11.5px] text-1"
                />
                <button
                  type="submit"
                  className="h-7 rounded border border-[var(--border-strong)] px-2 text-[11px] text-2 hover:text-1"
                >
                  添加
                </button>
              </form>
            )}
          </section>
        </aside>
      </div>

      {/* Modals */}
      <QuickPushModal
        open={pushOpen}
        projectSlug={p.slug}
        projectName={p.name}
        onClose={() => setPushOpen(false)}
        onPushed={() => {
          toast('进展已推送');
          void load();
        }}
      />

      <SimpleModal open={editMetaOpen} title="编辑项目档案与 3 大核心路径" onClose={() => setEditMetaOpen(false)}>
        <form onSubmit={(e) => void handleSaveMeta(e)} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12px] text-2">项目名称</label>
              <input
                value={metaName}
                onChange={(e) => setMetaName(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1 outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">所属里程碑</label>
              <select
                value={metaMilestone}
                onChange={(e) => setMetaMilestone(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1 outline-none focus:border-accent"
              >
                <option value="">不归属里程碑</option>
                {milestones.map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)]/60 p-3">
            <div className="text-[12px] font-medium text-[var(--accent-ink)]">
              3 CORE PATHS · 3 大核心路径
            </div>
            <div>
              <label className="mb-1 block font-mono text-[11px] text-2">GitLab 仓库路径</label>
              <input
                value={metaGitlabUrl}
                onChange={(e) => setMetaGitlabUrl(e.target.value)}
                placeholder="https://github.com/group/repo"
                className="h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[11.5px] text-1 outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[11px] text-2">项目数据路径 (Data Path)</label>
              <input
                value={metaDataPath}
                onChange={(e) => setMetaDataPath(e.target.value)}
                placeholder="/vepfs/datasets/... 或 s3://..."
                className="h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[11.5px] text-1 outline-none focus:border-accent"
              />
            </div>
            <div>
              <label className="mb-1 block font-mono text-[11px] text-2">项目文件 / 文档路径 (Doc Path)</label>
              <input
                value={metaDocPath}
                onChange={(e) => setMetaDocPath(e.target.value)}
                placeholder="/projects/xxx/README 或飞书 Wiki URL"
                className="h-8 w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[11.5px] text-1 outline-none focus:border-accent"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[12px] text-2">负责人（逗号分隔）</label>
            <input
              value={metaOwners}
              onChange={(e) => setMetaOwners(e.target.value)}
              className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12px] text-1 outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">项目介绍</label>
            <textarea
              rows={2}
              value={metaDescription}
              onChange={(e) => setMetaDescription(e.target.value)}
              placeholder="一句话说明项目核心目标、边界和产出…"
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2 text-[12.5px] text-1 outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">最新进展</label>
            <input
              value={metaLatestProgress}
              onChange={(e) => setMetaLatestProgress(e.target.value)}
              placeholder="当前已完成的核心里程碑或实验结论…"
              className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1 outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">下一步计划</label>
            <textarea
              rows={2}
              value={metaNextStep}
              onChange={(e) => setMetaNextStep(e.target.value)}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2 text-[12px] text-1 outline-none focus:border-accent"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditMetaOpen(false)} className="xvi-btn-ghost h-8 px-3 text-[12.5px]">
              取消
            </button>
            <button type="submit" className="xvi-btn-primary h-8 px-3.5 text-[12.5px]">
              保存档案
            </button>
          </div>
        </form>
      </SimpleModal>

      <SimpleModal open={archiveOpen} title={`归档项目 · ${p.name}`} onClose={() => setArchiveOpen(false)}>
        <form onSubmit={(e) => void handleArchiveProject(e)} className="space-y-3">
          <p className="text-[12.5px] leading-relaxed text-2">
            归档后该项目将从星图和活跃列表中移出，所有历史进展记录、文档链接与 KPI 数据将完整保留，随时可开启「含已归档」查看。
          </p>
          <div>
            <label className="mb-1 block text-[12px] text-2">归档原因</label>
            <input
              value={archiveReason}
              onChange={(e) => setArchiveReason(e.target.value)}
              placeholder="例如：阶段完成 / 合并至新项目 / 暂停推进"
              className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1 outline-none focus:border-[var(--border-strong)]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setArchiveOpen(false)} className="xvi-btn-ghost h-8 px-3 text-[12.5px]">
              取消
            </button>
            <button
              type="submit"
              disabled={archiving}
              className="inline-flex h-8 items-center rounded-lg bg-[var(--warn)] px-3.5 text-[12.5px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {archiving ? '归档中…' : '确认归档'}
            </button>
          </div>
        </form>
      </SimpleModal>

      <SimpleModal open={blockerOpen} title="添加项目瓶颈" onClose={() => setBlockerOpen(false)}>
        <form onSubmit={(e) => void handleAddBlocker(e)} className="space-y-3">
          <div>
            <label className="mb-1 block text-[12px] text-2">阻塞描述 *</label>
            <textarea
              required
              rows={3}
              value={blockerTitle}
              onChange={(e) => setBlockerTitle(e.target.value)}
              placeholder="明确描述卡点、影响范围与解除条件…"
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2 text-[12.5px] text-1"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12px] text-2">严重级别</label>
              <select
                value={blockerSeverity}
                onChange={(e) => setBlockerSeverity(e.target.value as BlockerSeverity)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1"
              >
                <option value="p0">P0 致命阻塞</option>
                <option value="p1">P1 重要风险</option>
                <option value="p2">P2 一般卡点</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">跟进责任人</label>
              <input
                value={blockerOwner}
                onChange={(e) => setBlockerOwner(e.target.value)}
                placeholder="邮箱或姓名"
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12px] text-1"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setBlockerOpen(false)} className="h-8 rounded-md border border-[var(--border-subtle)] px-3 text-[12px] text-2">
              取消
            </button>
            <button type="submit" className="h-8 rounded-md bg-red-500 px-3.5 text-[12px] font-medium text-white">
              确认添加
            </button>
          </div>
        </form>
      </SimpleModal>

      <SimpleModal open={kpiModalOpen} title={editingKpi ? '更新量化 KPI' : '新增项目 KPI'} onClose={() => setKpiModalOpen(false)}>
        <form onSubmit={(e) => void handleSaveKpi(e)} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12px] text-2">指标名称 *</label>
              <input
                required
                value={kpiName}
                onChange={(e) => setKpiName(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">单位</label>
              <input
                value={kpiUnit}
                onChange={(e) => setKpiUnit(e.target.value)}
                placeholder="%, Hz, cm, ms"
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-[12px] text-2">基线值</label>
              <input type="number" step="any" value={kpiBase} onChange={(e) => setKpiBase(e.target.value)} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[12px] text-1" />
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">当前值 *</label>
              <input required type="number" step="any" value={kpiCur} onChange={(e) => setKpiCur(e.target.value)} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[12px] text-1" />
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">目标值 *</label>
              <input required type="number" step="any" value={kpiTarget} onChange={(e) => setKpiTarget(e.target.value)} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[12px] text-1" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12px] text-2">优化方向</label>
              <select value={kpiDir} onChange={(e) => setKpiDir(e.target.value as KpiDirection)} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1">
                <option value="higher_is_better">越高越好</option>
                <option value="lower_is_better">越低越好</option>
                <option value="boolean">达标/未达标</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">备注/证据说明</label>
              <input value={kpiNote} onChange={(e) => setKpiNote(e.target.value)} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12px] text-1" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setKpiModalOpen(false)} className="h-8 rounded-md border border-[var(--border-subtle)] px-3 text-[12px] text-2">
              取消
            </button>
            <button type="submit" className="h-8 rounded-md bg-accent px-3.5 text-[12px] font-medium text-[var(--bg-0)]">
              保存 KPI
            </button>
          </div>
        </form>
      </SimpleModal>

      <SimpleModal open={evalOpen} title="新增验收标准" onClose={() => setEvalOpen(false)}>
        <form onSubmit={(e) => void handleAddEvaluator(e)} className="space-y-3">
          <div>
            <label className="mb-1 block text-[12px] text-2">编号 (如 E1) *</label>
            <input required value={evalId} onChange={(e) => setEvalId(e.target.value)} placeholder="E1" className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 font-mono text-[12px] text-1" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">验收描述 *</label>
            <textarea required rows={3} value={evalDesc} onChange={(e) => setEvalDesc(e.target.value)} placeholder="可客观验证的通过标准…" className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2 text-[12.5px] text-1" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEvalOpen(false)} className="h-8 rounded-md border border-[var(--border-subtle)] px-3 text-[12px] text-2">取消</button>
            <button type="submit" className="h-8 rounded-md bg-accent px-3.5 text-[12px] font-medium text-[var(--bg-0)]">添加</button>
          </div>
        </form>
      </SimpleModal>

      <SimpleModal open={linkOpen} title="挂载关联资料或外部链接" onClose={() => setLinkOpen(false)}>
        <form onSubmit={(e) => void handleAddLink(e)} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12px] text-2">链接类型</label>
              <select value={linkKind} onChange={(e) => setLinkKind(e.target.value as ProjectLinkKind)} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1">
                <option value="memory_doc">MetaMemory 文档</option>
                <option value="memory_folder">MetaMemory 目录</option>
                <option value="feishu_wiki">飞书文档 / Wiki</option>
                <option value="gitlab_repo">GitLab 仓库 / MR</option>
                <option value="dashboard">监控 / 评测看板</option>
                <option value="other">其他链接</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">资料角色</label>
              <select value={linkRole} onChange={(e) => setLinkRole(e.target.value as ProjectLinkRole)} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1">
                <option value="report">实验/进展报告</option>
                <option value="baseline">基线评测</option>
                <option value="charter">项目 Charter</option>
                <option value="inventory">工作盘点</option>
                <option value="spec">设计文档</option>
                <option value="other">其他</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">路径或 URL *</label>
            <input required value={linkRef} onChange={(e) => setLinkRef(e.target.value)} placeholder="/users/xxx/report 或 https://..." className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 font-mono text-[12px] text-1" />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">显示标题（可选）</label>
            <input value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} placeholder="留空则自动读取文档标题" className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setLinkOpen(false)} className="h-8 rounded-md border border-[var(--border-subtle)] px-3 text-[12px] text-2">取消</button>
            <button type="submit" className="h-8 rounded-md bg-accent px-3.5 text-[12px] font-medium text-[var(--bg-0)]">挂载</button>
          </div>
        </form>
      </SimpleModal>

      <SimpleModal open={depOpen} title="添加项目依赖关系" onClose={() => setDepOpen(false)}>
        <form onSubmit={(e) => void handleAddDependency(e)} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12px] text-2">方向</label>
              <select value={depDirection} onChange={(e) => setDepDirection(e.target.value as 'upstream' | 'downstream')} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1">
                <option value="upstream">本项目依赖上游</option>
                <option value="downstream">下游依赖本项目</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">类型</label>
              <select value={depType} onChange={(e) => setDepType(e.target.value as DependencyType)} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1">
                <option value="blocks">强阻塞</option>
                <option value="feeds_data">数据供给</option>
                <option value="uses_model">模型依赖</option>
                <option value="verifies">评测验收</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">关联项目 *</label>
            <select required value={depPeer} onChange={(e) => setDepPeer(e.target.value)} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1">
              <option value="">选择项目…</option>
              {allProjects.filter((x) => x.slug !== p.slug).map((x) => (
                <option key={x.slug} value={x.slug}>{x.name} ({x.slug})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">说明</label>
            <input value={depNote} onChange={(e) => setDepNote(e.target.value)} className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12px] text-1" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setDepOpen(false)} className="h-8 rounded-md border border-[var(--border-subtle)] px-3 text-[12px] text-2">取消</button>
            <button type="submit" className="h-8 rounded-md bg-accent px-3.5 text-[12px] font-medium text-[var(--bg-0)]">保存</button>
          </div>
        </form>
      </SimpleModal>
      </div>
    </div>
  );
}
