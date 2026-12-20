import { useMemo } from 'react';
import { Menu, Moon, Search, Sun } from 'lucide-react';
import { useLocation } from 'react-router';
import { useTheme } from '@/lib/theme-context';
import { useShell } from '@/lib/shell';
import Avatar from '@/components/shared/Avatar';
import { useRealData } from '@/data/real-data';

const ROUTE_TITLES: { match: RegExp; title: string }[] = [
  { match: /^\/$/, title: '项目星图' },
  { match: /^\/workspace/, title: '我的工作台' },
  { match: /^\/milestones\/[^/]+/, title: '里程碑作战室' },
  { match: /^\/milestones/, title: '里程碑总览' },
  { match: /^\/milestone-1/, title: 'Milestone-1 作战室' },
  { match: /^\/projects\/[^/]+/, title: '项目分析室' },
  { match: /^\/projects/, title: '全部项目' },
  { match: /^\/t5t\/[^/]+/, title: '项目分析室' },
  { match: /^\/t5t/, title: '全部项目' },
  { match: /^\/analytics/, title: '效能与健康分析' },
  { match: /^\/people/, title: '团队与项目负载' },
  { match: /^\/memory/, title: 'Memory 知识库' },
  { match: /^\/users/, title: '按用户浏览' },
  { match: /^\/skills\/[^/]+/, title: '技能详情' },
  { match: /^\/skills/, title: '技能库' },
  { match: /^\/agents/, title: 'Agent 名册' },
  { match: /^\/chat/, title: 'Chat 控制台' },
  { match: /^\/cli/, title: 'CLI 令牌' },
  { match: /^\/bridge$/, title: '安装指南' },
  { match: /^\/search/, title: '全局搜索' },
];

function Breadcrumb({ path }: { path: string }) {
  const segs = path.split('/').filter(Boolean);
  if (segs.length === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-2)] px-2 py-0.5 text-[11px] font-medium text-2">
        <span className="h-1.5 w-1.5 rounded-full bg-ok" />
        在线
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-3">
      {segs.map((seg, i) => (
        <span key={`${seg}-${i}`} className="inline-flex items-center gap-1">
          <span>/</span>
          <span className={i === segs.length - 1 ? 'text-2' : 'text-3'}>{decodeURIComponent(seg)}</span>
        </span>
      ))}
    </span>
  );
}

export default function Navbar() {
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const { openPalette, openHelp, setMobileMenuOpen } = useShell();
  const { currentUser } = useRealData();

  const { title, crumb } = useMemo(() => {
    const path = location.pathname;
    const hit = ROUTE_TITLES.find((r) => r.match.test(path));
    return { title: hit?.title ?? 'MetaBot Core', crumb: path };
  }, [location.pathname]);

  return (
    <header
      className="sticky top-0 z-30 flex h-[calc(3.25rem+env(safe-area-inset-top))] shrink-0 items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-0)]/82 px-4 backdrop-blur-md md:px-6"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <button
        onClick={() => setMobileMenuOpen(true)}
        aria-label="打开导航菜单"
        className="-ml-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-2 hover:bg-[var(--bg-3)] hover:text-1 md:hidden"
      >
        <Menu size={17} />
      </button>

      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden className="h-[1px] w-4 shrink-0 bg-accent/80" />
        <h1 className="truncate font-display text-[13.5px] font-medium tracking-[0.04em] text-1">{title}</h1>
        <span className="hidden truncate md:inline">
          <Breadcrumb path={crumb} />
        </span>
      </div>

      <div className="mx-auto hidden w-[340px] shrink-0 md:block">
        <button
          onClick={openPalette}
          className="flex h-8 w-full items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] px-3 text-[12px] text-3 transition-all hover:border-[var(--border-strong)] hover:bg-[var(--bg-2)] hover:text-1"
        >
          <Search size={13} className="shrink-0 text-accent/70" />
          <span className="truncate">搜索项目 / 里程碑 / Memory / Agents…</span>
          <kbd className="kbd ml-auto">⌘K</kbd>
        </button>
      </div>

      <div className="ml-auto flex items-center gap-1 md:ml-0">
        <button
          onClick={openPalette}
          aria-label="全局搜索"
          className="flex h-8 w-8 items-center justify-center rounded-md text-3 hover:bg-[var(--bg-3)] hover:text-1 md:hidden"
        >
          <Search size={15} />
        </button>
        <button
          onClick={openHelp}
          title="快捷键帮助 (?)"
          className="flex h-8 w-8 items-center justify-center rounded-md font-mono text-[12px] text-3 hover:bg-[var(--bg-3)] hover:text-1"
        >
          ?
        </button>
        <button
          onClick={toggleTheme}
          title="切换主题 (t)"
          className="flex h-8 w-8 items-center justify-center rounded-md text-3 hover:bg-[var(--bg-3)] hover:text-1"
        >
          {theme === 'dark' ? <Moon size={14} /> : <Sun size={14} />}
        </button>
        <div className="ml-1" title={currentUser.email}>
          <Avatar id={currentUser.email} size={26} />
        </div>
      </div>
    </header>
  );
}
