import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { cn } from '@/lib/utils';

const TABS = [
  { to: '/', label: '星图', match: (p: string) => p === '/' },
  { to: '/projects', label: '全部项目', match: (p: string) => p.startsWith('/projects') || p.startsWith('/t5t') },
  {
    to: '/milestones',
    label: '里程碑',
    match: (p: string) => p.startsWith('/milestones') || p.startsWith('/milestone-1'),
  },
  { to: '/analytics', label: '效能分析', match: (p: string) => p.startsWith('/analytics') },
];

export default function ProjectsSubNav({
  maxWidthClass = 'max-w-[1320px]',
  actions,
}: {
  maxWidthClass?: string;
  actions?: ReactNode;
}) {
  const { pathname } = useLocation();

  return (
    <div className="sticky top-12 z-20 border-b border-[var(--border-subtle)] bg-[var(--bg-0)]/85 backdrop-blur-xl md:top-0">
      <div className={cn('mx-auto flex h-12 items-center justify-between gap-4 px-4 sm:px-6', maxWidthClass)}>
        <nav aria-label="项目视图导航" className="flex h-full items-center gap-6 overflow-x-auto">
          {TABS.map((tab) => {
            const active = tab.match(pathname);
            return (
              <Link
                key={tab.to}
                to={tab.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex h-full shrink-0 items-center text-[13.5px] transition-colors',
                  active ? 'font-semibold text-1' : 'font-medium text-3 hover:text-1',
                )}
              >
                {tab.label}
                {active && (
                  <span
                    aria-hidden
                    className="absolute bottom-0 left-1/2 h-[3px] w-full max-w-[56px] -translate-x-1/2 rounded-full bg-[var(--accent)]"
                  />
                )}
              </Link>
            );
          })}
        </nav>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
