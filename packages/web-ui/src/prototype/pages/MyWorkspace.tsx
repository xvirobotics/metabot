import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Clock,
  FileText,
  FolderKanban,
  Plus,
  Send,
  ShieldAlert,
  Target,
} from 'lucide-react';
import { Link } from 'react-router';
import { pmApi, type MyWorkspaceResponse, type PmProjectSummary } from '../../lib/pm-api';
import { useRealData } from '@/data/real-data';
import { DocRow, useToast } from '@/components/shared';
import {
  CreateProjectModal,
  formatRelativeZh,
  HealthScoreBadge,
  PmStatusPill,
  QuickPushModal,
} from '@/components/pm/PmPrimitives';
import { cn } from '@/lib/utils';

type WorkspaceTab = 'mine' | 'all' | 'docs';

function KpiCard({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'default' | 'ok' | 'warn' | 'danger';
}) {
  const toneCls =
    tone === 'danger'
      ? 'text-danger'
      : tone === 'warn'
        ? 'text-warn'
        : tone === 'ok'
          ? 'text-ok'
          : 'text-1';
  return (
    <div className="xvi-panel px-4 py-3.5">
      <div className="text-[11.5px] font-medium text-3">{label}</div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className={cn('text-[22px] font-semibold tabular-nums leading-none', toneCls)}>{value}</span>
        {hint && <span className="truncate text-[11.5px] text-3">{hint}</span>}
      </div>
    </div>
  );
}

function ProjectCard({
  project,
  onQuickPush,
}: {
  project: PmProjectSummary;
  onQuickPush: (p: PmProjectSummary) => void;
}) {
  const activeBlockers = project.blockers.filter((b) => b.status === 'open');
  const firstBlocker = activeBlockers[0]?.title || project.legacyBottleneck?.text || null;

  return (
    <div className="group xvi-panel p-5 transition-colors hover:border-[var(--border-strong)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={`/projects/${encodeURIComponent(project.slug)}`}
              className="truncate text-[14px] font-semibold text-1 hover:text-1"
            >
              {project.name}
            </Link>
            <PmStatusPill status={project.status} />
            <HealthScoreBadge health={project.health} />
            {project.workstreamName && (
              <span className="rounded bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[11px] text-2">
                {project.workstreamName}
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-3">
            <span className="font-mono">{project.slug}</span>
            {project.owners.length > 0 && <span>· 负责人：{project.owners.join(' / ')}</span>}
            <span>· {formatRelativeZh(project.lastPush)}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onQuickPush(project)}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 text-[11px] font-medium text-2 transition-colors hover:border-accent hover:text-1"
        >
          <Send size={11} />
          推进展
        </button>
      </div>

      {(project.goal || project.statusText || project.summary) && (
        <p className="mt-2.5 line-clamp-2 text-[12.5px] leading-relaxed text-2">
          {project.statusText || project.goal || project.summary}
        </p>
      )}

      {project.nextStep && (
        <div className="mt-2 flex items-start gap-1.5 text-[12px] text-2">
          <span className="shrink-0 font-mono text-[11px] uppercase text-accent">NEXT</span>
          <span className="line-clamp-1">{project.nextStep}</span>
        </div>
      )}

      {firstBlocker && (
        <div className="mt-2.5 flex items-center gap-2 rounded-md border border-transparent bg-[var(--danger-soft)] px-2.5 py-1.5 text-[11.5px] text-danger">
          <ShieldAlert size={13} className="shrink-0" />
          <span className="truncate">{firstBlocker}</span>
          {project.openBlockersCount > 1 && (
            <span className="ml-auto shrink-0 font-mono text-[11px]">+{project.openBlockersCount - 1}</span>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-[var(--border-subtle)] pt-2.5 font-mono text-[11px] text-3">
        <span>
          验收 {project.evaluatorDone}/{project.evaluatorTotal}
        </span>
        {project.kpiAvgPct !== null && <span>KPI {project.kpiAvgPct}%</span>}
        <span>资料 {project.pinnedLinks.length}</span>
        {project.isStale && (
          <span className="inline-flex items-center gap-1 text-warn">
            <Clock size={11} />
            {project.staleDays !== null ? `停滞 ${project.staleDays}d` : '未推进展'}
          </span>
        )}
        <Link
          to={`/projects/${encodeURIComponent(project.slug)}`}
          className="ml-auto inline-flex items-center gap-1 text-2 hover:text-1"
        >
          进入分析室
          <ArrowRight size={11} />
        </Link>
      </div>
    </div>
  );
}

export default function MyWorkspace() {
  const toast = useToast();
  const { documents, favoriteDocuments, toggleStar } = useRealData();
  const [workspace, setWorkspace] = useState<MyWorkspaceResponse | null>(null);
  const [allProjects, setAllProjects] = useState<PmProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<WorkspaceTab>('mine');
  const [createOpen, setCreateOpen] = useState(false);
  const [pushTarget, setPushTarget] = useState<PmProjectSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ws, list] = await Promise.all([pmApi.getMyWorkspace(), pmApi.listProjects()]);
      setWorkspace(ws);
      setAllProjects(list.projects.filter((p) => p.status !== 'killed' && p.status !== 'archived'));
      if (ws.myProjects.length === 0) {
        setTab('all');
      }
    } catch {
      toast('工作台数据加载失败');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const starredIds = new Set(favoriteDocuments.map((d) => d.id));
  const displayedProjects = tab === 'mine' ? workspace?.myProjects ?? [] : allProjects.slice(0, 24);

  return (
    <div className="mx-auto max-w-[1320px] px-4 py-10 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div>
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-1">
            {workspace ? `欢迎回来，${workspace.user.name}` : '我的项目工作台'}
          </h1>
          <p className="mt-1 text-[13px] text-2">
            聚焦我正在推进的项目状态、3 大核心路径、阻塞瓶颈与近期证据文档
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/milestones"
            className="xvi-btn-ghost h-9 px-3.5 text-[12.5px]"
          >
            <Target size={13} />
            里程碑作战室
          </Link>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="xvi-btn-primary h-9 px-4 text-[12.5px]"
          >
            <Plus size={14} />
            注册项目
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard
          label="我参与的活跃项目"
          value={workspace?.summary.myProjectsCount ?? '—'}
          hint={workspace ? `其中负责 ${workspace.summary.ownedCount} 个` : undefined}
        />
        <KpiCard
          label="待解决瓶颈"
          value={workspace?.summary.openBlockersCount ?? '—'}
          tone={(workspace?.summary.openBlockersCount ?? 0) > 0 ? 'danger' : 'ok'}
          hint={workspace && workspace.summary.staleProjectsCount > 0 ? `${workspace.summary.staleProjectsCount} 个停滞 >7d` : '推进节奏正常'}
        />
        <KpiCard
          label="近 7 天进展推送"
          value={workspace?.summary.pushes7d ?? '—'}
          tone="ok"
          hint={`活跃里程碑 ${workspace?.milestones.length ?? 0} 个`}
        />
        <KpiCard
          label="我的在线 Agents"
          value={workspace ? `${workspace.summary.myAgentsOnline}/${workspace.summary.myAgentsTotal}` : '—'}
          hint="跨端执行中枢"
        />
      </div>

      {/* Main 2-column grid */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Left: projects & docs */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
            <div className="flex items-center gap-1">
              {[
                { key: 'mine' as const, label: `我的项目 (${workspace?.myProjects.length ?? 0})` },
                { key: 'all' as const, label: `全部活跃项目 (${allProjects.length})` },
                { key: 'docs' as const, label: `最近 Memory (${documents.length})` },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors',
                    tab === t.key ? 'bg-[var(--bg-3)] text-1' : 'text-3 hover:text-2',
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <Link
              to={tab === 'docs' ? '/memory' : '/projects'}
              className="inline-flex items-center gap-1 text-[12px] text-3 hover:text-1"
            >
              查看全部 <ArrowRight size={12} />
            </Link>
          </div>

          {loading ? (
            <div className="py-12 text-center font-mono text-[12px] text-3">加载工作台数据中…</div>
          ) : tab === 'docs' ? (
            <div className="mt-3 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)]">
              {documents.slice(0, 20).map((doc) => (
                <DocRow
                  key={doc.id}
                  doc={doc}
                  starred={starredIds.has(doc.id)}
                  onToggleStar={(d) => void toggleStar(d)}
                />
              ))}
            </div>
          ) : displayedProjects.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-1)] px-6 py-12 text-center">
              <FolderKanban size={24} className="mx-auto text-3" />
              <div className="mt-2 text-[14px] font-medium text-1">你名下暂时没有绑定活跃项目</div>
              <p className="mt-1 text-[12px] text-3">
                点击右上角新建项目，或切换到「全部活跃项目」认领/协作出战中的项目。
              </p>
              <button
                type="button"
                onClick={() => setTab('all')}
                className="mt-3 rounded-md border border-[var(--border-strong)] px-3 py-1.5 text-[12px] text-1 hover:border-accent hover:text-1"
              >
                浏览全部活跃项目
              </button>
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-3">
              {displayedProjects.map((project) => (
                <ProjectCard key={project.slug} project={project} onQuickPush={(p) => setPushTarget(p)} />
              ))}
            </div>
          )}
        </div>

        {/* Right rail: attention, milestones, activity */}
        <aside className="space-y-4">
          {/* Attention required */}
          <section className="xvi-panel p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-1">
                <AlertTriangle size={14} className="text-warn" />
                需要关注
              </h2>
              <span className="font-mono text-[11px] text-3">{workspace?.attentionItems.length ?? 0}</span>
            </div>
            <div className="mt-3 space-y-2">
              {(workspace?.attentionItems ?? []).slice(0, 8).map((item, idx) => (
                <Link
                  key={`${item.projectSlug}-${item.kind}-${idx}`}
                  to={`/projects/${encodeURIComponent(item.projectSlug)}`}
                  className="block rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2 transition-colors hover:border-[var(--border-strong)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12px] font-medium text-1">{item.projectName}</span>
                    <span
                      className={cn(
                        'shrink-0 font-mono text-[11px]',
                        item.severity === 'high' ? 'text-danger' : 'text-warn',
                      )}
                    >
                      {item.kind === 'blocker' ? '瓶颈' : item.kind === 'stale' ? '停滞' : item.kind === 'critical' ? '高危' : '缺目标'}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-[11.5px] text-2">{item.detail}</p>
                </Link>
              ))}
              {workspace && workspace.attentionItems.length === 0 && (
                <div className="py-4 text-center text-[12px] text-3">当前无紧急风险项</div>
              )}
            </div>
          </section>

          {/* Milestones summary */}
          <section className="xvi-panel p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-1">
                <Target size={14} className="text-accent" />
                活跃里程碑
              </h2>
              <Link to="/milestones" className="text-[11px] text-3 hover:text-1">
                全部 →
              </Link>
            </div>
            <div className="mt-3 space-y-2.5">
              {(workspace?.milestones ?? []).map((m) => (
                <Link
                  key={m.slug}
                  to={`/milestones/${encodeURIComponent(m.slug)}`}
                  className="block rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] p-3 transition-colors hover:border-accent"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[12.5px] font-semibold text-1">{m.name}</span>
                    <span className="font-mono text-[11px] text-accent">
                      {m.kpiAvgPct !== null ? `KPI ${m.kpiAvgPct}%` : `${m.projectCount} 项`}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-3 font-mono text-[11px] text-3">
                    <span>{m.projectCount} 项目</span>
                    <span className="text-ok">{m.healthyCount} 健康</span>
                    {m.riskCount > 0 && <span className="text-warn">{m.riskCount} 风险</span>}
                  </div>
                </Link>
              ))}
            </div>
          </section>

          {/* Recent timeline */}
          <section className="xvi-panel p-5">
            <h2 className="flex items-center gap-1.5 text-[13px] font-semibold text-1">
              <FileText size={14} className="text-2" />
              近期项目推进
            </h2>
            <div className="mt-3 space-y-2.5">
              {(workspace?.recentEntries ?? []).slice(0, 6).map((entry) => (
                <div key={entry.entryId} className="border-b border-[var(--border-subtle)] pb-2 last:border-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <Link
                      to={`/projects/${encodeURIComponent(entry.project)}`}
                      className="truncate font-mono font-medium text-accent hover:underline"
                    >
                      {entry.project}
                    </Link>
                    <span className="shrink-0 text-3">{formatRelativeZh(entry.createdAt)}</span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-[12px] text-2">{entry.items[0]}</p>
                </div>
              ))}
              {workspace && workspace.recentEntries.length === 0 && (
                <div className="py-3 text-center text-[12px] text-3">暂无推进记录</div>
              )}
            </div>
          </section>

          {/* Quick links */}
          <div className="grid grid-cols-2 gap-2">
            <Link
              to="/analytics"
              className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] px-3 py-2.5 text-[12px] font-medium text-2 hover:border-[var(--border-strong)] hover:text-1"
            >
              <Target size={14} className="text-accent" />
              效能分析
            </Link>
            <Link
              to="/agents"
              className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] px-3 py-2.5 text-[12px] font-medium text-2 hover:border-[var(--border-strong)] hover:text-1"
            >
              <Bot size={14} className="text-accent-3" />
              Agents
            </Link>
          </div>
        </aside>
      </div>

      <CreateProjectModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        milestones={workspace?.milestones ?? []}
        onCreated={() => {
          toast('项目已创建');
          void load();
        }}
      />

      {pushTarget && (
        <QuickPushModal
          open={Boolean(pushTarget)}
          projectSlug={pushTarget.slug}
          projectName={pushTarget.name}
          onClose={() => setPushTarget(null)}
          onPushed={() => {
            toast('进展已推送');
            void load();
          }}
        />
      )}
    </div>
  );
}
