import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronRight,
  Clock,
  Database,
  FileText,
  GitBranch,
  ListTree,
  Plus,
  Search,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Table2,
  Users,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import type { ProjectStatus } from '../../lib/api';
import { pmApi, type PmMilestoneSummary, type PmProjectSummary } from '../../lib/pm-api';
import { useRealData } from '@/data/real-data';
import { useToast } from '@/components/shared/useToast';
import {
  CreateProjectModal,
  formatRelativeZh,
  HealthScoreBadge,
  PmStatusPill,
  QuickPushModal,
} from '@/components/pm/PmPrimitives';
import ProjectsSubNav from '@/components/pm/ProjectsSubNav';
import PageSkeleton from '@/components/shared/PageSkeleton';
import { formatDisplayName } from '@/lib/display-name';
import { cn } from '@/lib/utils';

type ViewMode = 'table' | 'tree' | 'owner';
type SortKey = 'health' | 'lastPush' | 'blockers' | 'name';

interface TreeNode {
  project: PmProjectSummary;
  children: TreeNode[];
  subtreeCount: number;
  subtreeBlockers: number;
  subtreeRisk: number;
}

function buildTree(projects: PmProjectSummary[]): TreeNode[] {
  const bySlug = new Map(projects.map((p) => [p.slug, p]));
  const childMap = new Map<string, PmProjectSummary[]>();
  const roots: PmProjectSummary[] = [];

  for (const p of projects) {
    if (p.parentSlug && bySlug.has(p.parentSlug)) {
      const list = childMap.get(p.parentSlug) ?? [];
      list.push(p);
      childMap.set(p.parentSlug, list);
    } else {
      roots.push(p);
    }
  }

  const visit = (p: PmProjectSummary): TreeNode => {
    const children = (childMap.get(p.slug) ?? []).map(visit);
    const subtreeCount = 1 + children.reduce((s, c) => s + c.subtreeCount, 0);
    const subtreeBlockers = p.openBlockersCount + children.reduce((s, c) => s + c.subtreeBlockers, 0);
    const isRisk = p.health.grade === 'risk' || p.health.grade === 'critical' ? 1 : 0;
    const subtreeRisk = isRisk + children.reduce((s, c) => s + c.subtreeRisk, 0);
    return { project: p, children, subtreeCount, subtreeBlockers, subtreeRisk };
  };

  return roots.map(visit);
}

function useIsMobile(maxWidth = 767): boolean {
  const [mobile, setMobile] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia(`(max-width: ${maxWidth}px)`).matches;
  });
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const onChange = () => setMobile(mq.matches);
    onChange();
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [maxWidth]);
  return mobile;
}

export default function Projects() {
  const toast = useToast();
  const isMobile = useIsMobile();
  const { currentUser } = useRealData();
  const [projects, setProjects] = useState<PmProjectSummary[]>([]);
  const [milestones, setMilestones] = useState<PmMilestoneSummary[]>([]);
  const [loading, setLoading] = useState(true);

  const [view, setView] = useState<ViewMode>('table');
  const [onlyMine, setOnlyMine] = useState(false);
  const [onlyRisk, setOnlyRisk] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ProjectStatus | 'all'>('all');
  const [milestoneFilter, setMilestoneFilter] = useState<string>('all');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('lastPush');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [collapsedTree, setCollapsedTree] = useState<Set<string>>(new Set());

  const [createOpen, setCreateOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true);
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);
  const [pushTarget, setPushTarget] = useState<PmProjectSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, mRes] = await Promise.all([
        pmApi.listProjects({ activeOnly: !showInactive }),
        pmApi.listMilestones(),
      ]);
      setProjects(pRes.projects);
      setMilestones(mRes.milestones);
    } catch {
      toast('项目列表加载失败');
    } finally {
      setLoading(false);
    }
  }, [showInactive, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const myEmail = currentUser.email.toLowerCase();
    const myLocal = myEmail.split('@')[0];

    const list = projects.filter((p) => {
      const inactive = p.status === 'killed' || p.status === 'archived';
      if (!showInactive && inactive) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (milestoneFilter !== 'all' && (p.milestoneSlug ?? '__none__') !== milestoneFilter) return false;
      if (onlyRisk && p.health.grade !== 'risk' && p.health.grade !== 'critical' && p.openBlockersCount === 0 && !p.isStale) {
        return false;
      }
      if (onlyMine) {
        const hit =
          (p.leaderEmail?.toLowerCase() ?? '') === myEmail ||
          p.owners.some((o) => o.toLowerCase() === myEmail || (myLocal && o.toLowerCase() === myLocal)) ||
          p.collaborators.some((c) => c.toLowerCase() === myEmail);
        if (!hit) return false;
      }
      if (q) {
        const hay = `${p.name} ${p.slug} ${p.description ?? ''} ${p.latestProgress ?? ''} ${p.gitlabUrl ?? ''} ${p.dataPath ?? ''} ${p.docPath ?? ''} ${p.goal ?? ''} ${p.summary ?? ''} ${p.statusText ?? ''} ${p.owners.join(' ')} ${p.leaderEmail ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortKey === 'health') return a.health.score - b.health.score;
      if (sortKey === 'blockers') return b.openBlockersCount - a.openBlockersCount || a.health.score - b.health.score;
      if (sortKey === 'name') return a.name.localeCompare(b.name);
      return (b.lastPush ?? '').localeCompare(a.lastPush ?? '') || b.health.score - a.health.score;
    });
    return sorted;
  }, [currentUser.email, milestoneFilter, onlyMine, onlyRisk, projects, query, showInactive, sortKey, statusFilter]);

  const activeStats = useMemo(() => {
    const active = projects.filter((p) => p.status !== 'killed' && p.status !== 'archived');
    return {
      active: active.length,
      healthy: active.filter((p) => p.health.grade === 'healthy').length,
      risk: active.filter((p) => p.health.grade === 'risk' || p.health.grade === 'critical').length,
      stale: active.filter((p) => p.isStale).length,
      blockers: active.reduce((s, p) => s + p.openBlockersCount, 0),
    };
  }, [projects]);

  const treeNodes = useMemo(() => buildTree(filtered), [filtered]);

  const ownerGroups = useMemo(() => {
    const map = new Map<string, PmProjectSummary[]>();
    for (const p of filtered) {
      const owners = p.owners.length > 0 ? p.owners : [p.leaderEmail || '未分配'];
      for (const owner of owners) {
        const list = map.get(owner) ?? [];
        list.push(p);
        map.set(owner, list);
      }
    }
    return [...map.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  }, [filtered]);

  const toggleTree = (slug: string) => {
    setCollapsedTree((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const renderTreeNode = (node: TreeNode, depth: number) => {
    const p = node.project;
    const hasChildren = node.children.length > 0;
    const expanded = !collapsedTree.has(p.slug);
    return (
      <div key={p.slug}>
        <div
          style={{ marginLeft: depth * 20 }}
          className="flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] px-3 py-2.5 hover:border-[var(--border-strong)]"
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={() => toggleTree(p.slug)}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-3 hover:bg-[var(--bg-3)] hover:text-1"
            >
              <ChevronRight size={14} className={cn('transition-transform', expanded && 'rotate-90')} />
            </button>
          ) : (
            <span className="w-5 shrink-0" />
          )}
          <PmStatusPill status={p.status} />
          <HealthScoreBadge health={p.health} compact />
          <Link
            to={`/projects/${encodeURIComponent(p.slug)}`}
            className="min-w-[140px] truncate text-[13.5px] font-medium text-1 hover:text-1"
          >
            {p.name}
          </Link>
          <span className="hidden min-w-0 flex-1 truncate text-[12px] text-2 sm:inline">
            {p.statusText || p.goal || p.summary || '—'}
          </span>
          {hasChildren && (
            <span className="hidden shrink-0 rounded bg-[var(--bg-3)] px-2 py-0.5 font-mono text-[11px] text-2 md:inline">
              子树 {node.subtreeCount} 项
              {node.subtreeRisk > 0 ? ` · ${node.subtreeRisk} 风险` : ''}
              {node.subtreeBlockers > 0 ? ` · ${node.subtreeBlockers} 瓶颈` : ''}
            </span>
          )}
          <span className="hidden w-[120px] shrink-0 truncate text-right text-[11.5px] text-3 lg:inline">
            {p.owners[0] || p.leaderEmail || '未分配'}
          </span>
        </div>
        {hasChildren && expanded && (
          <div className="mt-1.5 space-y-1.5">{node.children.map((c) => renderTreeNode(c, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-full bg-[var(--bg-0)]">
      <ProjectsSubNav />
      <div className="mx-auto max-w-[1320px] px-4 py-8 sm:px-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-5">
          <div className="min-w-0">
            <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-1">全部项目</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px] text-2">
              <span className="whitespace-nowrap">
                活跃 <span className="font-semibold tabular-nums text-1">{activeStats.active}</span>
              </span>
              <span className="whitespace-nowrap">
                健康{' '}
                <span className={cn('font-medium tabular-nums', activeStats.healthy > 0 ? 'text-ok' : 'text-3')}>
                  {activeStats.healthy}
                </span>
              </span>
              <span className="whitespace-nowrap">
                风险{' '}
                <span className={cn('font-medium tabular-nums', activeStats.risk > 0 ? 'text-warn' : 'text-3')}>
                  {activeStats.risk}
                </span>
              </span>
              <span className="whitespace-nowrap">
                未解瓶颈{' '}
                <span className={cn('font-medium tabular-nums', activeStats.blockers > 0 ? 'text-danger' : 'text-3')}>
                  {activeStats.blockers}
                </span>
              </span>
              <span className="whitespace-nowrap">
                停滞 (&gt;7 天){' '}
                <span className={cn('font-medium tabular-nums', activeStats.stale > 0 ? 'text-warn' : 'text-3')}>
                  {activeStats.stale}
                </span>
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="xvi-btn-primary h-9 shrink-0 whitespace-nowrap px-4 text-[12.5px]"
          >
            <Plus size={14} /> 注册项目
          </button>
        </div>

        {/* Filter bar */}
        <div className="xvi-panel mt-5 space-y-2.5 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* View toggle */}
            <div className="flex shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] p-0.5">
              {[
                { id: 'table' as const, label: '列表', icon: Table2 },
                { id: 'tree' as const, label: '层级树', icon: ListTree },
                { id: 'owner' as const, label: '按人', icon: Users },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setView(id)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded px-2.5 py-1 text-[12px] font-medium transition-colors',
                    view === id ? 'bg-[var(--bg-elev)] text-1 shadow-sm' : 'text-3 hover:text-1',
                  )}
                >
                  <Icon size={12} /> {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setOnlyMine((v) => !v)}
              className={cn(
                'hidden h-8 rounded-md border px-2.5 text-[12px] font-medium transition-colors md:inline-flex md:items-center',
                onlyMine
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                  : 'border-[var(--border-subtle)] text-2 hover:text-1',
              )}
            >
              只看我的
            </button>

            <button
              type="button"
              onClick={() => setOnlyRisk((v) => !v)}
              className={cn(
                'hidden h-8 rounded-md border px-2.5 text-[12px] font-medium transition-colors md:inline-flex md:items-center',
                onlyRisk
                  ? 'border-transparent bg-[var(--warn-soft)] text-warn'
                  : 'border-[var(--border-subtle)] text-2 hover:text-1',
              )}
            >
              仅风险 / 瓶颈
            </button>

            {(() => {
              const activeSecondaryCount =
                (statusFilter !== 'all' ? 1 : 0) +
                (milestoneFilter !== 'all' ? 1 : 0) +
                (sortKey !== 'lastPush' ? 1 : 0) +
                (showInactive ? 1 : 0);
              return (
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen((v) => !v)}
                  className={cn(
                    'ml-auto inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-medium transition-colors md:ml-0',
                    mobileFiltersOpen || activeSecondaryCount > 0 || onlyMine || onlyRisk
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                      : 'border-[var(--border-subtle)] text-2 hover:text-1',
                  )}
                >
                  <SlidersHorizontal size={12} />
                  筛选
                  {activeSecondaryCount > 0 && (
                    <span className="rounded-full bg-[var(--accent)] px-1.5 text-[11px] text-white tabular-nums">
                      {activeSecondaryCount}
                    </span>
                  )}
                </button>
              );
            })()}

            <div className="relative w-full sm:ml-auto sm:w-auto sm:min-w-[220px] sm:flex-1 sm:max-w-[280px]">
              <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-3" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索名称 / 目标 / 负责人…"
                className="h-9 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-1)] pl-8 pr-3 text-[12.5px] text-1 outline-none transition-colors placeholder:text-3 focus:border-[var(--accent)] focus:bg-[var(--bg-elev)] focus-visible:shadow-none"
              />
            </div>
          </div>

          {mobileFiltersOpen && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-2.5">
              <button
                type="button"
                onClick={() => setOnlyMine((v) => !v)}
                className={cn(
                  'h-8 rounded-md border px-2.5 text-[12px] font-medium transition-colors md:hidden',
                  onlyMine
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                    : 'border-[var(--border-subtle)] text-2',
                )}
              >
                只看我的
              </button>
              <button
                type="button"
                onClick={() => setOnlyRisk((v) => !v)}
                className={cn(
                  'h-8 rounded-md border px-2.5 text-[12px] font-medium transition-colors md:hidden',
                  onlyRisk
                    ? 'border-transparent bg-[var(--warn-soft)] text-warn'
                    : 'border-[var(--border-subtle)] text-2',
                )}
              >
                仅风险 / 瓶颈
              </button>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as ProjectStatus | 'all')}
                className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-2 outline-none"
              >
                <option value="all">全部状态</option>
                <option value="green">正常</option>
                <option value="yellow">有风险</option>
                <option value="red">高危</option>
                <option value="unknown">待评估</option>
              </select>

              <select
                value={milestoneFilter}
                onChange={(e) => setMilestoneFilter(e.target.value)}
                className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-2 outline-none"
              >
                <option value="all">全部里程碑</option>
                {milestones.map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {m.name}
                  </option>
                ))}
                <option value="__none__">未归属里程碑</option>
              </select>

              <select
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                className="h-8 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2 text-[12px] text-2 outline-none"
              >
                <option value="lastPush">按最近更新</option>
                <option value="health">按健康分（风险优先）</option>
                <option value="blockers">按未解瓶颈数</option>
                <option value="name">按名称</option>
              </select>

              <label className="inline-flex cursor-pointer items-center gap-1.5 px-1 text-[12px] text-3">
                <input
                  type="checkbox"
                  checked={showInactive}
                  onChange={(e) => setShowInactive(e.target.checked)}
                  className="accent-sky-400"
                />
                含已归档/终止
              </label>
            </div>
          )}
        </div>

        {/* Main content */}
        {loading ? (
          <div className="mt-4">
            <PageSkeleton variant="page" />
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-1)] py-14 text-center">
            <div className="text-[14px] font-medium text-1">当前筛选条件下没有匹配的项目</div>
            <p className="mt-1.5 text-[12.5px] text-3">
              点击右上角「注册项目」或运行 <code className="rounded bg-[var(--bg-2)] px-1.5 py-0.5 font-mono text-1">metabot projects register</code> 录入核心路径；勾选「含已归档/终止」可查阅历史档案。
            </p>
          </div>
        ) : view === 'table' ? (
          isMobile ? (
            /* Mobile stacked cards (<md) */
            <div className="mt-4 space-y-2.5">
              {filtered.map((p) => (
                <div key={p.slug} className="xvi-panel p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/projects/${encodeURIComponent(p.slug)}`}
                        className="text-[14px] font-semibold text-1 hover:underline"
                      >
                        {p.name}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <PmStatusPill status={p.status} />
                        <HealthScoreBadge health={p.health} compact />
                        {p.openBlockersCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-danger">
                            <ShieldAlert size={10} /> {p.openBlockersCount} 瓶颈
                          </span>
                        )}
                        {p.workstreamName && (
                          <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-ink)]">
                            {p.workstreamName}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPushTarget(p)}
                      className="xvi-btn-ghost h-7 shrink-0 whitespace-nowrap px-2.5 text-[11.5px]"
                    >
                      <Send size={10} /> 更新进展
                    </button>
                  </div>
                  {(p.latestProgress || p.statusText || p.description) && (
                    <p className="mt-2 line-clamp-2 text-[12.5px] leading-snug text-2">
                      {p.latestProgress || p.statusText || p.description}
                    </p>
                  )}
                  <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-[11.5px] text-3">
                    <span className="truncate">
                      {p.owners.length ? p.owners.map((o) => formatDisplayName(o)).join(' / ') : formatDisplayName(p.leaderEmail)}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="inline-flex items-center gap-1" title="核心路径：GitLab / Data / Doc">
                        <GitBranch size={11} className={p.gitlabUrl ? 'text-1' : 'text-3 opacity-35'} />
                        <Database size={11} className={p.dataPath ? 'text-1' : 'text-3 opacity-35'} />
                        <FileText size={11} className={p.docPath ? 'text-1' : 'text-3 opacity-35'} />
                      </span>
                      <span className={cn('whitespace-nowrap tabular-nums', p.isStale ? 'text-warn' : 'text-3')}>
                        {formatRelativeZh(p.lastPush)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* Desktop table (md+) */
            <div className="xvi-panel mt-4 overflow-x-auto">
              <table className="w-full min-w-[960px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-1)] text-[12px] font-medium text-3">
                  <th className="min-w-[330px] px-3.5 py-3">项目</th>
                  <th className="px-3 py-3">状态</th>
                  <th className="px-3 py-3">核心路径</th>
                  <th className="px-3 py-3">最新进展</th>
                  <th className="px-3 py-3">负责人</th>
                  <th className="px-3 py-3">瓶颈</th>
                  <th className="px-3 py-3 text-right">更新</th>
                  <th className="px-3 py-3 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filtered.map((p) => (
                  <tr key={p.slug} className="group hover:bg-[var(--bg-1)]">
                    <td className="px-3.5 py-3 align-top">
                      <Link
                        to={`/projects/${encodeURIComponent(p.slug)}`}
                        className="font-semibold text-1 [text-wrap:pretty] hover:underline"
                      >
                        {p.name}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-3">
                        <span>{p.slug}</span>
                        {p.workstreamName && (
                          <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 font-sans text-[var(--accent-ink)]">{p.workstreamName}</span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 align-top">
                      <div className="flex flex-nowrap items-center gap-1.5">
                        <PmStatusPill status={p.status} />
                        <HealthScoreBadge health={p.health} compact />
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top">
                      <div className="flex items-center gap-1.5">
                        <span
                          title={p.gitlabUrl ? `GitLab: ${p.gitlabUrl}` : 'GitLab 未登记'}
                          className={cn(
                            'inline-flex h-6 w-6 items-center justify-center rounded-md border',
                            p.gitlabUrl
                              ? 'border-[var(--border-subtle)] bg-[var(--bg-2)] text-1'
                              : 'border-transparent bg-transparent text-3 opacity-40',
                          )}
                        >
                          <GitBranch size={11} />
                        </span>
                        <span
                          title={p.dataPath ? `Data: ${p.dataPath}` : 'Data 未登记'}
                          className={cn(
                            'inline-flex h-6 w-6 items-center justify-center rounded-md border',
                            p.dataPath
                              ? 'border-[var(--border-subtle)] bg-[var(--bg-2)] text-1'
                              : 'border-transparent bg-transparent text-3 opacity-40',
                          )}
                        >
                          <Database size={11} />
                        </span>
                        <span
                          title={p.docPath ? `Doc: ${p.docPath}` : 'Doc 未登记'}
                          className={cn(
                            'inline-flex h-6 w-6 items-center justify-center rounded-md border',
                            p.docPath
                              ? 'border-[var(--border-subtle)] bg-[var(--bg-2)] text-1'
                              : 'border-transparent bg-transparent text-3 opacity-40',
                          )}
                        >
                          <FileText size={11} />
                        </span>
                      </div>
                    </td>
                    <td className="max-w-[340px] px-3 py-3 align-top">
                      <div className="line-clamp-2 text-[12.5px] leading-snug text-1">
                        {p.latestProgress || p.statusText || p.description || p.goal || p.summary || (
                          <span className="text-3">未登记简介</span>
                        )}
                      </div>
                      {p.description && p.latestProgress && p.description !== p.latestProgress && (
                        <div className="mt-1 line-clamp-1 text-[11px] text-3">{p.description}</div>
                      )}
                    </td>
                    <td className="px-3 py-3 align-top text-2" title={p.owners.join(' / ') || p.leaderEmail || undefined}>
                      {p.owners.length
                        ? p.owners.map((o) => formatDisplayName(o)).join(' / ')
                        : p.leaderEmail
                          ? formatDisplayName(p.leaderEmail)
                          : <span className="text-danger">未分配</span>}
                    </td>
                    <td className="px-3 py-3 align-top">
                      {p.openBlockersCount > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-danger">
                          <ShieldAlert size={11} /> {p.openBlockersCount}
                        </span>
                      ) : (
                        <span className="text-[11px] tabular-nums text-3">0</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 align-top text-right text-[11.5px] tabular-nums">
                      <div className={p.isStale ? 'text-warn' : 'text-2'}>{formatRelativeZh(p.lastPush)}</div>
                      {p.isStale && (
                        <div className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-warn">
                          <Clock size={10} /> 停滞
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 align-top text-right">
                      <button
                        type="button"
                        onClick={() => setPushTarget(p)}
                        className="inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[12px] font-medium text-2 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
                      >
                        <Send size={10} /> 更新进展
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )
        ) : view === 'tree' ? (
          <div className="mt-4 space-y-1.5">{treeNodes.map((n) => renderTreeNode(n, 0))}</div>
        ) : (
          <div className="mt-4 space-y-5">
            {ownerGroups.map(([owner, list]) => (
              <section key={owner} className="xvi-panel p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div className="text-[14px] font-semibold text-1">{owner}</div>
                  <div className="text-[12px] tabular-nums text-3">
                    {list.length} 个项目 · {list.reduce((s, p) => s + p.openBlockersCount, 0)} 瓶颈
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {list.map((p) => (
                    <Link
                      key={p.slug}
                      to={`/projects/${encodeURIComponent(p.slug)}`}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-3 py-2 transition-colors hover:border-[var(--border-strong)]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-1">{p.name}</div>
                        <div className="truncate text-[11.5px] text-3">{p.statusText || p.goal || p.slug}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <PmStatusPill status={p.status} />
                        <HealthScoreBadge health={p.health} compact />
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        <CreateProjectModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          milestones={milestones}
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
    </div>
  );
}
