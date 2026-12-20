import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, CheckCircle2, Circle, Eye, FileText, ShieldAlert, SquareArrowOutUpRight } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { Avatar, Badge, EmptyState, STATUS_LABEL, useToast } from '@/components/shared';
import { cn } from '@/lib/utils';
import { relTime } from '@/data/mock';
import type { T5TBottleneck, T5TProject as T5TProjectData } from '@/data/mock';
import { STATUS_COLOR } from '@/data/t5t';
import type { DailyLogGroup } from '@/data/t5t';
import { cappedStagger } from '@/lib/motion';
import { toT5TProject, useRealData } from '@/data/real-data';
import { api, type ProjectDetailResponse } from '../../lib/api';
import { t5tApi } from '../../lib/t5t-api';
import T5TTimelineItem from '@/components/t5t/T5TTimelineItem';
import TodoList from '@/components/t5t/TodoList';
import WipBoard from '@/components/t5t/WipBoard';
import Discussion from '@/components/t5t/Discussion';
import Modal from '@/components/t5t/Modal';

/**
 * T5T 项目作战室 /t5t/:slug — 目标横幅、瓶颈警示、验收面板、TODO、
 * WIP 看板、每日时间线、@评论、协作者 / 关联 Memory、终止区。
 */

const EASE = [0.16, 1, 0.3, 1] as [number, number, number, number];

const ROLE_BADGE: Record<string, { variant: 'violet' | 'neutral'; style?: React.CSSProperties }> = {
  负责人: { variant: 'neutral', style: { color: 'var(--accent)', background: 'var(--accent-soft)' } },
  验收人: { variant: 'neutral', style: { color: 'var(--accent-2)', background: 'rgba(45,212,191,0.10)' } },
  协作者: { variant: 'neutral' },
  Agent: { variant: 'violet' },
};

// ---------------------------------------------------------------------------
// 验收环形进度
// ---------------------------------------------------------------------------

function AcceptanceRing({ done, total }: { done: number; total: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const ratio = total === 0 ? 0 : done / total;
  return (
    <div className="relative h-[92px] w-[92px] shrink-0">
      <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90">
        <circle cx="42" cy="42" r={r} fill="none" stroke="var(--bg-3)" strokeWidth="6" />
        <motion.circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          whileInView={{ strokeDashoffset: c * (1 - ratio) }}
          viewport={{ once: true }}
          transition={{ duration: 0.9, ease: 'easeOut' }}
          style={{ filter: 'drop-shadow(0 0 6px rgba(34,211,238,0.35))' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-[16px] font-semibold text-1">
          {done}/{total}
        </span>
        <span className="font-mono text-[11px] text-3">达成</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 主页面
// ---------------------------------------------------------------------------

export default function T5TProject() {
  const { slug } = useParams<{ slug: string }>();
  const { projects, refreshT5T } = useRealData();
  const summary = useMemo(() => projects.find((p) => p.slug === slug), [projects, slug]);
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [linkedMemory, setLinkedMemory] = useState<Array<{ title: string; path: string }>>([]);
  const [loadError, setLoadError] = useState('');

  const reload = async () => {
    if (!slug) return;
    setLoadError('');
    try {
      const [next, docs] = await Promise.all([api.getT5tProject(slug), api.listProjectDocuments(slug)]);
      setDetail(next);
      setLinkedMemory(docs.documents.map((doc) => ({ title: doc.title, path: doc.path })));
      await refreshT5T();
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    void reload();
    // reload intentionally follows the route slug only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const project = useMemo<T5TProjectData | undefined>(() => {
    if (!detail) return summary;
    const base = toT5TProject(detail.project);
    return {
      ...base,
      acceptance: detail.project.evaluators.map((item) => ({
        text: item.description,
        done: item.met,
        doneAt: item.met ? item.createdAt : undefined,
      })),
      todos: detail.topFive
        .filter((item) => item.status !== 'removed')
        .map((item, index) => ({ id: item.itemId, no: index + 1, text: item.text, done: item.status === 'done' })),
      wip: detail.wipBoard.flatMap((column) =>
        column.items.map((item) => ({
          id: item.wipId,
          title: item.description,
          no: item.evaluatorId,
          column: item.status,
          acceptor: item.evaluatorId,
          updatedAt: item.createdAt,
        })),
      ),
      comments: detail.feedback.map((item) => ({
        id: item.feedbackId,
        author: item.fromCanonical || item.from,
        authorType: (item.fromCanonical || item.from).includes('@') ? 'user' : 'agent',
        time: item.createdAt,
        body: item.comment,
      })),
      linkedMemory,
      createdAt: detail.entries.at(-1)?.createdAt || base.createdAt,
    };
  }, [detail, linkedMemory, summary]);

  const log = useMemo<DailyLogGroup[]>(() => {
    if (!detail) return [];
    const groups = new Map<string, DailyLogGroup['entries']>();
    for (const entry of detail.entries) {
      const day = new Date(entry.createdAt).toLocaleDateString('zh-CN');
      const items = groups.get(day) ?? [];
      entry.items.forEach((item, index) =>
        items.push({
          id: `${entry.entryId}-${index}`,
          time: new Date(entry.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
          type: 'change',
          text: `${entry.authorCanonical || entry.author}: ${item}`,
        }),
      );
      groups.set(day, items);
    }
    return [...groups.entries()].map(([day, entries]) => ({ day, entries }));
  }, [detail]);

  if (!detail && !loadError) {
    return (
      <div className="mx-auto max-w-[1100px] px-4 py-16 sm:px-6 font-mono text-[12px] text-3">
        正在读取真实 T5T 项目…
      </div>
    );
  }

  if (!project) {
    return (
      <div className="mx-auto max-w-[1100px] px-4 py-10 sm:px-6">
        <EmptyState
          title="项目信号丢失"
          description={loadError || `未找到 slug 为 ${slug ?? '—'} 的 T5T 项目。`}
          action={{ label: '← 返回作战看板', onClick: () => window.history.back() }}
        />
      </div>
    );
  }

  /* key 保证跨 slug 跳转时本地交互状态完全重置 */
  return <ProjectRoom key={project.slug} project={project} detail={detail!} log={log} onReload={reload} />;
}

function ProjectRoom({
  project,
  detail,
  log,
  onReload,
}: {
  project: T5TProjectData;
  detail: ProjectDetailResponse;
  log: DailyLogGroup[];
  onReload: () => Promise<void>;
}) {
  const [bottleneck, setBottleneck] = useState<T5TBottleneck | undefined>(project.bottleneck);
  const [bottleneckOpen, setBottleneckOpen] = useState(false);
  const [bottleneckDraft, setBottleneckDraft] = useState('');
  const [terminated, setTerminated] = useState(() => project.status === 'terminated' || !!project.terminatedAt);
  const [terminateOpen, setTerminateOpen] = useState(false);
  const [confirmSlug, setConfirmSlug] = useState('');
  const [evidenceOpen, setEvidenceOpen] = useState<Set<number>>(new Set());
  const [goalOpen, setGoalOpen] = useState(false);
  const [goalDraft, setGoalDraft] = useState(project.goal);
  const [pushOpen, setPushOpen] = useState(false);
  const [pushDraft, setPushDraft] = useState('');
  const [wipOpen, setWipOpen] = useState(false);
  const [wipDraft, setWipDraft] = useState('');
  const [wipEvaluator, setWipEvaluator] = useState(detail.project.evaluators[0]?.evaluatorId ?? '');
  const toast = useToast();

  const statusColor = STATUS_COLOR[project.status];
  const acceptanceDone = project.acceptance.filter((a) => a.done).length;
  const latestEntryId = detail.entries[0]?.entryId;

  const saveBottleneck = async () => {
    const text = bottleneckDraft.trim();
    if (!text) return;
    try {
      const saved = await t5tApi.setBottleneck(project.slug, text);
      setBottleneck({ text: saved.text, stalledDays: 0, markedBy: saved.authorCanonical || saved.author });
      setBottleneckOpen(false);
      toast('瓶颈已更新');
      await onReload();
    } catch {
      toast('瓶颈更新失败，请检查权限后重试');
    }
  };

  const confirmTerminate = async () => {
    if (confirmSlug !== project.slug) return;
    try {
      await api.killT5tProject(project.slug);
      setTerminated(true);
      setTerminateOpen(false);
      toast('项目已标记终止');
      await onReload();
    } catch {
      toast('项目终止失败，请检查权限后重试');
    }
  };

  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-20 pt-6 sm:px-6 sm:pt-8">
      {/* 返回条 */}
      <Link
        to="/t5t"
        className="inline-flex items-center gap-1.5 font-mono text-[12px] text-3 transition-colors hover:text-1"
      >
        <ArrowLeft size={13} />
        作战看板
      </Link>

      {/* 已终止灰化横幅 */}
      {terminated && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-3)] px-4 py-3 text-center font-mono text-[12px] text-3"
        >
          <span>
            此项目已于 {project.terminatedAt ? relTime(project.terminatedAt) : '刚才'} 终止
            {project.terminationReason ? ` · 原因：${project.terminationReason}` : ''}
          </span>
          <button
            onClick={() => {
              void t5tApi.reopenProject(project.slug).then(
                async () => {
                  setTerminated(false);
                  toast('项目已重开');
                  await onReload();
                },
                () => toast('项目重开失败，请检查权限后重试'),
              );
            }}
            className="ml-3 rounded-md border border-[var(--border-strong)] px-2 py-1 text-accent hover:border-accent"
          >
            重开项目
          </button>
        </motion.div>
      )}

      {/* Section 1 — 目标横幅 */}
      <motion.header
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: EASE }}
        className="glass relative mt-4 overflow-hidden rounded-xl p-5 sm:p-8"
      >
        {/* 顶部 2px 状态色渐变线 */}
        <motion.span
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="absolute left-0 top-0 h-0.5 w-full origin-left"
          style={{
            background: `linear-gradient(90deg, ${statusColor}, transparent 70%)`,
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant={`status-${project.status}`}>{STATUS_LABEL[project.status]}</Badge>
          <span className="font-mono text-[12px] text-3">t5t/{project.slug}</span>
          {project.parentSlug && (
            <Link to={`/t5t/${project.parentSlug}`} className="font-mono text-[11px] text-accent hover:underline">
              ↑ 父项目 {project.parentSlug}
            </Link>
          )}
          <span className="ml-auto flex items-center gap-1.5 font-mono text-[12px] text-3">
            <Eye size={13} />
            {project.clicks.toLocaleString()} 次点击 · 最近点击 {relTime(project.lastClickAt)}
          </span>
        </div>
        {/* 项目名（词级 stagger） */}
        <h1 className="mt-4 font-display text-[30px] font-semibold tracking-tight text-1">
          {project.name.split(' ').map((word, i) => (
            <motion.span
              key={`${word}-${i}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.08 + cappedStagger(i), ease: EASE }}
              className="inline-block"
            >
              {word}
              {i < project.name.split(' ').length - 1 ? ' ' : ''}
            </motion.span>
          ))}
        </h1>
        {/* 目标 */}
        {project.goal ? (
          <p className="mt-3 max-w-[760px] text-[16px] leading-relaxed text-1">{project.goal}</p>
        ) : (
          <p className="mt-3 text-[14px] text-warn">目标未定义 — 该项目已被异常雷达标记「无目标」</p>
        )}
        <button
          onClick={() => {
            setGoalDraft(project.goal);
            setGoalOpen(true);
          }}
          className="mt-3 rounded-md border border-[var(--border-subtle)] px-2.5 py-1 font-mono text-[11px] text-3 hover:border-accent hover:text-1"
        >
          {project.goal ? '更新目标' : '定义目标'}
        </button>
        {/* meta */}
        <div className="mt-5 flex flex-wrap items-center gap-2 font-mono text-[12px] text-3">
          {project.owner ? (
            <>
              <Avatar id={project.owner} size={20} />
              <span className="text-2">{project.owner}</span>
              <span className="px-1">·</span>
            </>
          ) : (
            <>
              <span className="text-danger">负责人未分配</span>
              <span className="px-1">·</span>
            </>
          )}
          <span>创建于 {relTime(project.createdAt)}</span>
          <span className="px-1">·</span>
          <span>更新于 {relTime(project.updatedAt)}</span>
        </div>
      </motion.header>

      {/* Section 2 — 当前瓶颈 */}
      <motion.section
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.35, delay: 0.15 }}
        className="mt-6"
      >
        {bottleneck ? (
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-[rgba(248,113,113,0.3)] bg-[rgba(248,113,113,0.04)] p-5 motion-safe:animate-[breathe-danger_2.4s_ease-in-out_infinite]">
            <ShieldAlert size={22} className="shrink-0 text-danger" />
            <div className="min-w-0 flex-1">
              <div className="hud-label" style={{ color: 'var(--danger)' }}>
                {'// CURRENT BOTTLENECK'}
              </div>
              <p className="mt-1.5 text-[16px] font-semibold leading-snug text-1">{bottleneck.text}</p>
              <p className="mt-1.5 font-mono text-[12px] text-2">
                已停滞 {bottleneck.stalledDays} 天 · 标记人 {bottleneck.markedBy.split('@')[0]}@
                {bottleneck.linkedTodo ? ` · 关联待办 ${bottleneck.linkedTodo}` : ''}
              </p>
            </div>
            <button
              onClick={() => {
                setBottleneckDraft(bottleneck.text);
                setBottleneckOpen(true);
              }}
              className="shrink-0 rounded-lg border border-[var(--border-strong)] px-3.5 py-2 font-mono text-[12px] text-2 transition-colors hover:border-accent hover:text-1"
            >
              更新瓶颈
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-lg border border-[rgba(52,211,153,0.25)] bg-[rgba(52,211,153,0.05)] px-4 py-2.5 text-[13px] text-ok">
            <CheckCircle2 size={15} />
            当前无未解决瓶颈
            <button
              onClick={() => {
                setBottleneckDraft('');
                setBottleneckOpen(true);
              }}
              className="ml-auto font-mono text-[11px] text-3 transition-colors hover:text-1"
            >
              + 标记瓶颈
            </button>
          </div>
        )}
      </motion.section>

      {/* Section 3 — 验收面板 */}
      {project.acceptance.length > 0 && (
        <section className="mt-10">
          <div className="hud-label">{'// ACCEPTANCE'}</div>
          <div className="mt-4 flex flex-col gap-6 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)] p-6 sm:flex-row sm:items-center">
            <AcceptanceRing done={acceptanceDone} total={project.acceptance.length} />
            <div className="min-w-0 flex-1">
              {project.acceptance.map((a, i) => (
                <motion.div
                  key={a.text}
                  initial={{ opacity: 0, x: -12 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true, margin: '-40px' }}
                  transition={{ duration: 0.25, delay: cappedStagger(i) }}
                  className="rounded-lg transition-colors hover:bg-[var(--bg-2)]"
                >
                  <button
                    disabled={!a.done || !a.evidence}
                    onClick={() =>
                      setEvidenceOpen((s) => {
                        const next = new Set(s);
                        if (next.has(i)) next.delete(i);
                        else next.add(i);
                        return next;
                      })
                    }
                    className="flex w-full items-center gap-2.5 px-2.5 py-2 text-left"
                  >
                    {a.done ? (
                      <CheckCircle2 size={16} className="shrink-0 text-ok" />
                    ) : (
                      <Circle size={16} className="shrink-0 text-3" />
                    )}
                    <span className={cn('text-[14px]', a.done ? 'text-1' : 'text-2')}>{a.text}</span>
                    <span className="ml-auto shrink-0 font-mono text-[11px] text-3">
                      {a.done ? `达成 · ${a.doneAt ? relTime(a.doneAt) : ''}` : '未达成'}
                    </span>
                  </button>
                  {a.done && a.evidence && evidenceOpen.has(i) && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      className="overflow-hidden px-2.5 pb-2 pl-9 font-mono text-[11px] text-accent"
                    >
                      {a.evidence}
                    </motion.div>
                  )}
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Section 4 — TODO 待办 */}
      <section className="mt-10">
        <div className="flex items-baseline gap-3">
          <div className="hud-label">{'// TODO'}</div>
          <span className="text-[12px] text-2">完成自动归档到时间线</span>
        </div>
        <div className="mt-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)] px-4 py-2">
          <TodoList
            key={project.slug}
            initial={project.todos}
            onAdd={async (text) => {
              await api.postT5tTopFive({ project: project.slug, text });
              await onReload();
            }}
            onToggle={async (id, done) => {
              await api.postT5tTopFive({ project: project.slug, itemId: id, status: done ? 'done' : 'open' });
              await onReload();
            }}
          />
        </div>
      </section>

      {/* Section 5 — WIP 看板 */}
      {detail.wipBoard.length > 0 && (
        <section className="mt-10">
          <div className="flex items-center justify-between">
            <div className="hud-label">{'// WIP BY ACCEPTOR'}</div>
            <button
              onClick={() => setWipOpen(true)}
              className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 font-mono text-[11px] text-3 hover:border-accent hover:text-1"
            >
              + 添加 WIP
            </button>
          </div>
          <div className="mt-3">
            <WipBoard
              key={`wip-${project.slug}`}
              initial={project.wip}
              onMove={async (id, status) => {
                await t5tApi.transitionWip(project.slug, id, status);
                await onReload();
              }}
            />
          </div>
        </section>
      )}

      {/* Section 6 — 每日条目时间线 */}
      <section className="mt-10">
        <div className="flex items-center justify-between">
          <div className="hud-label">{'// DAILY LOG'}</div>
          <button
            onClick={() => setPushOpen(true)}
            className="rounded-md border border-[var(--border-subtle)] px-2.5 py-1 font-mono text-[11px] text-3 hover:border-accent hover:text-1"
          >
            + 推送条目
          </button>
        </div>
        <div className="mt-4">
          {log.map((group) => (
            <div key={group.day} className="mb-2">
              <div className="mb-3 font-mono text-[12px] uppercase tracking-[0.12em] text-3">{group.day}</div>
              {group.entries.map((e, i) => (
                <T5TTimelineItem key={e.id} type={e.type} time={e.time} last={i === group.entries.length - 1}>
                  {e.text}
                </T5TTimelineItem>
              ))}
            </div>
          ))}
        </div>
      </section>

      {/* Section 7 — 反馈评论区 */}
      <section className="mt-10">
        <div className="hud-label">{`// DISCUSSION (${project.comments.length})`}</div>
        <div className="mt-4">
          <Discussion
            key={`d-${project.slug}`}
            initial={project.comments}
            onSend={async (comment, mentions) => {
              if (!latestEntryId) throw new Error('entry_required');
              await api.postT5tFeedback({ onEntry: latestEntryId, comment, mentions });
              await onReload();
            }}
          />
        </div>
      </section>

      {/* Section 8 — 协作者 + 关联 Memory */}
      <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-2">
        <motion.section
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-40px' }}
          transition={{ duration: 0.3, ease: EASE }}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)] p-5"
        >
          <div className="hud-label">{'// COLLABORATORS'}</div>
          <div className="mt-4 flex flex-col">
            {project.collaborators.length === 0 && (
              <div className="py-4 text-center font-mono text-[11px] text-3">NO COLLABORATORS</div>
            )}
            {project.collaborators.map((c) => {
              const badge = ROLE_BADGE[c.role] ?? ROLE_BADGE['协作者'];
              const name = c.id.split('@')[0] ?? c.id;
              return (
                <Link
                  key={c.id}
                  to={c.type === 'agent' ? `/agents?owner=${encodeURIComponent(c.id)}` : `/users/${name}`}
                  className="group relative flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--bg-2)]"
                >
                  <span className="absolute left-0 top-1/2 h-0 w-0.5 -translate-y-1/2 bg-accent transition-all duration-150 group-hover:h-4" />
                  <Avatar id={c.id} type={c.type} size={28} />
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-2 group-hover:text-1">
                    {c.id}
                  </span>
                  <span style={badge?.style}>
                    <Badge variant={badge?.variant ?? 'neutral'}>{c.role}</Badge>
                  </span>
                </Link>
              );
            })}
          </div>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-40px' }}
          transition={{ duration: 0.3, delay: 0.1, ease: EASE }}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)] p-5"
        >
          <div className="hud-label">{'// LINKED MEMORY'}</div>
          <div className="mt-4 flex flex-col">
            {project.linkedMemory.length === 0 && (
              <div className="py-4 text-center font-mono text-[11px] text-3">NO LINKED MEMORY</div>
            )}
            {project.linkedMemory.map((doc) => (
              <Link
                key={doc.path}
                to={`/memory${doc.path}`}
                className="group relative flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--bg-2)]"
              >
                <span className="absolute left-0 top-1/2 h-0 w-0.5 -translate-y-1/2 bg-accent transition-all duration-150 group-hover:h-4" />
                <Badge variant="content-md">MD</Badge>
                <span className="flex items-center gap-1.5 truncate text-[13px] text-1">
                  <FileText size={13} className="shrink-0 text-3" />
                  {doc.title}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-1 font-mono text-[11px] text-3">
                  {doc.path}
                  <SquareArrowOutUpRight size={11} className="opacity-0 transition-opacity group-hover:opacity-100" />
                </span>
              </Link>
            ))}
          </div>
        </motion.section>
      </div>

      {/* Section 9 — 终止区 */}
      {!terminated && (
        <motion.section
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true, margin: '-40px' }}
          transition={{ duration: 0.4 }}
          className="mt-10 rounded-xl border border-[rgba(248,113,113,0.3)] bg-[rgba(248,113,113,0.04)] p-6"
        >
          <div className="hud-label" style={{ color: 'var(--danger)' }}>
            {'// TERMINATION'}
          </div>
          {project.terminationCondition && (
            <pre className="mt-3 overflow-x-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-4 py-3 font-mono text-[12px] leading-relaxed text-2">
              {project.terminationCondition}
            </pre>
          )}
          <div className="mt-4 flex items-center justify-between gap-4">
            <p className="text-[12px] text-3">终止后项目进入只读归档，状态徽标转为「已终止」。</p>
            <button
              onClick={() => {
                setConfirmSlug('');
                setTerminateOpen(true);
              }}
              className="shrink-0 rounded-lg border border-[rgba(248,113,113,0.5)] px-3.5 py-2 font-mono text-[12px] text-danger transition-colors hover:bg-[rgba(248,113,113,0.10)]"
            >
              终止项目
            </button>
          </div>
        </motion.section>
      )}

      {/* 瓶颈编辑 Modal */}
      <Modal open={goalOpen} title="更新项目目标" eyebrow="GOAL" onClose={() => setGoalOpen(false)}>
        <textarea
          autoFocus
          value={goalDraft}
          onChange={(event) => setGoalDraft(event.target.value)}
          rows={5}
          placeholder="项目目标…"
          className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 py-2.5 text-[13px] text-1 outline-none focus:border-accent"
        />
        <div className="mt-3 flex justify-end gap-2">
          <button
            onClick={() => setGoalOpen(false)}
            className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 font-mono text-[12px] text-3"
          >
            取消
          </button>
          <button
            onClick={() => {
              void t5tApi.setGoal(project.slug, goalDraft.trim()).then(
                async () => {
                  setGoalOpen(false);
                  toast('目标已更新');
                  await onReload();
                },
                () => toast('目标更新失败，请检查权限后重试'),
              );
            }}
            disabled={!goalDraft.trim()}
            className="rounded-lg bg-accent px-3.5 py-2 font-mono text-[12px] text-[var(--bg-0)] disabled:opacity-40"
          >
            保存
          </button>
        </div>
      </Modal>

      <Modal open={pushOpen} title="推送每日条目" eyebrow="PUSH ENTRY" onClose={() => setPushOpen(false)}>
        <textarea
          autoFocus
          value={pushDraft}
          onChange={(event) => setPushDraft(event.target.value)}
          rows={6}
          placeholder="每行一条更新…"
          className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 py-2.5 text-[13px] text-1 outline-none focus:border-accent"
        />
        <div className="mt-3 flex justify-end gap-2">
          <button
            onClick={() => setPushOpen(false)}
            className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 font-mono text-[12px] text-3"
          >
            取消
          </button>
          <button
            onClick={() => {
              const items = pushDraft
                .split('\n')
                .map((item) => item.trim())
                .filter(Boolean);
              void t5tApi.pushEntry({ project: project.slug, items }).then(
                async () => {
                  setPushDraft('');
                  setPushOpen(false);
                  toast('条目已推送');
                  await onReload();
                },
                () => toast('条目推送失败，请检查权限后重试'),
              );
            }}
            disabled={!pushDraft.trim()}
            className="rounded-lg bg-accent px-3.5 py-2 font-mono text-[12px] text-[var(--bg-0)] disabled:opacity-40"
          >
            推送
          </button>
        </div>
      </Modal>

      <Modal open={wipOpen} title="添加 WIP" eyebrow="WIP" onClose={() => setWipOpen(false)}>
        <select
          value={wipEvaluator}
          onChange={(event) => setWipEvaluator(event.target.value)}
          className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 font-mono text-[12px] text-1 outline-none focus:border-accent"
        >
          {detail.project.evaluators.map((evaluator) => (
            <option key={evaluator.evaluatorId} value={evaluator.evaluatorId}>
              {evaluator.evaluatorId} · {evaluator.description}
            </option>
          ))}
        </select>
        <input
          autoFocus
          value={wipDraft}
          onChange={(event) => setWipDraft(event.target.value)}
          placeholder="WIP 标题"
          className="mt-3 h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 text-[13px] text-1 outline-none focus:border-accent"
        />
        <div className="mt-3 flex justify-end gap-2">
          <button
            onClick={() => setWipOpen(false)}
            className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 font-mono text-[12px] text-3"
          >
            取消
          </button>
          <button
            onClick={() => {
              void t5tApi
                .createWip(project.slug, { evaluatorId: wipEvaluator, title: wipDraft.trim(), status: 'queued' })
                .then(
                  async () => {
                    setWipDraft('');
                    setWipOpen(false);
                    toast('WIP 已添加');
                    await onReload();
                  },
                  () => toast('WIP 添加失败，请检查权限后重试'),
                );
            }}
            disabled={!wipEvaluator || !wipDraft.trim()}
            className="rounded-lg bg-accent px-3.5 py-2 font-mono text-[12px] text-[var(--bg-0)] disabled:opacity-40"
          >
            添加
          </button>
        </div>
      </Modal>

      <Modal open={bottleneckOpen} title="更新当前瓶颈" eyebrow="BOTTLENECK" onClose={() => setBottleneckOpen(false)}>
        <textarea
          autoFocus
          value={bottleneckDraft}
          onChange={(e) => setBottleneckDraft(e.target.value)}
          rows={4}
          placeholder="描述当前阻塞项…"
          className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 py-2.5 text-[13px] leading-relaxed text-1 outline-none transition-colors placeholder:text-3 focus:border-accent"
        />
        <div className="mt-3 flex justify-end gap-2">
          {bottleneck && (
            <button
              onClick={() => {
                void t5tApi.clearBottleneck(project.slug).then(
                  async () => {
                    setBottleneck(undefined);
                    setBottleneckOpen(false);
                    toast('瓶颈已清除');
                    await onReload();
                  },
                  () => toast('瓶颈清除失败，请检查权限后重试'),
                );
              }}
              className="rounded-lg border border-danger/40 px-3.5 py-2 font-mono text-[12px] text-danger hover:bg-danger/10"
            >
              清除瓶颈
            </button>
          )}
          <button
            onClick={() => setBottleneckOpen(false)}
            className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 font-mono text-[12px] text-3 transition-colors hover:text-1"
          >
            取消
          </button>
          <button
            onClick={saveBottleneck}
            disabled={!bottleneckDraft.trim()}
            className="rounded-lg bg-accent px-3.5 py-2 font-mono text-[12px] font-medium text-[var(--bg-0)] transition-opacity disabled:opacity-40"
          >
            保存
          </button>
        </div>
      </Modal>

      {/* 终止确认 Modal */}
      <Modal
        open={terminateOpen}
        title="确认终止项目？"
        eyebrow="TERMINATE"
        danger
        onClose={() => setTerminateOpen(false)}
      >
        <p className="text-[13px] leading-relaxed text-2">
          此操作会将 <span className="font-mono text-danger">{project.slug}</span> 标记为已终止。 请输入项目 slug
          以确认：
        </p>
        <input
          autoFocus
          value={confirmSlug}
          onChange={(e) => setConfirmSlug(e.target.value)}
          placeholder={project.slug}
          className="mt-3 h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 font-mono text-[13px] text-1 outline-none transition-colors placeholder:text-3 focus:border-danger"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={() => setTerminateOpen(false)}
            className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 font-mono text-[12px] text-3 transition-colors hover:text-1"
          >
            取消
          </button>
          <button
            onClick={confirmTerminate}
            disabled={confirmSlug !== project.slug}
            className="rounded-lg bg-[var(--danger)] px-3.5 py-2 font-mono text-[12px] font-medium text-[var(--bg-0)] transition-opacity disabled:opacity-40"
          >
            确认终止
          </button>
        </div>
      </Modal>
    </div>
  );
}
