import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, ShieldAlert, Target } from 'lucide-react';
import { Link } from 'react-router';
import { pmApi, type PmPortfolioAnalytics, type PmProjectSummary } from '../../lib/pm-api';
import { ActivityAreaChart, DistributionBarChart } from '@/components/pm/LightCharts';
import ProjectsSubNav from '@/components/pm/ProjectsSubNav';
import PageSkeleton from '@/components/shared/PageSkeleton';
import { useToast } from '@/components/shared/useToast';
import { cn } from '@/lib/utils';

const HEALTH_COLORS: Record<string, string> = {
  healthy: 'var(--ok)',
  watch: '#f59e0b',
  risk: '#ea580c',
  critical: 'var(--danger)',
};

function formatAnomalyDetail(detail: string): string {
  const m = detail.match(/last push\s+(\d+)\s+days?\s+ago/i);
  if (m) return `已 ${m[1]} 天未推送进展`;
  if (/no\s+evaluator\s+declared/i.test(detail)) return '尚未声明验收项';
  if (/no\s+owner/i.test(detail)) return '尚未指派负责人';
  if (/no\s+goal/i.test(detail)) return '尚未填写项目目标';
  if (/status\s+is\s+red|kill_red/i.test(detail)) return '处于高危红线';
  if (/bottleneck/i.test(detail)) return '瓶颈停滞超过 3 天';
  return detail;
}

const HEALTH_LABELS: Record<string, string> = {
  healthy: '健康 (≥80)',
  watch: '关注 (65–79)',
  risk: '风险 (45–64)',
  critical: '高危 (<45)',
};

const ANOMALY_LABEL: Record<string, string> = {
  open_blocker: '未解瓶颈',
  low_health: '健康偏低',
  no_owner: '无负责人',
  stale: '停滞 >7d',
  kill_red: '高危红线',
  no_goal: '缺少目标',
  no_evaluator: '缺少验收项',
  stale_bottleneck: '瓶颈停滞 >3d',
};

export default function Analytics() {
  const toast = useToast();
  const [data, setData] = useState<PmPortfolioAnalytics | null>(null);
  const [activeProjects, setActiveProjects] = useState<PmProjectSummary[]>([]);
  const [anomalyScope, setAnomalyScope] = useState<'active' | 'all'>('active');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void Promise.all([
      pmApi.getPortfolioAnalytics(),
      pmApi.listProjects({ activeOnly: true }).catch(() => null),
    ])
      .then(([analyticsRes, activeRes]) => {
        setData(analyticsRes);
        if (activeRes) {
          setActiveProjects(activeRes.projects);
        }
      })
      .catch(() => toast('效能分析数据加载失败'))
      .finally(() => setLoading(false));
  }, [toast]);

  const activeAnomalies = useMemo(() => {
    if (!data) return [];
    const activeSlugs = new Set(activeProjects.map((p) => p.slug));
    const base =
      activeSlugs.size > 0
        ? data.anomalies.filter((a) => activeSlugs.has(a.project))
        : data.anomalies;
    const seen = new Set(base.map((a) => `${a.project}:${a.reason}`));
    const extra: PmPortfolioAnalytics['anomalies'] = [];
    for (const p of activeProjects) {
      if (p.openBlockersCount > 0 && !seen.has(`${p.slug}:open_blocker`) && !seen.has(`${p.slug}:stale_bottleneck`)) {
        const firstBlocker = p.blockers.find((b) => b.status === 'open')?.title || p.legacyBottleneck?.text;
        extra.push({
          project: p.slug,
          reason: 'open_blocker',
          detail: firstBlocker ? `未解瓶颈：${firstBlocker}` : `${p.openBlockersCount} 个未解瓶颈待处理`,
          lastPush: p.lastPush,
        });
      }
      if ((p.health.grade === 'risk' || p.health.grade === 'critical') && !seen.has(`${p.slug}:low_health`)) {
        extra.push({
          project: p.slug,
          reason: 'low_health',
          detail: `健康分 ${p.health.score} 分，需关注风险`,
          lastPush: p.lastPush,
        });
      }
    }
    return [...extra, ...base];
  }, [activeProjects, data]);

  const visibleAnomalies = anomalyScope === 'active' ? activeAnomalies : data?.anomalies ?? [];

  if (loading) {
    return (
      <div className="min-h-full bg-[var(--bg-0)]">
        <ProjectsSubNav />
        <div className="mx-auto max-w-[1320px] px-4 py-8 sm:px-6">
          <PageSkeleton variant="page" />
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="min-h-full bg-[var(--bg-0)]">
        <ProjectsSubNav />
        <div className="px-6 py-16 text-center text-[13px] text-3">暂无分析数据</div>
      </div>
    );
  }

  const { totals } = data;
  const healthyPct = totals.activeProjects > 0 ? Math.round((totals.healthyCount / totals.activeProjects) * 100) : 0;

  return (
    <div className="min-h-full bg-[var(--bg-0)]">
      <ProjectsSubNav />
      <div className="mx-auto max-w-[1320px] space-y-6 px-4 py-8 sm:px-6">
        <div className="border-b border-[var(--border-subtle)] pb-5">
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-1">效能与健康分析</h1>
          <p className="mt-2 text-[13px] text-2">
            全局项目组合健康度、推进节奏趋势、里程碑达标与风险分布
          </p>
        </div>

        {/* Top KPI Cards */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { k: 'ACTIVE', label: '活跃项目', val: totals.activeProjects, sub: `含归档共 ${totals.totalProjects}`, cls: 'text-1' },
            { k: 'HEALTH', label: '平均健康分', val: totals.avgHealthScore, sub: `健康占比 ${healthyPct}%`, cls: 'text-[var(--accent-ink)]' },
            { k: 'HEALTHY', label: '健康项目', val: totals.healthyCount, sub: '≥80 分', cls: totals.healthyCount > 0 ? 'text-ok' : 'text-3' },
            { k: 'RISK', label: '风险 / 高危', val: totals.riskCount + totals.criticalCount, sub: `高危 ${totals.criticalCount}`, cls: totals.riskCount + totals.criticalCount > 0 ? 'text-warn' : 'text-3' },
            { k: 'BLOCKERS', label: '未解瓶颈', val: totals.openBlockers, sub: `停滞 (>7 天) ${totals.staleCount}`, cls: totals.openBlockers > 0 ? 'text-danger' : 'text-3' },
            { k: 'PUSHES 7D', label: '近 7 天推送', val: totals.pushes7d, sub: '全团队活跃度', cls: 'text-1' },
          ].map((c) => (
            <div key={c.label} className="xvi-panel relative overflow-hidden px-5 py-4">
              <div className="text-[13px] font-medium text-2">{c.label}</div>
              <div className={cn('data-num mt-2 text-[30px] leading-none', c.cls)}>{c.val}</div>
              <div className="mt-2 text-[12px] text-3">{c.sub}</div>
            </div>
          ))}
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* 14-Day Team Activity */}
          <section className="xvi-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-1">近 14 天团队推进节奏</h2>
              <div className="flex items-center gap-3 text-[11.5px] text-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--chart-1)]" /> 进展推送
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--chart-2)]" /> KPI 更新
                </span>
              </div>
            </div>
            <div className="mt-4">
              <ActivityAreaChart data={data.activity14d} />
            </div>
          </section>

          {/* Health Distribution */}
          <section className="xvi-panel p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-1">活跃项目健康度分布</h2>
              <span className="text-[11.5px] text-3">四维综合评分</span>
            </div>
            <div className="mt-4">
              <DistributionBarChart
                data={data.healthDistribution.map((d) => ({
                  key: d.grade,
                  label: HEALTH_LABELS[d.grade] || d.grade,
                  count: d.count,
                  color: HEALTH_COLORS[d.grade] || 'var(--text-3)',
                }))}
              />
            </div>
          </section>
        </div>

        {/* Milestones & Anomaly Radar */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section className="xvi-panel p-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-1">
                <Target size={14} className="text-2" /> 里程碑达成概览
              </h2>
              <Link to="/milestones" className="text-[12px] text-3 transition-colors hover:text-1">
                里程碑 →
              </Link>
            </div>
            <div className="mt-3 space-y-2.5">
              {data.milestones.map((m) => (
                <Link
                  key={m.slug}
                  to={`/milestones/${encodeURIComponent(m.slug)}`}
                  className="block rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] p-3 transition-colors hover:border-[var(--accent-2)]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-1">{m.name}</span>
                    <span className="text-[12px] font-semibold tabular-nums text-[var(--accent-ink)]">
                      {m.kpiAvgPct !== null ? `KPI 平均 ${m.kpiAvgPct}%` : `均分 ${m.avgHealthScore}`}
                    </span>
                  </div>
                  <div className="mt-2 h-1 w-full overflow-hidden bg-[var(--bg-3)]">
                    <div
                      className="h-full bg-[var(--accent-2)]"
                      style={{ width: `${Math.max(4, m.kpiAvgPct ?? m.avgHealthScore)}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-center gap-4 text-[11.5px] tabular-nums text-3">
                    <span>{m.projectCount} 项目</span>
                    <span className={m.healthyCount > 0 ? 'text-ok' : 'text-3'}>{m.healthyCount} 健康</span>
                    <span className={m.riskCount > 0 ? 'text-warn' : 'text-3'}>{m.riskCount} 风险</span>
                    <span className={m.openBlockersCount > 0 ? 'text-danger' : 'text-3'}>{m.openBlockersCount} 瓶颈</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>

          <section className="xvi-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-1">
                <AlertTriangle size={14} className={visibleAnomalies.length > 0 ? 'text-warn' : 'text-3'} /> 异常雷达 ({visibleAnomalies.length})
              </h2>
              <div className="flex items-center gap-2">
                <div className="flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setAnomalyScope('active')}
                    className={cn(
                      'rounded px-2 py-0.5 font-medium transition-colors',
                      anomalyScope === 'active' ? 'bg-[var(--bg-elev)] text-1 shadow-sm' : 'text-3 hover:text-1',
                    )}
                  >
                    仅活跃 ({activeAnomalies.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnomalyScope('all')}
                    className={cn(
                      'rounded px-2 py-0.5 font-medium transition-colors',
                      anomalyScope === 'all' ? 'bg-[var(--bg-elev)] text-1 shadow-sm' : 'text-3 hover:text-1',
                    )}
                  >
                    含归档 ({data.anomalies.length})
                  </button>
                </div>
                <Link to="/projects" className="text-[12px] text-3 transition-colors hover:text-1">
                  去处理 →
                </Link>
              </div>
            </div>
            <div className="mt-3 max-h-[280px] space-y-1.5 overflow-y-auto pr-1">
              {visibleAnomalies.slice(0, 20).map((a, idx) => (
                <Link
                  key={`${a.project}-${a.reason}-${idx}`}
                  to={`/projects/${encodeURIComponent(a.project)}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] px-3 py-2 text-[12.5px] transition-colors hover:border-[var(--border-strong)]"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-1">{a.project}</span>
                    <span className="ml-2 text-3">{formatAnomalyDetail(a.detail)}</span>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium',
                      a.reason === 'open_blocker' || a.reason === 'kill_red' || a.reason === 'stale_bottleneck'
                        ? 'bg-[var(--danger-soft)] text-danger'
                        : 'bg-[var(--warn-soft)] text-warn',
                    )}
                  >
                    {ANOMALY_LABEL[a.reason] || a.reason}
                  </span>
                </Link>
              ))}
              {visibleAnomalies.length === 0 && (
                <div className="py-8 text-center text-[12.5px] text-3">
                  当前活跃项目暂无异常，推进节奏健康
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Top Loaded Owners preview */}
        <section className="xvi-panel p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-1">团队项目负载分布（Top 10）</h2>
            <Link to="/people" className="inline-flex items-center gap-1 text-[12px] font-medium text-1 hover:underline">
              完整成员负载矩阵 <ArrowRight size={12} />
            </Link>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11.5px] font-medium text-3">
                  <th className="py-2 pr-3">成员</th>
                  <th className="px-3 py-2">负责项目</th>
                  <th className="px-3 py-2">健康 / 风险</th>
                  <th className="px-3 py-2">未解瓶颈</th>
                  <th className="px-3 py-2">停滞 (&gt;7 天)</th>
                  <th className="px-3 py-2">7d 推送</th>
                  <th className="px-3 py-2 text-right">Agents (在线/总)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.people.slice(0, 10).map((person) => (
                  <tr key={person.id} className="hover:bg-[var(--bg-1)]">
                    <td className="py-2.5 pr-3 font-medium text-1">
                      <div>{person.name}</div>
                      {person.email && <div className="text-[11.5px] font-normal text-3">{person.email}</div>}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-1">{person.ownedProjects}</td>
                    <td className="px-3 py-2.5 tabular-nums text-[12px]">
                      <span className="text-ok">{person.healthyCount}</span>
                      <span className="text-3"> / </span>
                      <span className={person.riskCount > 0 ? 'text-warn' : 'text-3'}>{person.riskCount}</span>
                    </td>
                    <td className="px-3 py-2.5 tabular-nums">
                      {person.openBlockers > 0 ? (
                        <span className="inline-flex items-center gap-1 text-danger">
                          <ShieldAlert size={11} /> {person.openBlockers}
                        </span>
                      ) : (
                        <span className="text-3">0</span>
                      )}
                    </td>
                    <td className={cn('px-3 py-2.5 tabular-nums', person.staleCount > 0 ? 'text-warn' : 'text-3')}>
                      {person.staleCount}
                    </td>
                    <td className="px-3 py-2.5 tabular-nums text-2">{person.pushes7d}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-2">
                      {person.onlineAgentsCount}/{person.agentsCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
