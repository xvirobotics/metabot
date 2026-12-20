import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  GitBranch,
  LayoutGrid,
  Plus,
  ShieldAlert,
  Table2,
  Trash2,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  pmApi,
  type DependencyType,
  type KpiDirection,
  type PmMilestoneDetail,
  type PmMilestoneSummary,
  type PmProjectSummary,
  type ProjectKpi,
} from '../../lib/pm-api';
import { memoryDocumentUrl } from '../../lib/memory-link';
import { useToast } from '@/components/shared/useToast';
import {
  CreateProjectModal,
  formatRelativeZh,
  HealthScoreBadge,
  KpiProgressBar,
  PmStatusPill,
  SimpleModal,
} from '@/components/pm/PmPrimitives';
import ProjectsSubNav from '@/components/pm/ProjectsSubNav';
import { formatDisplayName } from '@/lib/display-name';
import { cn } from '@/lib/utils';

type MilestoneView = 'swimlanes' | 'matrix' | 'dependencies';

const DEP_LABELS: Record<DependencyType, { label: string; cls: string }> = {
  blocks: { label: '强阻塞', cls: 'border-transparent bg-[var(--danger-soft)] text-danger' },
  feeds_data: { label: '数据供给', cls: 'border-[var(--border-subtle)] bg-[var(--bg-2)] text-1' },
  uses_model: { label: '模型依赖', cls: 'border-[var(--border-subtle)] bg-[var(--bg-2)] text-2' },
  verifies: { label: '评测验收', cls: 'border-transparent bg-[var(--ok-soft)] text-ok' },
};

function MilestoneProjectCard({ project }: { project: PmProjectSummary }) {
  const primaryLink = project.pinnedLinks[0];
  return (
    <article className="xvi-panel xvi-panel-interactive flex flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <Link
            to={`/projects/${encodeURIComponent(project.slug)}`}
            className="block text-[15px] font-semibold leading-snug text-1 [text-wrap:pretty] hover:underline"
          >
            {project.name}
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <PmStatusPill status={project.status} />
            <HealthScoreBadge health={project.health} compact />
            {project.optional && (
              <span className="rounded-full bg-[var(--bg-2)] px-2 py-0.5 text-[11px] font-medium text-3">可选</span>
            )}
          </div>
          <div className="mt-1.5 text-[12px] text-2" title={project.owners.join(' / ') || project.leaderEmail || undefined}>
            <span className="text-3">负责人 · </span>
            {project.owners.length
              ? project.owners.map((o) => formatDisplayName(o)).join(' / ')
              : formatDisplayName(project.leaderEmail)}
          </div>
        </div>
        <span className="shrink-0 text-[12px] text-3">
          {project.inventoryDate || formatRelativeZh(project.lastPush)}
        </span>
      </div>

      <div className="mt-3 flex-1 space-y-2.5 text-[13px]">
        <div>
          <span className="text-[12px] font-medium text-3">当前状态</span>
          <p className="mt-0.5 line-clamp-2 leading-relaxed text-1">
            {project.statusText || project.goal || '暂未填写状态说明'}
          </p>
        </div>
        {project.summary && (
          <div>
            <span className="text-[12px] font-medium text-3">项目简介</span>
            <p className="mt-0.5 line-clamp-3 leading-relaxed text-2">{project.summary}</p>
          </div>
        )}
        {project.nextStep && (
          <div>
            <span className="text-[12px] font-medium text-3">下一步</span>
            <p className="mt-0.5 line-clamp-2 leading-relaxed text-2">{project.nextStep}</p>
          </div>
        )}
      </div>

      {project.openBlockersCount > 0 && (
        <div className="mt-3 flex items-center gap-1.5 rounded-lg bg-[var(--danger-soft)] px-2.5 py-1.5 text-[12.5px] text-danger">
          <ShieldAlert size={12} className="shrink-0" />
          <span className="truncate">
            {project.blockers.find((b) => b.status === 'open')?.title || project.legacyBottleneck?.text}
          </span>
        </div>
      )}

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-[11.5px]">
        {primaryLink ? (
          <Link
            to={primaryLink.kind === 'memory_doc' ? memoryDocumentUrl(primaryLink.ref) : `/projects/${encodeURIComponent(project.slug)}`}
            className="min-w-0 truncate text-[12.5px] text-[var(--accent-ink)] hover:underline"
            title={primaryLink.ref}
          >
            {primaryLink.docTitle || primaryLink.title}
          </Link>
        ) : (
          <span className="text-3">暂无关联资料</span>
        )}
        <Link
          to={`/projects/${encodeURIComponent(project.slug)}`}
          className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-2 hover:text-1"
        >
          详情 <ArrowRight size={11} />
        </Link>
      </div>
    </article>
  );
}

export default function Milestones({ defaultSlug }: { defaultSlug?: string }) {
  const { slug: routeSlug } = useParams<{ slug?: string }>();
  const navigate = useNavigate();
  const toast = useToast();

  const [milestones, setMilestones] = useState<PmMilestoneSummary[]>([]);
  const [detail, setDetail] = useState<PmMilestoneDetail | null>(null);
  const [view, setView] = useState<MilestoneView>('swimlanes');
  const [loading, setLoading] = useState(true);

  const [createMilestoneOpen, setCreateMilestoneOpen] = useState(false);
  const [newMsSlug, setNewMsSlug] = useState('');
  const [newMsName, setNewMsName] = useState('');
  const [newMsTimeframe, setNewMsTimeframe] = useState('');
  const [newMsSummary, setNewMsSummary] = useState('');
  const [newMsWorkstreams, setNewMsWorkstreams] = useState('Data, Model, Infra, Benchmark');

  const [createProjectOpen, setCreateProjectOpen] = useState(false);
  const [editingKpi, setEditingKpi] = useState<ProjectKpi | null>(null);
  const [kpiCurrentDraft, setKpiCurrentDraft] = useState('');
  const [kpiNoteDraft, setKpiNoteDraft] = useState('');

  const [addKpiOpen, setAddKpiOpen] = useState(false);
  const [newKpiName, setNewKpiName] = useState('');
  const [newKpiUnit, setNewKpiUnit] = useState('');
  const [newKpiTarget, setNewKpiTarget] = useState('');
  const [newKpiCurrent, setNewKpiCurrent] = useState('');
  const [newKpiDir, setNewKpiDir] = useState<KpiDirection>('higher_is_better');

  const [depFrom, setDepFrom] = useState('');
  const [depTo, setDepTo] = useState('');
  const [depType, setDepType] = useState<DependencyType>('blocks');
  const [depNote, setDepNote] = useState('');

  const activeSlug = routeSlug || defaultSlug || milestones[0]?.slug || 'milestone-1';

  const loadAll = useCallback(
    async (targetSlug?: string) => {
      setLoading(true);
      try {
        const listRes = await pmApi.listMilestones();
        setMilestones(listRes.milestones);
        const resolvedSlug = targetSlug || routeSlug || defaultSlug || listRes.milestones[0]?.slug;
        if (resolvedSlug) {
          const d = await pmApi.getMilestoneDetail(resolvedSlug);
          setDetail(d);
        } else {
          setDetail(null);
        }
      } catch {
        toast('里程碑数据读取失败');
      } finally {
        setLoading(false);
      }
    },
    [defaultSlug, routeSlug, toast],
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const flatProjects = useMemo(() => {
    if (!detail) return [];
    return [...detail.workstreams.flatMap((w) => w.projects), ...detail.unassignedProjects];
  }, [detail]);

  const projectMap = useMemo(() => new Map(flatProjects.map((p) => [p.slug, p])), [flatProjects]);

  const handleCreateMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const workstreams = newMsWorkstreams
        .split(/[,，\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((name) => ({ name }));
      const created = await pmApi.createMilestone({
        slug: newMsSlug,
        name: newMsName,
        timeframe: newMsTimeframe || undefined,
        summary: newMsSummary || undefined,
        workstreams,
      });
      setCreateMilestoneOpen(false);
      setNewMsSlug('');
      setNewMsName('');
      setNewMsTimeframe('');
      setNewMsSummary('');
      toast('里程碑已创建');
      navigate(`/milestones/${encodeURIComponent(created.slug)}`);
      await loadAll(created.slug);
    } catch {
      toast('里程碑创建失败，请检查标识是否重复');
    }
  };

  const handleSaveKpi = async () => {
    if (!editingKpi) return;
    const val = Number(kpiCurrentDraft);
    if (!Number.isFinite(val)) return;
    try {
      await pmApi.updateKpi(editingKpi.id, { currentVal: val, note: kpiNoteDraft.trim() || undefined });
      setEditingKpi(null);
      toast('指标值已更新并记录历史');
      await loadAll(activeSlug);
    } catch {
      toast('指标更新失败');
    }
  };

  const handleAddKpi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !newKpiName.trim()) return;
    try {
      await pmApi.createMilestoneKpi(detail.slug, {
        name: newKpiName.trim(),
        unit: newKpiUnit.trim(),
        currentVal: newKpiCurrent ? Number(newKpiCurrent) : 0,
        targetVal: newKpiTarget ? Number(newKpiTarget) : 100,
        baselineVal: 0,
        direction: newKpiDir,
      });
      setAddKpiOpen(false);
      setNewKpiName('');
      setNewKpiUnit('');
      setNewKpiCurrent('');
      setNewKpiTarget('');
      toast('已添加里程碑指标');
      await loadAll(detail.slug);
    } catch {
      toast('添加指标失败');
    }
  };

  const handleAddDependency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depFrom || !depTo || depFrom === depTo) return;
    try {
      await pmApi.createDependency({ fromProject: depFrom, toProject: depTo, depType, note: depNote.trim() || undefined });
      setDepNote('');
      toast('依赖关系已添加');
      await loadAll(activeSlug);
    } catch {
      toast('添加依赖失败');
    }
  };

  return (
    <div className="min-h-full bg-[var(--bg-0)]">
      <ProjectsSubNav />
      <div className="mx-auto max-w-[1320px] px-4 py-8 sm:px-6">
      {/* Milestone switcher bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {milestones.map((m) => (
            <button
              key={m.slug}
              type="button"
              onClick={() => navigate(`/milestones/${encodeURIComponent(m.slug)}`)}
              className={cn(
                'rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors',
                detail?.slug === m.slug
                  ? 'bg-[var(--bg-3)] text-1'
                  : 'text-3 hover:bg-[var(--bg-1)] hover:text-2',
              )}
            >
              {m.name}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCreateMilestoneOpen(true)}
            className="xvi-btn-ghost h-8 px-3 text-[12px]"
          >
            <Plus size={13} /> 新建里程碑
          </button>
          <button
            type="button"
            onClick={() => setCreateProjectOpen(true)}
            className="xvi-btn-primary h-8 px-3.5 text-[12px]"
          >
            <Plus size={13} /> 注册项目
          </button>
        </div>
      </div>

      {loading && !detail ? (
        <div className="py-16 text-center text-[13px] text-3">加载里程碑数据中…</div>
      ) : !detail ? (
        <div className="py-16 text-center text-[13px] text-3">暂无里程碑，请点击右上角新建。</div>
      ) : (
        <>
          {/* Header & Charter links */}
          <div className="mt-5 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                                {detail.timeframe && (
                  <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--accent-ink)]">
                    {detail.timeframe}
                  </span>
                )}
                <span className="text-[12px] tabular-nums text-3">
                  {detail.projectCount} 个项目 · 平均健康分 {detail.avgHealthScore} · {detail.openBlockersCount} 未解瓶颈
                </span>
              </div>
              <h1 className="mt-2.5 text-[26px] font-semibold tracking-[-0.02em] text-1">{detail.name}</h1>
              {detail.summary && <p className="mt-1 max-w-[780px] text-[13.5px] text-2">{detail.summary}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {detail.inventoryPath && (
                <Link
                  to={memoryDocumentUrl(detail.inventoryPath)}
                  className="inline-flex h-8 items-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] px-3 text-[12px] text-2 hover:border-accent hover:text-1"
                >
                  工作盘点文档
                </Link>
              )}
              {detail.charterUrl && (
                <a
                  href={detail.charterUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] px-3 text-[12px] text-2 hover:border-accent hover:text-1"
                >
                  飞书 Charter <ExternalLink size={12} />
                </a>
              )}
            </div>
          </div>

          {/* Quantitative Milestone KPIs */}
          <section className="mt-5">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="vis-label font-sans">
                核心量化目标（点击卡片更新当前值）
              </h2>
              <button
                type="button"
                onClick={() => setAddKpiOpen(true)}
                className="inline-flex items-center gap-1 text-[11.5px] text-3 hover:text-1"
              >
                <Plus size={12} /> 添加指标
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {detail.kpis.map((kpi) => (
                <KpiProgressBar
                  key={kpi.id}
                  kpi={kpi}
                  onEdit={() => {
                    setEditingKpi(kpi);
                    setKpiCurrentDraft(kpi.currentVal !== null ? String(kpi.currentVal) : '');
                    setKpiNoteDraft(kpi.note || '');
                  }}
                />
              ))}
            </div>
          </section>

          {/* View Switcher */}
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-2.5">
            <div className="flex items-center gap-1">
              {[
                { id: 'swimlanes' as const, label: '主线泳道', icon: LayoutGrid },
                { id: 'matrix' as const, label: '对比矩阵', icon: Table2 },
                { id: 'dependencies' as const, label: `跨项目依赖 (${detail.dependencies.length})`, icon: GitBranch },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors',
                    view === id ? 'bg-[var(--bg-3)] text-1' : 'text-3 hover:text-2',
                  )}
                >
                  <Icon size={13} />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* View 1: Swimlanes */}
          {view === 'swimlanes' && (
            <div className="mt-6 grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[...detail.workstreams, ...(detail.unassignedProjects.length > 0 ? [{ id: '__other', name: '其他归属项目', slug: '', projects: detail.unassignedProjects }] : [])].map((ws) => (
                <section key={ws.id} className="rounded-2xl bg-[var(--bg-1)] p-3">
                  <div className="mb-3 flex items-center justify-between px-1">
                    <h2 className="text-[15px] font-semibold text-1">{ws.name}</h2>
                    <span className="rounded-full bg-[var(--bg-elev)] px-2 py-0.5 text-[12px] font-medium tabular-nums text-2">
                      {ws.projects.length}
                    </span>
                  </div>
                  <div className="space-y-3">
                    {ws.projects.map((project) => (
                      <MilestoneProjectCard key={project.slug} project={project} />
                    ))}
                    {ws.projects.length === 0 && (
                      <button
                        type="button"
                        onClick={() => setCreateProjectOpen(true)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border-strong)] px-3 py-6 text-[13px] text-3 transition-colors hover:border-[var(--accent)] hover:text-[var(--accent-ink)]"
                      >
                        <Plus size={14} /> 暂无项目，登记一个
                      </button>
                    )}
                  </div>
                </section>
              ))}
            </div>
          )}

          {/* View 2: High-Density Matrix */}
          {view === 'matrix' && (
            <div className="mt-4 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)]">
              <table className="w-full min-w-[820px] border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-2)] text-[11px] font-medium text-3">
                    <th className="px-3.5 py-2.5">项目</th>
                    <th className="px-3 py-2.5">主线</th>
                    <th className="px-3 py-2.5">状态</th>
                    <th className="px-3 py-2.5">健康分</th>
                    <th className="px-3 py-2.5">负责人</th>
                    <th className="px-3 py-2.5">当前状态 / 下一步</th>
                    <th className="px-3 py-2.5">瓶颈</th>
                    <th className="px-3 py-2.5 text-right">资料日期</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {flatProjects.map((p) => (
                    <tr key={p.slug} className="hover:bg-[var(--bg-2)]">
                      <td className="px-3.5 py-2.5 font-medium text-1">
                        <Link to={`/projects/${encodeURIComponent(p.slug)}`} className="hover:text-1">
                          {p.name}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-[12.5px] text-2">{p.workstreamName || '—'}</td>
                      <td className="px-3 py-2.5">
                        <PmStatusPill status={p.status} />
                      </td>
                      <td className="px-3 py-2.5">
                        <HealthScoreBadge health={p.health} compact />
                      </td>
                      <td className="px-3 py-2.5 text-2">{p.owners.join(' / ') || p.leaderEmail || '未分配'}</td>
                      <td className="max-w-[300px] px-3 py-2.5 text-2">
                        <div className="line-clamp-1 text-1">{p.statusText || p.goal || '—'}</div>
                        {p.nextStep && <div className="line-clamp-1 text-[11px] text-3">下一步：{p.nextStep}</div>}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px]">
                        {p.openBlockersCount > 0 ? (
                          <span className="text-danger">{p.openBlockersCount} 未解</span>
                        ) : (
                          <span className="text-3">0</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[11px] text-3">
                        {p.inventoryDate || formatRelativeZh(p.lastPush)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* View 3: Cross-project Dependencies */}
          {view === 'dependencies' && (
            <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="space-y-2.5">
                {detail.dependencies.map((dep) => {
                  const fromProj = projectMap.get(dep.fromProject);
                  const toProj = projectMap.get(dep.toProject);
                  const meta = DEP_LABELS[dep.depType];
                  const upstreamRisk =
                    fromProj && (fromProj.health.grade === 'risk' || fromProj.health.grade === 'critical' || fromProj.openBlockersCount > 0);
                  return (
                    <div
                      key={dep.id}
                      className={cn(
                        'flex flex-wrap items-center gap-3 rounded-lg border bg-[var(--bg-1)] px-4 py-3',
                        upstreamRisk ? 'border-transparent' : 'border-[var(--border-subtle)]',
                      )}
                    >
                      <Link
                        to={`/projects/${encodeURIComponent(dep.fromProject)}`}
                        className="font-medium text-1 hover:text-1"
                      >
                        {fromProj?.name || dep.fromProject}
                      </Link>
                      {fromProj && <HealthScoreBadge health={fromProj.health} compact />}
                      <span className={cn('rounded-full border px-2 py-0.5 text-[11px] font-medium', meta.cls)}>
                        {meta.label} →
                      </span>
                      <Link
                        to={`/projects/${encodeURIComponent(dep.toProject)}`}
                        className="font-medium text-1 hover:text-1"
                      >
                        {toProj?.name || dep.toProject}
                      </Link>
                      {dep.note && <span className="text-[12px] text-2">· {dep.note}</span>}
                      <button
                        type="button"
                        onClick={() => {
                          void pmApi.deleteDependency(dep.id).then(() => {
                            toast('依赖已移除');
                            void loadAll(detail.slug);
                          });
                        }}
                        aria-label="删除依赖"
                        className="ml-auto rounded p-1 text-3 hover:bg-[var(--bg-3)] hover:text-danger"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })}
                {detail.dependencies.length === 0 && (
                  <div className="rounded-lg border border-dashed border-[var(--border-subtle)] py-10 text-center text-[12.5px] text-3">
                    暂未配置跨项目依赖关系
                  </div>
                )}
              </div>

              <form
                onSubmit={(e) => void handleAddDependency(e)}
                className="h-fit xvi-panel p-5 space-y-3"
              >
                <h3 className="text-[13px] font-semibold text-1">添加依赖链路</h3>
                <div>
                  <label className="mb-1 block text-[11.5px] text-2">上游项目（提供方 / 阻塞源）</label>
                  <select
                    value={depFrom}
                    onChange={(e) => setDepFrom(e.target.value)}
                    required
                    className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1"
                  >
                    <option value="">选择上游项目…</option>
                    {flatProjects.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name} ({p.slug})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] text-2">依赖类型</label>
                  <select
                    value={depType}
                    onChange={(e) => setDepType(e.target.value as DependencyType)}
                    className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1"
                  >
                    <option value="blocks">强阻塞 (blocks)</option>
                    <option value="feeds_data">数据供给 (feeds_data)</option>
                    <option value="uses_model">模型依赖 (uses_model)</option>
                    <option value="verifies">评测验收 (verifies)</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] text-2">下游项目（消费方 / 被阻塞）</label>
                  <select
                    value={depTo}
                    onChange={(e) => setDepTo(e.target.value)}
                    required
                    className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1"
                  >
                    <option value="">选择下游项目…</option>
                    {flatProjects.map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name} ({p.slug})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11.5px] text-2">接口 / 依赖说明</label>
                  <input
                    value={depNote}
                    onChange={(e) => setDepNote(e.target.value)}
                    placeholder="如 提供 50Hz 闭环动作接口"
                    className="h-8 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 text-[12px] text-1"
                  />
                </div>
                <button
                  type="submit"
                  className="h-8 w-full rounded-md bg-accent text-[12px] font-medium text-[var(--bg-0)]"
                >
                  添加依赖
                </button>
              </form>
            </div>
          )}
        </>
      )}

      {/* Edit Milestone KPI modal */}
      <SimpleModal
        open={Boolean(editingKpi)}
        title={`更新指标 · ${editingKpi?.name ?? ''}`}
        subtitle={editingKpi ? `目标值：${editingKpi.targetVal ?? '—'} ${editingKpi.unit}` : undefined}
        onClose={() => setEditingKpi(null)}
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-[12px] text-2">最新数值 ({editingKpi?.unit})</label>
            <input
              type="number"
              step="any"
              value={kpiCurrentDraft}
              onChange={(e) => setKpiCurrentDraft(e.target.value)}
              className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 font-mono text-[13px] text-1"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">变更说明 / 证据备注</label>
            <input
              value={kpiNoteDraft}
              onChange={(e) => setKpiNoteDraft(e.target.value)}
              placeholder="如 eval64 评测结果更新"
              className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingKpi(null)}
              className="h-8 rounded-md border border-[var(--border-subtle)] px-3 text-[12px] text-2"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void handleSaveKpi()}
              className="h-8 rounded-md bg-accent px-3.5 text-[12px] font-medium text-[var(--bg-0)]"
            >
              保存更新
            </button>
          </div>
        </div>
      </SimpleModal>

      {/* Add KPI Modal */}
      <SimpleModal open={addKpiOpen} title="添加里程碑量化指标" onClose={() => setAddKpiOpen(false)}>
        <form onSubmit={(e) => void handleAddKpi(e)} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12px] text-2">指标名称 *</label>
              <input
                required
                value={newKpiName}
                onChange={(e) => setNewKpiName(e.target.value)}
                placeholder="如 真机闭环成功率"
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">单位</label>
              <input
                value={newKpiUnit}
                onChange={(e) => setNewKpiUnit(e.target.value)}
                placeholder="%, Hz, cm, 条"
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-[12px] text-2">当前值</label>
              <input
                type="number"
                step="any"
                value={newKpiCurrent}
                onChange={(e) => setNewKpiCurrent(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[12px] text-1"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">目标值 *</label>
              <input
                required
                type="number"
                step="any"
                value={newKpiTarget}
                onChange={(e) => setNewKpiTarget(e.target.value)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 font-mono text-[12px] text-1"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">方向</label>
              <select
                value={newKpiDir}
                onChange={(e) => setNewKpiDir(e.target.value as KpiDirection)}
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-1"
              >
                <option value="higher_is_better">越高越好</option>
                <option value="lower_is_better">越低越好</option>
                <option value="boolean">达成/未达成</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddKpiOpen(false)}
              className="h-8 rounded-md border border-[var(--border-subtle)] px-3 text-[12px] text-2"
            >
              取消
            </button>
            <button
              type="submit"
              className="h-8 rounded-md bg-accent px-3.5 text-[12px] font-medium text-[var(--bg-0)]"
            >
              添加指标
            </button>
          </div>
        </form>
      </SimpleModal>

      {/* Create Milestone Modal */}
      <SimpleModal open={createMilestoneOpen} title="新建里程碑" onClose={() => setCreateMilestoneOpen(false)}>
        <form onSubmit={(e) => void handleCreateMilestone(e)} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[12px] text-2">标识 (slug) *</label>
              <input
                required
                value={newMsSlug}
                onChange={(e) => setNewMsSlug(e.target.value)}
                placeholder="milestone-2"
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 font-mono text-[12px] text-1"
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] text-2">时间周期</label>
              <input
                value={newMsTimeframe}
                onChange={(e) => setNewMsTimeframe(e.target.value)}
                placeholder="2027 H2"
                className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">里程碑名称 *</label>
            <input
              required
              value={newMsName}
              onChange={(e) => setNewMsName(e.target.value)}
              placeholder="Milestone-2 · 规模化泛化"
              className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12.5px] text-1"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">目标描述</label>
            <textarea
              rows={2}
              value={newMsSummary}
              onChange={(e) => setNewMsSummary(e.target.value)}
              className="w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2 text-[12px] text-1"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-2">初始主线（逗号分隔）</label>
            <input
              value={newMsWorkstreams}
              onChange={(e) => setNewMsWorkstreams(e.target.value)}
              className="h-9 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 text-[12px] text-1"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreateMilestoneOpen(false)}
              className="xvi-btn-ghost h-8 px-3 text-[12px]"
            >
              取消
            </button>
            <button
              type="submit"
              className="xvi-btn-primary h-8 px-3.5 text-[12px]"
            >
              创建里程碑
            </button>
          </div>
        </form>
      </SimpleModal>

      <CreateProjectModal
        open={createProjectOpen}
        onClose={() => setCreateProjectOpen(false)}
        milestones={milestones}
        defaultMilestoneSlug={detail?.slug}
        onCreated={() => {
          toast('项目已创建');
          void loadAll(detail?.slug);
        }}
      />
      </div>
    </div>
  );
}
