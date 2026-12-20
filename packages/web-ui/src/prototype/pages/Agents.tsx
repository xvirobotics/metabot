import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, FolderOpen, MessageSquare, Search } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router';
import { Avatar, Badge, DataFigure, EmptyState, GlowButton, PageHero } from '@/components/shared';
import { relTime } from '@/data/mock';
import type { AgentEntry } from '@/data/mock';
import { useRealData } from '@/data/real-data';
import { cn } from '@/lib/utils';
import { formatAgentDesc, formatDisplayName } from '@/lib/display-name';
import { easeOutExpo, springGentle, springSnappy } from '@/lib/motion';

/**
 * Agents `/agents` — V2（design/v2/upgrade-pages.md §8）
 * violet 色温 · PageHero + DataFigure ×3 · 行 spotlight--violet · 在线行 teal 左缘条
 */

type VisFilter = 'all' | 'public' | 'private';

const VIS_CHIPS: { key: VisFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'public', label: '公开' },
  { key: 'private', label: '私有' },
];

function AgentRow({ agent }: { agent: AgentEntry }) {
  const navigate = useNavigate();
  const goChat = () => navigate(`/chat?agent=${agent.name}`);

  return (
    <div
      onClick={goChat}
      className="group relative grid h-16 cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elev)] px-4 transition-colors duration-150 hover:border-[var(--border-strong)] hover:bg-[var(--bg-1)] md:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto]"
      style={{ contentVisibility: 'auto', containIntrinsicSize: '64px' }}
    >
      <span className="relative">
        <Avatar id={agent.name} type="agent" size={34} />
      </span>

      <div className="min-w-0">
        <div className="truncate text-[14.5px] font-semibold text-1">{agent.name}</div>
        <div className="truncate text-[12px] text-3">{formatAgentDesc(agent.description, agent.owner, agent.name)}</div>
      </div>

      <Badge variant={agent.visibility === 'public' ? 'vis-published' : 'vis-private'} className="hidden md:inline-flex">
        {agent.visibility === 'public' ? '公开' : '私有'}
      </Badge>

      <span className="hidden w-[128px] shrink-0 text-right text-[12px] md:block">
        {agent.online ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-ok">
            <span className="h-1.5 w-1.5 rounded-full bg-ok" />
            在线
          </span>
        ) : (
          <span className="text-3">{relTime(agent.lastSeen)}在线</span>
        )}
      </span>

      {/* 操作钮 */}
      <span className="flex shrink-0 items-center gap-1.5 opacity-80 transition-opacity duration-150 group-hover:opacity-100">
        <button
          onClick={(e) => {
            e.stopPropagation();
            goChat();
          }}
          aria-label={`与 ${agent.name} 聊天`}
          title="聊天"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-3 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-2)] hover:text-1"
        >
          <MessageSquare size={14} />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/memory/agents/${agent.name}/`);
          }}
          aria-label={`打开 ${agent.name} 的 Memory 空间`}
          title="Memory 空间"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-3 transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-2)] hover:text-1"
        >
          <FolderOpen size={14} />
        </button>
      </span>
    </div>
  );
}

interface OwnerGroup {
  owner: string;
  agents: AgentEntry[];
  online: number;
}

export default function Agents() {
  const { agents, currentUser } = useRealData();
  const [searchParams, setSearchParams] = useSearchParams();
  const ownerParam = searchParams.get('owner') ?? '';
  const [query, setQuery] = useState('');
  const [vis, setVis] = useState<VisFilter>('all');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const owners = useMemo(() => {
    const seen: string[] = [];
    for (const a of agents) if (!seen.includes(a.owner)) seen.push(a.owner);
    return seen;
  }, [agents]);

  const setOwner = (owner: string) => {
    if (owner) searchParams.set('owner', owner);
    else searchParams.delete('owner');
    setSearchParams(searchParams, { replace: true });
  };

  const groups = useMemo<OwnerGroup[]>(() => {
    const q = query.trim().toLowerCase();
    const filtered = agents.filter((a) => {
      if (ownerParam && a.owner !== ownerParam) return false;
      if (vis !== 'all' && a.visibility !== vis) return false;
      if (q && !a.name.toLowerCase().includes(q) && !a.description.toLowerCase().includes(q))
        return false;
      return true;
    });
    const map = new Map<string, AgentEntry[]>();
    for (const a of filtered) {
      const list = map.get(a.owner) ?? [];
      list.push(a);
      map.set(a.owner, list);
    }
    return [...map.entries()]
      .map(([owner, list]) => ({
        owner,
        agents: list,
        online: list.filter((a) => a.online).length,
      }))
      .sort((a, b) => {
        if (a.owner === currentUser.email) return -1;
        if (b.owner === currentUser.email) return 1;
        return b.online - a.online || b.agents.length - a.agents.length;
      });
  }, [agents, currentUser.email, ownerParam, query, vis]);

  const hasFilter = Boolean(ownerParam || query.trim() || vis !== 'all');
  const clearFilters = () => {
    setQuery('');
    setVis('all');
    setOwner('');
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6">
      {/* Section 1 — PageHero */}
      <PageHero
        eyebrow="Agent Registry"
        title="Agent 名册"
        description="平台注册的全部 Agent · 按属主分组"
        figures={
          <>
            <DataFigure label="已注册" value={agents.length} delay={0} />
            <DataFigure label="在线" value={agents.filter((agent) => agent.online).length} color="text-ok" delay={80} />
            <DataFigure label="属主" value={owners.length} delay={160} />
          </>
        }
      />

      {/* Section 2 — 过滤工具条 */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, delay: 0.21, ease: easeOutExpo }}
        className="mt-8 flex flex-wrap items-center gap-3"
      >
        <select
          value={ownerParam}
          onChange={(e) => setOwner(e.target.value)}
          className="h-9 cursor-pointer rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] px-3 text-[12.5px] text-2 outline-none transition-colors hover:border-[var(--border-strong)] focus:border-[var(--border-strong)]"
          aria-label="按属主过滤"
        >
          <option value="">全部属主</option>
          {owners.map((o) => (
            <option key={o} value={o}>
              {o.split('@')[0]}@
            </option>
          ))}
        </select>

        <div className="relative min-w-[220px] flex-1 md:max-w-[320px]">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索 Agent 名称…"
            className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] pl-9 pr-3 text-[13px] text-1 placeholder:text-3 outline-none transition-colors focus:border-[var(--border-strong)]"
          />
        </div>

        <div className="ml-auto flex gap-1.5">
          {VIS_CHIPS.map((c) => (
            <button
              key={c.key}
              onClick={() => setVis(c.key)}
              className={cn(
                'rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors',
                vis === c.key
                  ? 'border-[var(--border-strong)] bg-[var(--bg-2)] text-1'
                  : 'border-[var(--border-subtle)] text-3 hover:border-[var(--border-strong)] hover:text-1',
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
      </motion.div>

      {/* Section 3 — 分组列表 */}
      <div className="mt-8 space-y-8">
        {groups.map((g) => {
          const defaultCollapsed = !ownerParam && !query.trim() && g.owner !== currentUser.email;
          const isCollapsed = collapsed[g.owner] ?? defaultCollapsed;
          return (
            <section
              key={g.owner}
              style={{ contentVisibility: 'auto', containIntrinsicSize: '48px' }}
            >
              {/* 组头（可折叠；邮箱=数据保留 mono，计数改 Inter） */}
              <button
                onClick={() => setCollapsed((c) => ({ ...c, [g.owner]: !isCollapsed }))}
                className="group/header flex w-full items-center gap-3 rounded-lg px-1 py-1 text-left"
                aria-expanded={!isCollapsed}
              >
                <Avatar id={g.owner} type="user" size={32} />
                <span className="text-[14.5px] font-semibold text-1" title={g.owner}>
                  {formatDisplayName(g.owner, g.owner)}
                </span>
                <span className="ml-auto text-[12px] font-medium text-3">
                  {g.agents.length} 个 Agent · {g.online} 在线
                </span>
                <motion.span
                  animate={{ rotate: isCollapsed ? -90 : 0 }}
                  transition={springSnappy}
                  className="inline-flex text-3"
                >
                  <ChevronDown size={15} />
                </motion.span>
              </button>

              <AnimatePresence initial={false}>
                {!isCollapsed && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={springGentle}
                    className="overflow-hidden"
                  >
                    <div className="mt-3 space-y-2">
                      {g.agents.map((a) => (
                        <AgentRow key={a.name} agent={a} />
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          );
        })}

        {groups.length === 0 && (
          <div>
            <EmptyState title="没有匹配的 Agent" description="调整属主、关键词或可见性筛选后再试" />
            {hasFilter && (
              <div className="-mt-10 flex justify-center pb-8">
                <GlowButton onClick={clearFilters}>清除过滤</GlowButton>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Section 5 — 页底提示条 */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3, delay: 0.4 }}
        className="matte mt-10 flex items-center justify-between gap-3 px-4 py-2.5"
      >
        <span className="text-[12px] text-3">Agent 的创建 / 启动 / 停止即将登陆控制台</span>
        <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-ink)]">
          即将推出
        </span>
      </motion.div>
    </div>
  );
}
