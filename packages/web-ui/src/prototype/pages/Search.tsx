import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Blocks, Bot, FileText, KanbanSquare, MessageSquare, Search as SearchIcon, X } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { Avatar, Badge, DocRow, EmptyState, Skeleton } from '@/components/shared';
import Highlight from '@/components/search/Highlight';
import { relTime } from '@/data/mock';
import type { AgentEntry, MemoryDoc, Skill, T5TProject } from '@/data/mock';
import { useRealData } from '@/data/real-data';
import { api } from '../../lib/api';
import { cn } from '@/lib/utils';
import { cappedStagger } from '@/lib/motion';

/**
 * 全局搜索 `/search` — 四域统一检索（design/search.md）
 * ?q= 同步 · 300ms 防抖 · 四区块独立加载（Skeleton → 内容）· 关键词高亮
 */

const EASE = [0.16, 1, 0.3, 1] as [number, number, number, number];

type DomainKey = 'memory' | 'skills' | 't5t' | 'agents';

const DOMAIN_META: { key: DomainKey; label: string }[] = [
  { key: 'memory', label: '知识库' },
  { key: 'skills', label: '技能' },
  { key: 't5t', label: '项目' },
  { key: 'agents', label: 'Agents' },
];

const QUICK_CHIPS = ['runbook', 'tag:scheduler', 'owner:kimi', '瓶颈'];

const MAX_ROWS = 5;
const MEMORY_PAGE_SIZE = 20;

interface ParsedQuery {
  text: string;
  tags: string[];
  owners: string[];
}

function parseQuery(q: string): ParsedQuery {
  const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return {
    text: terms.filter((t) => !t.includes(':')).join(' '),
    tags: terms.filter((t) => t.startsWith('tag:')).map((t) => t.slice(4)),
    owners: terms.filter((t) => t.startsWith('owner:')).map((t) => t.slice(6)),
  };
}

function matchText(fields: (string | null | undefined)[], text: string): boolean {
  if (!text) return true;
  return text.split(/\s+/).every((term) => fields.some((f) => f?.toLowerCase().includes(term)));
}

/** Map an API search hit to the panel's MemoryDoc shape. */
function mapMemoryDoc(doc: import('../../lib/api').SearchResult): MemoryDoc {
  return {
    id: doc.id,
    title: doc.title,
    path: doc.path,
    contentType: doc.content_type === 'text/html' ? 'html' : 'md',
    tags: doc.tags,
    updatedAt: doc.updated_at,
    starred: Boolean(doc.starred),
    author: doc.created_by,
  };
}

/** 小型 count-up（统计带数字，400ms） */
function useCountUp(target: number, duration = 400): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = 0;
    let start: number | null = null;
    const tick = (t: number) => {
      if (start === null) start = t;
      const p = Math.min((t - start) / duration, 1);
      setV(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return v;
}

/** 区块通用壳：块头 + 加载骨架 / 内容交叉替换 */
function Panel({
  icon,
  label,
  count,
  loading,
  children,
  footer,
  delay,
  error,
}: {
  icon: React.ReactNode;
  label: string;
  count: number;
  loading: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
  delay: number;
  error?: string;
}) {
  const isEmptyDone = !loading && !error && count === 0;
  return (
    <motion.section
      layout="position"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, height: 0, marginBottom: 0, overflow: 'hidden' }}
      transition={{ duration: 0.25, delay, ease: EASE }}
      className={cn('xvi-panel flex flex-col', !isEmptyDone && 'min-h-[200px]')}
    >
      <div className={cn('flex h-11 shrink-0 items-center gap-2.5 px-4', !isEmptyDone && 'border-b border-[var(--border-subtle)]')}>
        {icon}
        <span className="text-[13px] font-semibold text-1">{label}</span>
        {isEmptyDone && <span className="text-[12px] text-3">· 暂无匹配结果</span>}
        <span className="ml-auto rounded-full border border-[var(--border-subtle)] bg-[var(--bg-3)] px-2 py-0.5 text-[11px] font-medium tabular-nums leading-none text-2">
          {count}
        </span>
      </div>
      {!isEmptyDone && (
        <div className="flex-1 p-2">
          {loading ? (
            <div className="space-y-2.5 p-2">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="h-4 w-3/4" />
            </div>
          ) : error ? (
            <div className="flex h-[150px] items-center justify-center px-4 text-center text-[12.5px] text-danger">
              此域查询失败 · {error}
            </div>
          ) : (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
              {children}
            </motion.div>
          )}
        </div>
      )}
      {!loading && !isEmptyDone && footer && (
        <div className="shrink-0 border-t border-[var(--border-subtle)] px-4 py-2.5">{footer}</div>
      )}
    </motion.section>
  );
}

export default function Search() {
  const { agents, documents, projects, skills } = useRealData();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get('q') ?? '';
  const [draft, setDraft] = useState(q);
  const [activeDomains, setActiveDomains] = useState<DomainKey[]>(['memory', 'skills', 't5t', 'agents']);
  const [loaded, setLoaded] = useState<DomainKey[]>([]);
  const [domainErrors, setDomainErrors] = useState<Partial<Record<DomainKey, string>>>({});
  const [results, setResults] = useState<{
    memory: MemoryDoc[];
    skills: Skill[];
    t5t: T5TProject[];
    agents: AgentEntry[];
  }>({ memory: [], skills: [], t5t: [], agents: [] });
  const [elapsed, setElapsed] = useState('0.000');
  const [memoryHasMore, setMemoryHasMore] = useState(false);
  const [memoryExpanded, setMemoryExpanded] = useState(false);
  const [memoryMorePending, setMemoryMorePending] = useState(false);
  const [memoryMoreError, setMemoryMoreError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const firstLoad = useRef(true);
  const qRef = useRef(q);
  qRef.current = q;

  // URL → 输入框同步；从命令面板带词跳入时聚焦
  useEffect(() => {
    setDraft(q);
    if (q && firstLoad.current) inputRef.current?.focus();
    firstLoad.current = false;
  }, [q]);

  // 输入防抖 300ms → URL ?q=
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (draft === q) return;
      if (draft.trim()) searchParams.set('q', draft.trim());
      else searchParams.delete('q');
      setSearchParams(searchParams, { replace: true });
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const parsed = useMemo(() => parseQuery(q), [q]);

  // Memory / Skills are remote searches. Keep this effect independent from
  // the progressively loaded T5T / Agent registries so their arrival cannot
  // restart expensive FTS requests.
  useEffect(() => {
    if (!q.trim()) {
      setLoaded([]);
      setResults({ memory: [], skills: [], t5t: [], agents: [] });
      return;
    }
    let active = true;
    const started = performance.now();
    setLoaded((items) => items.filter((key) => key === 't5t' || key === 'agents'));
    setDomainErrors({});
    setMemoryHasMore(false);
    setMemoryExpanded(false);
    setMemoryMoreError(null);
    const finish = (key: DomainKey) => {
      if (!active) return;
      setLoaded((items) => (items.includes(key) ? items : [...items, key]));
      setElapsed(((performance.now() - started) / 1000).toFixed(3));
    };
    const fail = (key: DomainKey, error: unknown) => {
      if (!active) return;
      setDomainErrors((items) => ({ ...items, [key]: error instanceof Error ? error.message : String(error) }));
      finish(key);
    };
    void api.searchMemory(q, MEMORY_PAGE_SIZE).then(
      ({ results: items }) => {
        if (active) {
          setResults((current) => ({
            ...current,
            memory: items.map(mapMemoryDoc),
          }));
          setMemoryHasMore(items.length === MEMORY_PAGE_SIZE);
          finish('memory');
        }
      },
      (error) => fail('memory', error),
    );
    void api.searchSkills(q).then(
      ({ skills: items }) => {
        if (active) {
          setResults((current) => ({
            ...current,
            skills: items.map((skill) => ({
              name: skill.name,
              version: String(skill.version),
              visibility: skill.visibility,
              description: skill.description,
              author: skill.author,
              ownerBot: skill.ownerBotName || '—',
              tags: skill.tags,
              installs: skill.usageCount ?? 0,
              updatedAt: skill.updatedAt,
            })),
          }));
          finish('skills');
        }
      },
      (error) => fail('skills', error),
    );
    return () => {
      active = false;
    };
  }, [q]);

  // Local registries may arrive independently after the remote search. They
  // update only their own sections and never retrigger Memory / Skills I/O.
  useEffect(() => {
    if (!q.trim()) return;
    setResults((current) => ({
      ...current,
      t5t: projects.filter(
        (project) =>
          matchText([project.name, project.goal, project.slug], parsed.text) &&
          parsed.owners.every((owner) => project.owner?.toLowerCase().includes(owner) ?? false),
      ),
      agents: agents.filter(
        (agent) =>
          matchText([agent.name, agent.description, agent.owner], parsed.text) &&
          parsed.owners.every((owner) => agent.owner.toLowerCase().includes(owner)),
      ),
    }));
    setLoaded((items) => [...new Set([...items, 't5t' as const, 'agents' as const])]);
  }, [agents, parsed, projects, q]);

  const total = results.memory.length + results.skills.length + results.t5t.length + results.agents.length;
  const displayTotal = useCountUp(total);

  const toggleDomain = (k: DomainKey) =>
    setActiveDomains((list) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k]));

  const submitChip = (chip: string) => {
    setDraft(chip);
    searchParams.set('q', chip);
    setSearchParams(searchParams, { replace: true });
  };

  const isLoading = (k: DomainKey) => !loaded.includes(k);

  // Memory 分页：按已加载条数作 offset 追加下一页；失败只提示，不动已加载结果。
  const loadMoreMemory = () => {
    if (memoryMorePending) return;
    const query = q;
    const offset = results.memory.length;
    setMemoryMorePending(true);
    setMemoryMoreError(null);
    void api.searchMemory(query, MEMORY_PAGE_SIZE, offset).then(
      ({ results: items }) => {
        // 查询词已变化时丢弃迟到的响应，避免串页。
        if (qRef.current !== query) return;
        setResults((current) => ({
          ...current,
          memory: [...current.memory, ...items.map(mapMemoryDoc)],
        }));
        setMemoryHasMore(items.length === MEMORY_PAGE_SIZE);
        setMemoryExpanded(true);
        setMemoryMorePending(false);
      },
      (error) => {
        if (qRef.current !== query) return;
        setMemoryMoreError(error instanceof Error ? error.message : String(error));
        setMemoryMorePending(false);
      },
    );
  };

  return (
    <div className="mx-auto max-w-[1100px] px-4 py-10 sm:px-6">
      {/* Section 1 — 搜索英雄条 */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: EASE }}
        className="xvi-panel p-6 text-center"
      >
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-1">全局搜索</h1>
        <div className="group relative mx-auto mt-4 max-w-[640px]">
          <SearchIcon size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-3" />
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') submitChip('');
            }}
            placeholder="搜索知识库、技能、项目、Agent…"
            className="h-12 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-1)] pl-11 pr-10 text-[15px] text-1 caret-accent placeholder:text-3 outline-none transition-all duration-150 focus:border-[var(--accent)] focus:bg-[var(--bg-elev)] focus-visible:shadow-none"
          />
          {draft && (
            <button
              type="button"
              onClick={() => submitChip('')}
              aria-label="清空搜索"
              className="absolute right-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
            >
              <X size={14} />
            </button>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {QUICK_CHIPS.map((c, i) => (
            <motion.button
              key={c}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: 0.1 + i * 0.03 }}
              onClick={() => submitChip(c)}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-1)] px-3 py-1 text-[12px] text-2 transition-colors duration-150 hover:border-[var(--accent)] hover:text-1"
            >
              {c}
            </motion.button>
          ))}
        </div>
      </motion.div>

      {/* 初始态（无 query） */}
      {!q.trim() && (
        <div className="py-12 text-center">
          <p className="text-[13.5px] text-2">跨知识库 · 技能 · 项目 · Agents 统一检索</p>
          <div className="mx-auto mt-6 grid max-w-[720px] grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { icon: <FileText size={15} className="text-accent" />, name: '知识库', countText: documents.length >= 100 ? '100+ 篇' : `${documents.length} 篇` },
              { icon: <Blocks size={15} className="text-accent-2" />, name: '技能', countText: `${skills.length} 项` },
              { icon: <KanbanSquare size={15} className="text-warn" />, name: '项目', countText: `${projects.length} 项` },
              { icon: <Bot size={15} className="text-violet" />, name: 'Agents', countText: `${agents.length} 个` },
            ].map((d, i) => (
              <motion.div
                key={d.name}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.1 + i * 0.05, ease: EASE }}
                className="xvi-panel flex flex-col items-center gap-1.5 px-3 py-4"
              >
                {d.icon}
                <span className="text-[13.5px] font-medium text-1">{d.name}</span>
                <span className="text-[12px] tabular-nums text-3">{d.countText}</span>
              </motion.div>
            ))}
          </div>
        </div>
      )}

      {/* 有 query：统计带 + 四域结果 */}
      {q.trim() && (
        <>
          {/* Section 2 — 结果统计带 */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.25 }}
            className="mt-6 flex flex-wrap items-center gap-3"
          >
            <span className="text-[13px] text-2">
              <span className="font-medium text-1">"{q.trim()}"</span> —{' '}
              <span className="font-medium tabular-nums text-[var(--accent-ink)]">
                {activeDomains.filter((d) => results[d].length > 0).length}
              </span>{' '}
              个域命中，共{' '}
              <span className="font-medium tabular-nums text-[var(--accent-ink)]">{displayTotal}</span> 条 · 用时{' '}
              <span className="tabular-nums text-3">{elapsed}s</span>
            </span>
            <span className="ml-auto flex gap-1.5">
              {DOMAIN_META.map((d) => {
                const active = activeDomains.includes(d.key);
                const zeroResult = loaded.includes(d.key) && results[d.key].length === 0;
                return (
                  <button
                    key={d.key}
                    onClick={() => toggleDomain(d.key)}
                    className={cn(
                      'rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors duration-150',
                      zeroResult
                        ? 'border-[var(--border-subtle)] bg-transparent text-3 opacity-55'
                        : active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                          : 'border-[var(--border-subtle)] text-3 hover:text-2',
                    )}
                  >
                    {d.label}
                  </button>
                );
              })}
            </span>
          </motion.div>

          {/* Section 3 — 四域结果区块（2×2） */}
          {total === 0 && loaded.length === 4 ? (
            <div className="mt-6">
              <EmptyState
                title={`没有找到与 "${q.trim()}" 相关的结果`}
                description="试试更短的关键词，或检查 owner: / tag: 语法"
              />
            </div>
          ) : (() => {
            const visibleDomains = activeDomains.filter(
              (d) => results[d].length > 0 || isLoading(d) || Boolean(domainErrors[d]),
            );
            const emptyDomains = activeDomains.filter(
              (d) => results[d].length === 0 && !isLoading(d) && !domainErrors[d],
            );
            return (
            <>
            <div className={cn('mt-4 grid items-start gap-4', visibleDomains.length > 1 ? 'lg:grid-cols-2' : 'grid-cols-1')}>
              <AnimatePresence initial={false}>
                {/* 3.1 MEMORY */}
                {visibleDomains.includes('memory') && (
                  <Panel
                    key="memory"
                    icon={<FileText size={15} className="text-accent" />}
                    label="知识库"
                    count={results.memory.length}
                    loading={isLoading('memory')}
                    error={domainErrors.memory}
                    delay={0}
                    footer={
                      results.memory.length > 0 ? (
                        memoryMoreError ? (
                          <span className="flex items-center gap-3">
                            <span className="font-mono text-[12px] text-danger">
                              加载下一页失败 · {memoryMoreError}
                            </span>
                            <button
                              onClick={loadMoreMemory}
                              className="font-mono text-[12px] text-3 transition-colors hover:text-1"
                            >
                              重试
                            </button>
                          </span>
                        ) : memoryHasMore ? (
                          <button
                            onClick={loadMoreMemory}
                            disabled={memoryMorePending}
                            className="font-mono text-[12px] text-3 transition-colors hover:text-1 disabled:opacity-50"
                          >
                            {memoryMorePending ? '加载中…' : `加载更多（已加载 ${results.memory.length} 条）→`}
                          </button>
                        ) : (
                          <button
                            onClick={() => navigate('/memory')}
                            className="font-mono text-[12px] text-3 transition-colors hover:text-1"
                          >
                            查看全部 {results.memory.length} 条 →
                          </button>
                        )
                      ) : undefined
                    }
                  >
                    {(memoryExpanded ? results.memory : results.memory.slice(0, MAX_ROWS)).map((d, i) => (
                      <motion.div
                        key={d.id}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.22, delay: cappedStagger(i) }}
                      >
                        <DocRow doc={d} compact highlight={parsed.text || undefined} />
                      </motion.div>
                    ))}
                  </Panel>
                )}

                {/* 3.2 SKILLS */}
                {visibleDomains.includes('skills') && (
                  <Panel
                    key="skills"
                    icon={<Blocks size={15} className="text-accent-2" />}
                    label="技能"
                    count={results.skills.length}
                    loading={isLoading('skills')}
                    error={domainErrors.skills}
                    delay={0.1}
                  >
                    {results.skills.slice(0, MAX_ROWS).map((s, i) => (
                      <motion.div
                        key={s.name}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.22, delay: cappedStagger(i) }}
                        onClick={() => navigate(`/skills/${s.name}`)}
                        className="group flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--bg-3)]"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-3)] font-mono text-[13px] font-semibold text-accent-2">
                          {s.name.slice(0, 1).toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-medium text-1 transition-colors group-hover:text-1">
                              <Highlight text={s.name} query={q} />
                            </span>
                            <Badge
                              variant={
                                s.visibility === 'published'
                                  ? 'vis-published'
                                  : s.visibility === 'shared'
                                    ? 'vis-shared'
                                    : 'vis-private'
                              }
                            >
                              {s.visibility === 'published' ? '已发布' : s.visibility === 'shared' ? '共享' : '私有'}
                            </Badge>
                          </span>
                          <span className="mt-0.5 block truncate text-[12px] text-3">{s.description}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[12px] text-3">v{s.version}</span>
                      </motion.div>
                    ))}
                  </Panel>
                )}

                {/* 3.3 PROJECTS */}
                {visibleDomains.includes('t5t') && (
                  <Panel
                    key="t5t"
                    icon={<KanbanSquare size={15} className="text-warn" />}
                    label="项目"
                    count={results.t5t.length}
                    loading={isLoading('t5t')}
                    error={domainErrors.t5t}
                    delay={0.2}
                  >
                    {results.t5t.slice(0, MAX_ROWS).map((p, i) => (
                      <motion.div
                        key={p.slug}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.22, delay: cappedStagger(i) }}
                        onClick={() => navigate(`/projects/${encodeURIComponent(p.slug)}`)}
                        className="group flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--bg-3)]"
                      >
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            background: `var(--${p.status})`,
                            boxShadow: `0 0 6px var(--${p.status})`,
                          }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-1 transition-colors group-hover:text-1">
                            <Highlight text={p.name} query={q} />
                          </span>
                          <span className="mt-0.5 block truncate text-[12px] text-3">{p.goal || '—'}</span>
                        </span>
                        <span className="hidden shrink-0 text-right font-mono text-[11px] text-3 sm:block">
                          <span className="block">{p.slug}</span>
                          <span className="block">{p.owner ?? 'unassigned'}</span>
                        </span>
                      </motion.div>
                    ))}
                  </Panel>
                )}

                {/* 3.4 AGENTS */}
                {visibleDomains.includes('agents') && (
                  <Panel
                    key="agents"
                    icon={<Bot size={15} className="text-violet" />}
                    label="Agents"
                    count={results.agents.length}
                    loading={isLoading('agents')}
                    error={domainErrors.agents}
                    delay={0.3}
                  >
                    {results.agents.slice(0, MAX_ROWS).map((a, i) => (
                      <motion.div
                        key={a.name}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.22, delay: cappedStagger(i) }}
                        onClick={() => navigate(`/chat?agent=${a.name}`)}
                        className="group flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--bg-3)]"
                      >
                        <Avatar id={a.name} type="agent" size={30} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-medium text-1 transition-colors group-hover:text-violet">
                              <Highlight text={a.name} query={q} />
                            </span>
                            {a.online ? (
                              <span className="flex items-center gap-1 text-[11px] font-medium text-ok">
                                <span className="h-1.5 w-1.5 rounded-full bg-ok" />
                                在线
                              </span>
                            ) : (
                              <span className="text-[11px] text-3">{relTime(a.lastSeen)}</span>
                            )}
                          </span>
                          <span className="mt-0.5 block truncate text-[11.5px] text-3">{a.owner}</span>
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/chat?agent=${a.name}`);
                          }}
                          aria-label={`与 ${a.name} 聊天`}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-3 transition-colors hover:border-accent hover:text-1"
                        >
                          <MessageSquare size={13} />
                        </button>
                      </motion.div>
                    ))}
                  </Panel>
                )}
              </AnimatePresence>
            </div>
            {emptyDomains.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)] px-4 py-2.5 text-[12px] text-3">
                <span>其他域暂无匹配：</span>
                {emptyDomains.map((key) => {
                  const meta = DOMAIN_META.find((d) => d.key === key);
                  return (
                    <span
                      key={key}
                      className="rounded-full bg-[var(--bg-2)] px-2 py-0.5 text-[11.5px] text-2"
                    >
                      {meta?.label ?? key} (0)
                    </span>
                  );
                })}
              </div>
            )}
            </>
            );
          })()}
        </>
      )}
    </div>
  );
}
