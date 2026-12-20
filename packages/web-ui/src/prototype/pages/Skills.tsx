import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { Variants } from 'framer-motion';
import { ChevronDown, Search, Terminal } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import type { Skill, SkillVisibility } from '@/data/mock';
import { useRealData } from '@/data/real-data';
import { DataFigure, EmptyState, PageHero } from '@/components/shared';
import { easeOutExpo, springSnappy } from '@/lib/motion';
import SkillCard from '@/components/skills/SkillCard';

/**
 * Skills `/skills` — 技能矩阵 V2（upgrade-pages §4）
 * PageHero 页头 + DataFigure 组 + 工具条（可见性筛选 / 搜索 / 排序）+
 * Spotlight 技能卡网格（stagger 上限 12）+ 底部 CLI 提示条
 */

const GRID_V: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.03, delayChildren: 0.25 } },
};
const CARD_V: Variants = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.28, ease: easeOutExpo } },
};

type VisFilter = 'all' | SkillVisibility;
type SortKey = 'name' | 'version' | 'updated';

const VIS_SEGS: { key: VisFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'published', label: '已发布' },
  { key: 'shared', label: '共享' },
  { key: 'private', label: '私有' },
];

/** semver 比较：1.4.2 > 1.4.10 按数值逐段比 */
function cmpVersion(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

const SORTERS: Record<SortKey, (a: Skill, b: Skill) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  version: (a, b) => cmpVersion(a.version, b.version),
  updated: (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
};

// ---------------------------------------------------------------------------
// Section 2 — 工具条（SegmentedControl §6.5 / 输入控件 §3.4）
// ---------------------------------------------------------------------------

function Toolbar({
  vis,
  setVis,
  query,
  setQuery,
  sort,
  setSort,
}: {
  vis: VisFilter;
  setVis: (v: VisFilter) => void;
  query: string;
  setQuery: (q: string) => void;
  sort: SortKey;
  setSort: (s: SortKey) => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: easeOutExpo, delay: 0.21 }}
      className="mt-6 flex flex-wrap items-center gap-3"
    >
      {/* 可见性筛选 SegmentedControl（bg-0 容器 + 高光滑块） */}
      <div className="flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] p-1 shadow-[var(--highlight-inset)]">
        {VIS_SEGS.map((seg) => (
          <button
            key={seg.key}
            onClick={() => setVis(seg.key)}
            className="relative rounded-md px-3 py-1.5 text-[12px] font-medium"
          >
            {vis === seg.key && (
              <motion.span
                layoutId="skills-vis-seg"
                transition={springSnappy}
                className="absolute inset-0 rounded-md bg-accent-soft shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
              />
            )}
            <span
              className={cn(
                'relative z-10 transition-colors',
                vis === seg.key ? 'text-accent' : 'text-3 hover:text-2',
              )}
            >
              {seg.label}
            </span>
          </button>
        ))}
      </div>

      {/* 搜索框（聚焦 border-glow + glow-md，§3.4） */}
      <div className="relative min-w-[200px] flex-1">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-3" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索技能 / 标签…"
          className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] pl-9 pr-3 text-[13px] text-1 placeholder:text-3 outline-none transition-colors hover:border-[var(--border-strong)] focus:border-[var(--border-strong)]"
        />
      </div>

      {/* 排序下拉 */}
      <div className="relative shrink-0">
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          aria-label="排序方式"
          className="h-9 cursor-pointer appearance-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] pl-3 pr-8 text-[12px] font-medium text-2 outline-none transition-[border-color,box-shadow] duration-200 hover:border-[var(--border-strong)] focus:border-[var(--border-glow)] focus:shadow-[var(--glow-md)]"
        >
          <option value="name">按名称</option>
          <option value="version">按版本</option>
          <option value="updated">按更新</option>
        </select>
        <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-3" />
      </div>
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function Skills() {
  const { skills } = useRealData();
  const [vis, setVis] = useState<VisFilter>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('name');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return skills.filter((s) => {
      if (vis !== 'all' && s.visibility !== vis) return false;
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !s.description.toLowerCase().includes(q) &&
        !s.tags.some((t) => t.toLowerCase().includes(q))
      ) {
        return false;
      }
      return true;
    }).sort(SORTERS[sort]);
  }, [skills, vis, query, sort]);

  const resetFilters = () => {
    setVis('all');
    setQuery('');
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6">
      {/* Section 1 — 页头（PageHero §8 + DataFigure 组） */}
      <PageHero
        eyebrow="SKILL REGISTRY"
        title="技能库"
        description="可装配到任意 Agent 的能力模块 · metabot skills install 一键安装"
        figures={
          <>
            <DataFigure label="全部" value={skills.length} delay={0} />
            <DataFigure label="已发布" value={skills.filter((skill) => skill.visibility === 'published').length} color="text-accent" delay={80} />
            <DataFigure label="共享" value={skills.filter((skill) => skill.visibility === 'shared').length} color="text-2" delay={140} />
            <DataFigure label="私有" value={skills.filter((skill) => skill.visibility === 'private').length} color="text-3" delay={200} />
          </>
        }
      />

      <Toolbar vis={vis} setVis={setVis} query={query} setQuery={setQuery} sort={sort} setSort={setSort} />

      {/* Section 3 — 技能卡网格（stagger 上限 12 张，其余直出 §6.2） */}
      {filtered.length > 0 ? (
        <motion.div
          variants={GRID_V}
          initial="hidden"
          animate="show"
          className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          <AnimatePresence mode="popLayout">
            {filtered.map((s, i) => (
              <SkillCard key={s.name} skill={s} variants={i < 12 ? CARD_V : undefined} />
            ))}
          </AnimatePresence>
        </motion.div>
      ) : (
        <div className="matte mt-5">
          <EmptyState
            title="没有匹配的技能"
            description="换一个关键词，或清除可见性筛选后重试。"
            action={{ label: '清除筛选', onClick: resetFilters }}
          />
        </div>
      )}

      {/* Section 4 — 底部提示条 */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3, delay: 0.5, ease: easeOutExpo }}
        className="matte mb-10 mt-6 flex flex-wrap items-center gap-3 px-4 py-3"
      >
        <Terminal size={14} className="shrink-0 text-accent" />
        <span className="text-[12.5px] text-2">
          安装不在页面内进行 —— 在终端执行{' '}
          <span className="font-mono text-[12px] text-1">metabot skills install &lt;name&gt;</span>
          ，或前往 <span className="font-mono text-[12px]">/cli</span> 获取接入令牌
        </span>
        <Link to="/cli" className="ml-auto text-[12.5px] font-medium text-accent hover:underline">
          CLI 接入 →
        </Link>
      </motion.div>
    </div>
  );
}
