import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ChevronRight, UserX } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Avatar, Badge, STATUS_LABEL } from '@/components/shared';
import { cn } from '@/lib/utils';
import { relTime } from '@/data/mock';
import type { T5TProject } from '@/data/mock';
import { buildT5TTree, STATUS_COLOR } from '@/data/t5t';
import type { T5TTreeNode } from '@/data/t5t';
import { cappedStagger } from '@/lib/motion';

/**
 * T5T 看板三视图：层级树（默认）/ 按负责人 / 平铺列表。
 * 三个视图点击任意项目行 → /t5t/<slug>。
 */

const EASE = [0.16, 1, 0.3, 1] as [number, number, number, number];

// ---------------------------------------------------------------------------
// 共用项目行（树视图 / 负责人视图，52px 玻璃行卡）
// ---------------------------------------------------------------------------

function ProjectRow({
  project: p,
  depth = 0,
  index = 0,
  showOwner = true,
  isParent = false,
  expanded = true,
  childCount = 0,
  onToggle,
}: {
  project: T5TProject;
  depth?: number;
  index?: number;
  showOwner?: boolean;
  isParent?: boolean;
  expanded?: boolean;
  childCount?: number;
  onToggle?: () => void;
}) {
  const navigate = useNavigate();
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, delay: cappedStagger(index), ease: EASE }}
      className="group relative flex h-[52px] cursor-pointer items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--glass-bg)] px-3 backdrop-blur-[12px] transition-[border-color,transform,background-color] duration-200 hover:-translate-y-px hover:border-[var(--border-strong)] hover:bg-[var(--bg-3)]"
      style={{ marginLeft: depth * 24 }}
      onClick={() => navigate(`/t5t/${p.slug}`)}
    >
      {/* 子项目连接线 */}
      {depth > 0 && (
        <span
          className="absolute -left-3 top-0 h-full w-px"
          style={{ background: 'var(--border-subtle)' }}
          aria-hidden
        />
      )}
      {isParent ? (
        <button
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-3 transition-colors hover:text-1"
          onClick={(e) => {
            e.stopPropagation();
            onToggle?.();
          }}
          aria-label={expanded ? '收起' : '展开'}
        >
          <motion.span
            animate={{ rotate: expanded ? 90 : 0 }}
            transition={{ duration: 0.2 }}
            className="flex"
          >
            <ChevronRight size={14} />
          </motion.span>
        </button>
      ) : (
        <span className="w-5 shrink-0" />
      )}
      <Badge variant={`status-${p.status}`}>{STATUS_LABEL[p.status]}</Badge>
      <span
        className={cn(
          'min-w-0 flex-1 truncate text-1 sm:flex-none sm:shrink-0',
          isParent ? 'text-[15px] font-semibold' : 'text-[14px] font-normal',
        )}
      >
        {p.name}
      </span>
      <span className="hidden min-w-0 flex-1 truncate text-[13px] text-2 sm:block">
        {p.goal || <span className="text-3">— 未定义目标</span>}
      </span>
      {isParent && childCount > 0 && (
        <span className="hidden shrink-0 font-mono text-[11px] text-3 md:inline">
          ▸ {childCount} 子项目
          {p.unresolvedBlockers > 0 && (
            <span className="text-warn"> · {p.unresolvedBlockers} 未解决瓶颈</span>
          )}
        </span>
      )}
      {showOwner && (
        <span className="hidden w-[190px] shrink-0 truncate text-right font-mono text-[12px] text-2 sm:inline">
          {p.owner ?? <span className="text-danger">未分配</span>}
        </span>
      )}
      <span className="hidden w-[86px] shrink-0 text-right font-mono text-[12px] text-3 lg:inline">
        {relTime(p.updatedAt)}
      </span>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// 3.1 层级树视图
// ---------------------------------------------------------------------------

export function TreeView({ projects }: { projects: T5TProject[] }) {
  const tree = useMemo(() => buildT5TTree(projects), [projects]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (slug: string) =>
    setCollapsed((s) => {
      const next = new Set(s);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });

  let rowIndex = 0;
  const renderNode = (node: T5TTreeNode, depth: number) => {
    const p = node.project;
    const isParent = node.children.length > 0;
    const expanded = !collapsed.has(p.slug);
    const myIndex = rowIndex++;
    return (
      <div key={p.slug}>
        <ProjectRow
          project={p}
          depth={depth}
          index={myIndex}
          isParent={isParent}
          expanded={expanded}
          childCount={node.children.length}
          onToggle={() => toggle(p.slug)}
        />
        <AnimatePresence initial={false}>
          {isParent && expanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="overflow-hidden"
            >
              <div className="flex flex-col gap-2 pt-2">
                {node.children.map((c) => renderNode(c, depth + 1))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  return <div className="flex flex-col gap-2">{tree.map((n) => renderNode(n, 0))}</div>;
}

// ---------------------------------------------------------------------------
// 3.2 按负责人分组视图
// ---------------------------------------------------------------------------

export function OwnerView({ projects }: { projects: T5TProject[] }) {
  const groups = useMemo(() => {
    const map = new Map<string, T5TProject[]>();
    for (const p of projects) {
      const key = p.owner ?? '__none__';
      map.set(key, [...(map.get(key) ?? []), p]);
    }
    const list = [...map.entries()].sort(([a], [b]) => {
      if (a === '__none__') return 1;
      if (b === '__none__') return -1;
      return a.localeCompare(b);
    });
    return list;
  }, [projects]);

  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const toggle = (key: string) =>
    setCollapsed((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="flex flex-col gap-6">
      {groups.map(([owner, list], gi) => {
        const unassigned = owner === '__none__';
        const counts = (['ok', 'warn', 'danger'] as const).map((s) => ({
          status: s,
          n: list.filter((p) => p.status === s).length,
        }));
        const expanded = !collapsed.has(owner);
        return (
          <motion.section
            key={owner}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: cappedStagger(gi, 0.02, 10), ease: EASE }}
          >
            <button
              className="flex w-full items-center gap-3 rounded-lg px-1 py-1.5 text-left"
              onClick={() => toggle(owner)}
            >
              {unassigned ? (
                <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[rgba(248,113,113,0.4)] bg-[rgba(248,113,113,0.08)] text-danger">
                  <UserX size={15} />
                </span>
              ) : (
                <Avatar id={owner} size={32} />
              )}
              <span className={cn('font-mono text-[13px]', unassigned ? 'text-danger' : 'text-1')}>
                {unassigned ? '未分配' : owner}
              </span>
              <span className="ml-auto flex items-center gap-3">
                {counts.map(({ status, n }) => (
                  <motion.span
                    key={status}
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    transition={{
                      type: 'spring',
                      stiffness: 400,
                      damping: 20,
                      delay: 0.05 + cappedStagger(gi, 0.02, 10),
                    }}
                    className={cn(
                      'flex items-center gap-1 font-mono text-[11px]',
                      unassigned ? 'text-warn' : 'text-2',
                    )}
                  >
                    <span
                      className="inline-block h-1.5 w-1.5 rounded-full"
                      style={{ background: STATUS_COLOR[status] }}
                    />
                    {n}
                  </motion.span>
                ))}
                <motion.span
                  animate={{ rotate: expanded ? 90 : 0 }}
                  transition={{ duration: 0.2 }}
                  className="text-3"
                >
                  <ChevronRight size={14} />
                </motion.span>
              </span>
            </button>
            <AnimatePresence initial={false}>
              {expanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                  className="overflow-hidden"
                >
                  <div className="mt-2 flex flex-col gap-2">
                    {list.map((p, i) => (
                      <ProjectRow key={p.slug} project={p} index={i} showOwner={false} />
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3.3 平铺列表视图（可排序）
// ---------------------------------------------------------------------------

type SortKey = 'name' | 'owner' | 'updatedAt';

const COLUMNS: { key: SortKey | null; label: string; className: string }[] = [
  { key: null, label: '状态', className: 'w-[92px]' },
  { key: 'name', label: '名称', className: 'w-[140px] sm:w-[220px]' },
  { key: null, label: '目标', className: 'flex-1' },
  { key: 'owner', label: '负责人', className: 'w-[190px]' },
  { key: 'updatedAt', label: '更新', className: 'w-[110px]' },
  { key: null, label: '父项目', className: 'w-[130px]' },
];

export function FlatView({ projects }: { projects: T5TProject[] }) {
  const navigate = useNavigate();
  const [sortKey, setSortKey] = useState<SortKey>('updatedAt');
  const [asc, setAsc] = useState(false);

  const sorted = useMemo(() => {
    const list = [...projects];
    list.sort((a, b) => {
      let r: number;
      if (sortKey === 'name') r = a.name.localeCompare(b.name);
      else if (sortKey === 'owner') r = (a.owner ?? '￿').localeCompare(b.owner ?? '￿');
      else r = new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime();
      return asc ? r : -r;
    });
    return list;
  }, [projects, sortKey, asc]);

  const clickHeader = (key: SortKey | null) => {
    if (!key) return;
    if (key === sortKey) setAsc((v) => !v);
    else {
      setSortKey(key);
      setAsc(true);
    }
  };

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)]">
      {/* 表头 */}
      <div className="sticky top-0 z-10 flex h-9 items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-1)] px-3">
        {COLUMNS.map((col) => (
          <button
            key={col.label}
            disabled={!col.key}
            onClick={() => clickHeader(col.key)}
            className={cn(
              'flex items-center gap-1 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-3',
              col.className,
              col.key && 'cursor-pointer transition-colors hover:text-1',
              col.key === sortKey && 'text-accent',
            )}
          >
            {col.label}
            {col.key === sortKey && (
              <motion.span
                animate={{ rotate: asc ? 180 : 0 }}
                transition={{ duration: 0.2 }}
                className="flex"
              >
                <ArrowDown size={11} />
              </motion.span>
            )}
          </button>
        ))}
      </div>
      {/* 行 */}
      <div className="flex flex-col">
        {sorted.map((p, i) => (
          <motion.div
            key={p.slug}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: cappedStagger(i), ease: EASE }}
            onClick={() => navigate(`/t5t/${p.slug}`)}
            className="group relative flex h-12 cursor-pointer items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 transition-colors last:border-0 hover:bg-[var(--bg-3)]"
          >
            {/* hover 左侧 accent 条 */}
            <span className="absolute left-0 top-0 h-full w-0.5 origin-top scale-y-0 bg-accent transition-transform duration-150 group-hover:scale-y-100" />
            <span className="w-[92px] shrink-0">
              <Badge variant={`status-${p.status}`}>{STATUS_LABEL[p.status]}</Badge>
            </span>
            <span className="w-[140px] shrink-0 truncate text-[13px] font-medium text-1 sm:w-[220px]">
              {p.name}
            </span>
            <span className="min-w-0 flex-1 truncate text-[12px] text-2">
              {p.goal || <span className="text-3">—</span>}
            </span>
            <span className="hidden w-[190px] shrink-0 truncate font-mono text-[12px] text-2 md:inline">
              {p.owner ?? <span className="text-danger">未分配</span>}
            </span>
            <span className="hidden w-[110px] shrink-0 font-mono text-[12px] text-3 lg:inline">
              {relTime(p.updatedAt)}
            </span>
            <span className="hidden w-[130px] shrink-0 truncate font-mono text-[11px] text-3 xl:inline">
              {p.parentSlug ?? '—'}
            </span>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
