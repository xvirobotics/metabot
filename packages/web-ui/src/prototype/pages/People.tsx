import { useEffect, useMemo, useState } from 'react';
import { Bot, ChevronDown, FolderOpen, Search, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router';
import { pmApi, type PersonWorkload } from '../../lib/pm-api';
import Avatar from '@/components/shared/Avatar';
import PageSkeleton from '@/components/shared/PageSkeleton';
import { useToast } from '@/components/shared/useToast';
import { formatRelativeZh, PmStatusPill } from '@/components/pm/PmPrimitives';
import { cn } from '@/lib/utils';

export default function People() {
  const toast = useToast();
  const [people, setPeople] = useState<PersonWorkload[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    void pmApi
      .getPortfolioAnalytics()
      .then((res) => setPeople(res.people))
      .catch(() => toast('成员负载加载失败'))
      .finally(() => setLoading(false));
  }, [toast]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? people.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            (p.email ?? '').toLowerCase().includes(q) ||
            p.projects.some((proj) => proj.name.toLowerCase().includes(q) || proj.slug.toLowerCase().includes(q)),
        )
      : people;
    return [...list].sort(
      (a, b) =>
        b.ownedProjects - a.ownedProjects ||
        b.onlineAgentsCount - a.onlineAgentsCount ||
        b.agentsCount - a.agentsCount ||
        a.name.localeCompare(b.name),
    );
  }, [people, query]);

  const toggle = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="mx-auto max-w-[1320px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-subtle)] pb-5">
        <div>
          <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-1">团队成员与项目负载</h1>
          <p className="mt-1 text-[13px] text-2">
            按人透视负责项目、风险瓶颈、推进活跃度、名下 Agents 与知识库
          </p>
        </div>
        <div className="relative w-full sm:w-[270px]">
          <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-3" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索成员或项目…"
            className="h-9 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-1)] pl-8 pr-3 text-[12.5px] text-1 outline-none transition-colors placeholder:text-3 focus:border-[var(--accent)] focus:bg-[var(--bg-elev)]"
          />
        </div>
      </div>

      {loading ? (
        <div className="mt-5">
          <PageSkeleton variant="page" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-6 rounded-lg border border-dashed border-[var(--border-strong)] py-14 text-center text-[13px] text-3">
          未找到匹配的团队成员
        </div>
      ) : (
        <div className="mt-5 grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
          {filtered.map((person) => {
            const isOpen = expanded.has(person.id);
            return (
              <div
                key={person.id}
                className="xvi-panel xvi-panel-interactive p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar id={person.email || person.name} size={36} />
                    <div className="min-w-0">
                      <div className="truncate text-[14.5px] font-semibold text-1">{person.name}</div>
                      <div className="truncate text-[11.5px] text-3">{person.email || '里程碑登记成员'}</div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {person.email && (
                      <>
                        <Link
                          to={`/users/${encodeURIComponent(person.name)}`}
                          title="查看知识库"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 text-[11.5px] text-2 transition-colors hover:border-[var(--border-strong)] hover:text-1"
                        >
                          <FolderOpen size={12} />
                          <span className="hidden sm:inline">知识库</span>
                        </Link>
                        <Link
                          to={`/agents?owner=${encodeURIComponent(person.email)}`}
                          title="查看名下 Agents"
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 text-[11.5px] text-2 transition-colors hover:border-[var(--border-strong)] hover:text-1"
                        >
                          <Bot size={12} />
                          <span className="hidden sm:inline">Agents</span>
                        </Link>
                      </>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-4 gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] px-3 py-2 text-center tabular-nums">
                  <div>
                    <div className="text-[11px] text-3">负责</div>
                    <div className={cn('text-[14px] font-semibold', person.ownedProjects > 0 ? 'text-1' : 'text-3')}>
                      {person.ownedProjects}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-3">风险</div>
                    <div className={cn('text-[14px] font-semibold', person.riskCount > 0 ? 'text-warn' : 'text-3')}>
                      {person.riskCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-3">瓶颈</div>
                    <div className={cn('text-[14px] font-semibold', person.openBlockers > 0 ? 'text-danger' : 'text-3')}>
                      {person.openBlockers}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-3">Agents (在线/总)</div>
                    <div className={cn('text-[14px] font-semibold', person.agentsCount > 0 ? 'text-2' : 'text-3')}>
                      {person.onlineAgentsCount}/{person.agentsCount}
                    </div>
                  </div>
                </div>

                {person.projects.length > 0 && (
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => toggle(person.id)}
                      className="flex w-full items-center justify-between text-[12px] font-medium text-2 hover:text-1"
                    >
                      <span>关联项目 ({person.projects.length})</span>
                      <ChevronDown size={14} className={cn('transition-transform', isOpen && 'rotate-180')} />
                    </button>
                    <div className="mt-2 space-y-1.5">
                      {(isOpen ? person.projects : person.projects.slice(0, 2)).map((proj) => (
                        <Link
                          key={`${proj.slug}-${proj.role}`}
                          to={`/projects/${encodeURIComponent(proj.slug)}`}
                          className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 py-1.5 text-[12px] hover:border-accent"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <PmStatusPill status={proj.status} />
                            <span className="truncate font-medium text-1">{proj.name}</span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-[11.5px] tabular-nums text-3">
                            {proj.openBlockers > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-danger">
                                <ShieldAlert size={10} /> {proj.openBlockers}
                              </span>
                            )}
                            <span>{proj.healthScore} 分</span>
                            <span className="hidden sm:inline">{formatRelativeZh(proj.lastPush)}</span>
                          </div>
                        </Link>
                      ))}
                      {!isOpen && person.projects.length > 2 && (
                        <button
                          type="button"
                          onClick={() => toggle(person.id)}
                          className="w-full rounded-md py-1 text-center text-[11.5px] font-medium text-[var(--accent-ink)] transition-colors hover:bg-[var(--accent-soft)]"
                        >
                          展开其余 {person.projects.length - 2} 个项目
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
