import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { List, ListTree, Search, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { BeamCard, PageHero, StatChip } from '@/components/shared';
import { cn } from '@/lib/utils';
import type { T5TStatus } from '@/data/mock';
import { STATUS_COLOR, STATUS_ORDER } from '@/data/t5t';
import type { AnomalyGroup } from '@/data/t5t';
import { useRealData } from '@/data/real-data';
import { STATUS_LABEL } from '@/components/shared';
import { FlatView, OwnerView, TreeView } from '@/components/t5t/BoardViews';
import AnomalyRadar from '@/components/t5t/AnomalyRadar';
import T5TTimelineItem from '@/components/t5t/T5TTimelineItem';

/**
 * T5T 作战看板 /t5t — 三视图切换 + 状态筛选 + 搜索 + 五类异常专区 + 跨项目时间线
 */

const EASE = [0.16, 1, 0.3, 1] as [number, number, number, number];

type ViewMode = 'tree' | 'owner' | 'flat';

const VIEWS: { id: ViewMode; label: string; icon: LucideIcon }[] = [
  { id: 'tree', label: '层级树', icon: ListTree },
  { id: 'owner', label: '按负责人', icon: Users },
  { id: 'flat', label: '平铺列表', icon: List },
];

export default function T5T() {
  const { board, projects } = useRealData();
  const [view, setView] = useState<ViewMode>('tree');
  const [selected, setSelected] = useState<Set<T5TStatus>>(new Set(STATUS_ORDER));
  const [query, setQuery] = useState('');

  const toggleStatus = (s: T5TStatus) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      if (!selected.has(p.status)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.goal.toLowerCase().includes(q) ||
        (p.owner ?? '未分配').toLowerCase().includes(q)
      );
    });
  }, [projects, query, selected]);

  const projectBySlug = useMemo(() => new Map(projects.map((project) => [project.slug, project])), [projects]);

  const anomalyGroups = useMemo<AnomalyGroup[]>(() => {
    const specs: Array<{ id: AnomalyGroup['id']; reason: string; label: string; tone: AnomalyGroup['tone'] }> = [
      { id: 'noOwner', reason: 'no_owner', label: '无负责人', tone: 'danger' },
      { id: 'stalled', reason: 'stale', label: '停滞 >14d', tone: 'warn' },
      { id: 'terminationRisk', reason: 'kill_red', label: '终止红线', tone: 'danger' },
      { id: 'noGoal', reason: 'no_goal', label: '无目标', tone: 'warn' },
      { id: 'blockerStalled', reason: 'stale_bottleneck', label: '瓶颈停滞', tone: 'danger' },
    ];
    return specs.map((spec) => {
      const items = (board?.anomalies ?? []).filter((item) => item.reason === spec.reason);
      return {
        id: spec.id,
        label: spec.label,
        tone: spec.tone,
        projects: items.flatMap((item) => {
          const project = projectBySlug.get(item.project);
          return project ? [project] : [];
        }),
        reason: (project) => items.find((item) => item.project === project.slug)?.detail ?? spec.label,
      };
    });
  }, [board, projectBySlug]);

  const events = useMemo(
    () =>
      (board?.recentEntries ?? [])
        .flatMap((entry) =>
          entry.items.map((item, index) => ({
            id: `${entry.entryId}-${index}`,
            timeLabel: new Date(entry.createdAt).toLocaleString('zh-CN'),
            type: 'change' as const,
            text: `${entry.authorCanonical || entry.author}: ${item}`,
            projectSlug: entry.project,
          })),
        )
        .slice(0, 20),
    [board],
  );

  return (
    <div className="mx-auto max-w-[1280px] px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
      {/* Section 1 — 页头 + 状态统计带 */}
      <PageHero eyebrow="T5T BOARD" title="作战看板" description="TODO · 项目健康度与瓶颈一览" />

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.2, ease: EASE }}
        className="mt-6"
      >
        <BeamCard animated="hover" innerClassName="flex flex-wrap items-center gap-x-10 gap-y-4 px-6 py-5">
          <StatChip label="TOTAL" value={projects.length} delay={0} />
          <StatChip
            label="ON TRACK"
            value={projects.filter((project) => project.status === 'ok').length}
            color="text-ok"
            delay={80}
          />
          <StatChip
            label="AT RISK"
            value={projects.filter((project) => project.status === 'warn').length}
            color="text-warn"
            delay={160}
          />
          <StatChip
            label="CRITICAL"
            value={projects.filter((project) => project.status === 'danger').length}
            color="text-danger"
            pulse
            pulseColor="var(--danger)"
            delay={240}
          />
          <StatChip
            label="TERMINATED"
            value={projects.filter((project) => project.status === 'terminated').length}
            color="text-terminated"
            delay={320}
          />
        </BeamCard>
      </motion.div>

      {/* Section 2 — 视图切换工具条（sticky 玻璃拟态） */}
      <motion.div
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, delay: 0.25 }}
        className="glass sticky top-[64px] z-30 mt-6 flex flex-wrap items-center gap-3 rounded-xl px-3 py-2.5 shadow-highlight-inset"
      >
        {/* SegmentedControl */}
        <div className="flex w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] p-0.5 sm:w-auto">
          {VIEWS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setView(id)}
              className={cn(
                'relative flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 font-mono text-[12px] transition-colors sm:flex-none',
                view === id ? 'text-accent' : 'text-3 hover:text-2',
              )}
            >
              {view === id && (
                <motion.span
                  layoutId="t5t-view-slider"
                  transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  className="absolute inset-0 rounded-md bg-accent-soft"
                />
              )}
              <Icon size={13} className="relative" />
              <span className="relative">{label}</span>
            </button>
          ))}
        </div>

        {/* 状态筛选 chips（多选） */}
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_ORDER.map((s) => {
            const active = selected.has(s);
            return (
              <button
                key={s}
                onClick={() => toggleStatus(s)}
                className={cn(
                  'flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] transition-all duration-200',
                  active
                    ? 'border-[var(--border-strong)] bg-[var(--bg-3)] text-1'
                    : 'border-[var(--border-subtle)] text-3 opacity-55 hover:opacity-80',
                )}
              >
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full"
                  style={{
                    background: STATUS_COLOR[s],
                    boxShadow: active ? `0 0 6px ${STATUS_COLOR[s]}` : 'none',
                  }}
                />
                {STATUS_LABEL[s]}
              </button>
            );
          })}
        </div>

        {/* mini 搜索框 */}
        <div className="relative w-full sm:ml-auto sm:w-auto">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索项目 / 负责人…"
            className="h-8 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] pl-8 pr-3 text-[12px] text-1 outline-none transition-colors placeholder:text-3 focus:border-accent sm:w-[210px]"
          />
        </div>
      </motion.div>

      {/* Section 3 — 主视图区 */}
      <div className="mt-5">
        <AnimatePresence mode="wait">
          <motion.div
            key={view}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: EASE }}
          >
            {filtered.length === 0 ? (
              <div className="matte px-6 py-14 text-center">
                <div className="font-mono text-[12px] text-3">NO SIGNAL</div>
                <p className="mt-2 text-[13px] text-2">没有匹配当前筛选 / 搜索条件的项目</p>
              </div>
            ) : view === 'tree' ? (
              <TreeView projects={filtered} />
            ) : view === 'owner' ? (
              <OwnerView projects={filtered} />
            ) : (
              <FlatView projects={filtered} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Section 4 — 异常专区 */}
      <AnomalyRadar groups={anomalyGroups} />

      {/* Section 5 — 跨项目活动时间线 */}
      <section className="mt-12">
        <div className="hud-label">{'// ACTIVITY'}</div>
        <div className="mt-4">
          {events.map((e, i) => (
            <T5TTimelineItem
              key={e.id}
              /* 瓶颈类事件用红点，其余沿用共享语义色 */
              type={e.text.includes('瓶颈') ? 'danger' : e.type}
              time={e.timeLabel}
              last={i === events.length - 1}
            >
              <span className="text-2">{e.text}</span>
              <Link to={`/t5t/${e.projectSlug}`} className="ml-2 font-mono text-[11px] text-accent hover:underline">
                {e.projectSlug} →
              </Link>
            </T5TTimelineItem>
          ))}
        </div>
      </section>
    </div>
  );
}
