import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Blocks, Bot, KanbanSquare, MessageSquare, PanelRightOpen, Search, Star } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '@/lib/utils';
import type { MemoryDoc } from '@/data/mock';
import { useRealData } from '@/data/real-data';
import { BrandLogo, BeamCard, DocRow, EmptyState, Eyebrow, FolderTree, StatChip, useToast } from '@/components/shared';

/**
 * 首页 `/` — home.md：系统状态横幅 + 最近 50 篇 Memory 文档流 + 侧边文件夹树 + 快捷功能卡
 */

type Filter = 'all' | 'md' | 'html' | 'starred';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'md', label: 'Markdown' },
  { key: 'html', label: 'HTML' },
  { key: 'starred', label: '已收藏 ★' },
];

const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

// ---------------------------------------------------------------------------
// Section 1 — 系统状态横幅
// ---------------------------------------------------------------------------

function SystemBanner() {
  const { agents, chatSessions, currentUser, documents, memoryDocTotal, projects } = useRealData();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const hhmmss = now.toTimeString().slice(0, 8);

  return (
    <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <BeamCard animated="hover" innerClassName="relative overflow-hidden px-5 py-5 sm:px-8 sm:py-7">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: 'radial-gradient(120% 160% at 15% 0%, rgba(34,211,238,0.06), transparent 50%)' }}
        />
        <BrandLogo
          variant="wordmark"
          decorative
          className="pointer-events-none absolute -bottom-2 right-5 h-20 w-[min(56vw,640px)] text-1 opacity-[0.035]"
        />
        <div className="relative flex flex-wrap items-center gap-x-10 gap-y-6">
          <div className="min-w-[240px] flex-1">
            <div className="flex items-center justify-between gap-4">
              <Eyebrow>SYSTEM STATUS</Eyebrow>
              <span className="font-mono text-[11px] text-3">LAST SYNC {hhmmss}</span>
            </div>
            <h1 className="mt-3 font-display text-[28px] font-bold leading-[1.1] tracking-[-0.03em] text-1 sm:text-[40px]">
              控制台<span className="gradient-text">运行正常</span>
            </h1>
            <p className="mt-2.5 text-[13px] text-2">
              {currentUser.authMethod} · {currentUser.email} · {currentUser.role}
            </p>
          </div>
          <div className="flex flex-wrap items-start gap-x-9 gap-y-4">
            <StatChip
              label="AGENTS ONLINE"
              value={agents.filter((agent) => agent.online).length}
              gradient
              pulse
              pulseColor="var(--accent)"
              delay={0}
            />
            <StatChip label="MEMORY DOCS" value={memoryDocTotal ?? documents.length} gradient delay={100} />
            <StatChip
              label="ACTIVE T5T"
              value={projects.filter((project) => project.status !== 'terminated').length}
              gradient
              delay={200}
            />
            <StatChip
              label="RUNNING RUNS"
              value={chatSessions.filter((session) => session.running).length}
              gradient
              pulse
              pulseColor="var(--agent-violet)"
              delay={300}
            />
          </div>
        </div>
        {/* 能量条 */}
        <motion.div
          initial={{ scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={{ duration: 0.8, ease: 'easeOut', delay: 0.2 }}
          className="absolute bottom-0 left-0 h-[3px] w-full origin-left opacity-60"
          style={{ background: 'var(--grad-aurora)' }}
        />
      </BeamCard>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Section 2 — 最近 Memory 文档流
// ---------------------------------------------------------------------------

const PAGE_SIZE = 20;

function RecentMemory() {
  const { documents, favoriteDocuments, memoryDocTotal, toggleStar: persistStar } = useRealData();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const starredIds = useMemo(() => new Set(favoriteDocuments.map((d) => d.id)), [favoriteDocuments]);
  const [visible, setVisible] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const toast = useToast();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const source = filter === 'starred' ? favoriteDocuments : documents;
    return source.filter((d) => {
      if (filter === 'md' && d.contentType !== 'md') return false;
      if (filter === 'html' && d.contentType !== 'html') return false;
      if (q && !d.title.toLowerCase().includes(q) && !d.path.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [documents, favoriteDocuments, filter, query]);

  // 筛选 / 搜索变化时在渲染期重置可见条数
  const [prevKey, setPrevKey] = useState(filter + query);
  const filterKey = filter + query;
  if (prevKey !== filterKey) {
    setPrevKey(filterKey);
    setVisible(PAGE_SIZE);
  }

  // 分批懒加载（20 + 滚动追加）
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const ob = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) setVisible((v) => Math.min(v + PAGE_SIZE, filtered.length));
      },
      { rootMargin: '240px' },
    );
    ob.observe(el);
    return () => ob.disconnect();
  }, [filtered.length]);

  const toggleStar = async (doc: MemoryDoc) => {
    try {
      await persistStar(doc);
      toast(doc.starred ? '已取消收藏' : '已收藏');
    } catch {
      toast('收藏更新失败，请重试');
    }
  };

  return (
    <section>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
        <Eyebrow>RECENT MEMORY</Eyebrow>
        <h2 className="font-display text-[19px] font-semibold tracking-[-0.01em] text-1">最近更新的文档</h2>
        <span className="ml-auto font-mono text-[12px] text-3">
          {filtered.length} / {(memoryDocTotal ?? documents.length).toLocaleString()}
        </span>
      </div>

      {/* 筛选 chips + mini 搜索 */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              'rounded-full border px-3 py-1.5 text-[12px] font-medium transition-all duration-200',
              filter === f.key
                ? 'border-[var(--border-glow)] bg-accent-soft text-accent shadow-glow-sm'
                : 'border-[var(--border-subtle)] text-3 hover:border-[var(--border-strong)] hover:text-2',
            )}
          >
            {f.label}
          </button>
        ))}
        <div className="flex h-8 w-full items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 transition-all focus-within:border-[var(--border-glow)] focus-within:shadow-glow-md sm:ml-auto sm:w-[220px]">
          <Search size={13} className="shrink-0 text-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="过滤标题 / 路径…"
            className="w-full bg-transparent text-[12px] text-1 outline-none placeholder:text-3"
            style={{ caretColor: 'var(--accent)' }}
          />
        </div>
      </div>

      {/* 文档流 */}
      <AnimatePresence mode="wait">
        <motion.div
          key={filter + query}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="matte mt-4 overflow-hidden"
        >
          {filtered.length === 0 ? (
            <EmptyState title="没有匹配的文档" description="调整筛选条件或清空搜索关键词试试" />
          ) : (
            <>
              <motion.div
                initial="closed"
                animate="open"
                variants={{ open: { transition: { staggerChildren: 0.008 } } }}
              >
                {filtered.slice(0, visible).map((d) => (
                  <motion.div
                    key={d.id}
                    variants={{ closed: { opacity: 0, y: 16 }, open: { opacity: 1, y: 0 } }}
                    transition={{ duration: 0.3, ease: EASE }}
                  >
                    <DocRow doc={d} starred={starredIds.has(d.id)} onToggleStar={toggleStar} />
                  </motion.div>
                ))}
              </motion.div>
              {visible < filtered.length && (
                <div ref={sentinelRef} className="flex h-12 items-center justify-center font-mono text-[11px] text-3">
                  加载中… {visible} / {filtered.length}
                </div>
              )}
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Section 3 — 右侧文件夹树栏
// ---------------------------------------------------------------------------

function MemoryIndexPanel() {
  const navigate = useNavigate();
  const { favoriteDocuments, memoryTree } = useRealData();
  return (
    <motion.aside
      initial={{ opacity: 0, x: 24 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.4, delay: 0.2 }}
      className="matte flex flex-col p-4"
    >
      <Eyebrow>MEMORY INDEX</Eyebrow>
      <p className="mt-1 text-[12px] text-3">点选节点跳转浏览</p>
      <FolderTree nodes={memoryTree} className="mt-3" />
      <button
        onClick={() => navigate('/memory?view=favorites')}
        className="mt-3 flex items-center gap-2 rounded-lg border-t border-[var(--border-subtle)] px-2 pt-3 text-left font-mono text-[12px] text-2 transition-colors hover:text-1"
      >
        <Star size={13} className="fill-accent text-accent" /> 我的收藏 ({favoriteDocuments.length})
      </button>
    </motion.aside>
  );
}

// ---------------------------------------------------------------------------
// Section 4 — 快捷功能卡
// ---------------------------------------------------------------------------

function QuickAccess() {
  const navigate = useNavigate();
  const { agents, chatSessions, projects, skills } = useRealData();
  const quickCards = [
    {
      icon: Blocks,
      title: 'Skills 技能库',
      meta: `${skills.length} 个技能 · ${skills.filter((skill) => skill.visibility === 'published').length} 个已发布`,
      to: '/skills',
      kbd: 'g s',
      dot: null as string | null,
    },
    {
      icon: KanbanSquare,
      title: 'T5T 看板',
      meta: `${projects.filter((project) => project.status !== 'terminated').length} 个进行中 · ${projects.filter((project) => project.status === 'danger').length} 个红色预警`,
      to: '/t5t',
      kbd: 'g t',
      dot: 'var(--warn)',
    },
    {
      icon: Bot,
      title: 'Agents',
      meta: `${agents.filter((agent) => agent.online).length} 在线 / ${agents.length} 注册`,
      to: '/agents',
      kbd: 'g a',
      dot: 'pulse',
    },
    {
      icon: MessageSquare,
      title: 'Chat 控制台',
      meta: `${chatSessions.filter((session) => session.running).length} 个 Run 进行中`,
      to: '/chat',
      kbd: 'g c',
      dot: null,
    },
  ];
  return (
    <section>
      <Eyebrow>QUICK ACCESS</Eyebrow>
      <div className="mt-4 grid grid-cols-2 gap-4 xl:grid-cols-4">
        {quickCards.map((card, i) => {
          const Icon = card.icon;
          return (
            <motion.button
              key={card.to}
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.3 + i * 0.08, ease: EASE }}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98, transition: { duration: 0.15 } }}
              onClick={() => navigate(card.to)}
              className="spotlight group matte relative flex h-[120px] flex-col justify-between p-4 text-left transition-colors duration-200 hover:border-[var(--border-glow)] hover:shadow-glow-md"
            >
              <div className="flex items-start justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-3)] text-2 transition-all duration-200 group-hover:scale-110 group-hover:text-1">
                  <Icon size={17} />
                </span>
                <kbd className="kbd hidden sm:inline-block">{card.kbd}</kbd>
              </div>
              <div>
                <div className="text-[14px] font-semibold text-1">{card.title}</div>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-3">
                  {card.dot === 'pulse' && (
                    <span className="relative inline-flex h-1.5 w-1.5">
                      <span className="absolute inset-0 animate-pulse-ring rounded-full bg-accent-2" />
                      <span className="relative h-1.5 w-1.5 rounded-full bg-accent-2" />
                    </span>
                  )}
                  {card.dot && card.dot !== 'pulse' && (
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: card.dot }} />
                  )}
                  {card.meta}
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function Home() {
  const [treeOpen, setTreeOpen] = useState(false);
  return (
    <div className="mx-auto max-w-[1280px] px-4 py-5 sm:px-6 sm:py-6">
      <SystemBanner />

      {/* 窄屏树栏抽屉按钮 */}
      <button
        onClick={() => setTreeOpen((o) => !o)}
        className="mt-6 flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 py-2 font-mono text-[12px] text-2 lg:hidden"
      >
        <PanelRightOpen size={14} className="text-accent" /> Memory 目录索引
      </button>
      {treeOpen && (
        <div className="mt-3 lg:hidden">
          <MemoryIndexPanel />
        </div>
      )}

      {/* min-w-0 是关键：1fr 实际是 minmax(auto,1fr)，长内容会把整页撑宽 */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <RecentMemory />
        <div className="hidden lg:block">
          <div className="sticky top-20">
            <MemoryIndexPanel />
          </div>
        </div>
      </div>

      <div className="mt-8 pb-10">
        <QuickAccess />
      </div>
    </div>
  );
}
