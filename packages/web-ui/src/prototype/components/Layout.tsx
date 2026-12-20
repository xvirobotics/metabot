import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Menu, Search, X } from 'lucide-react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import Sidebar from './Sidebar';
import {
  COLLAPSED_SIDEBAR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  ShellContext,
} from '@/lib/shell';
import { cn } from '@/lib/utils';
import { useTheme } from '@/lib/theme-context';
import { useIsMobile } from '@/hooks/use-mobile';
import BrandLogo from '@/components/shared/BrandLogo';
import RouteErrorBoundary from '@/components/shared/RouteErrorBoundary';
import PageSkeleton from '@/components/shared/PageSkeleton';

const CommandPalette = lazy(() => import('./CommandPalette'));

const SHORTCUT_ROWS: { keys: string[]; desc: string }[] = [
  { keys: ['⌘K', 'Ctrl+K'], desc: '全局命令与搜索' },
  { keys: ['['], desc: '折叠 / 展开侧边栏' },
  { keys: ['g h'], desc: '项目星图' },
  { keys: ['g m'], desc: '里程碑总览' },
  { keys: ['g p'], desc: '全部项目' },
  { keys: ['g a'], desc: '效能分析' },
  { keys: ['g k'], desc: 'Memory 知识库' },
  { keys: ['g b'], desc: 'Agent 名册' },
  { keys: ['g c'], desc: 'Chat 控制台' },
  { keys: ['g s'], desc: 'Skills 技能库' },
  { keys: ['?'], desc: '快捷键帮助' },
  { keys: ['t'], desc: '切换深浅主题' },
];

const GOTO_MAP: Record<string, string> = {
  h: '/',
  m: '/milestones',
  p: '/projects',
  t: '/projects',
  a: '/analytics',
  k: '/memory',
  u: '/people',
  b: '/agents',
  c: '/chat',
  s: '/skills',
};

export function routeTransitionKey(pathname: string): string {
  return pathname.split('/').filter(Boolean)[0] ?? 'home';
}

const SIDEBAR_WIDTH_KEY = 'metabot:sidebar-width';

function readSavedSidebarWidth(): number {
  try {
    const raw = Number(window.localStorage.getItem(SIDEBAR_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= MIN_SIDEBAR_WIDTH && raw <= MAX_SIDEBAR_WIDTH) return raw;
  } catch {
    /* ignore */
  }
  return DEFAULT_SIDEBAR_WIDTH;
}

export default function Layout() {
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 1024);
  const [sidebarWidth, setSidebarWidthState] = useState<number>(() => readSavedSidebarWidth());
  const [sidebarResizing, setSidebarResizing] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isMobile = useIsMobile();
  const { toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const gPending = useRef(false);
  const gTimer = useRef(0);

  const toggleSidebar = useCallback(() => setCollapsed((c) => !c), []);
  const setSidebarCollapsed = useCallback((next: boolean) => setCollapsed(next), []);
  const setSidebarWidth = useCallback((next: number) => {
    const clamped = Math.round(Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, next)));
    setSidebarWidthState(clamped);
    try {
      window.localStorage.setItem(SIDEBAR_WIDTH_KEY, String(clamped));
    } catch {
      /* ignore */
    }
  }, []);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (e.key === 'Escape') {
        setPaletteOpen(false);
        setHelpOpen(false);
        return;
      }
      if (typing) return;

      if (e.key === '[') {
        e.preventDefault();
        toggleSidebar();
      } else if (e.key === 't' && !gPending.current) {
        toggleTheme();
      } else if (e.key === '?') {
        setHelpOpen((o) => !o);
      } else if (e.key === 'g') {
        gPending.current = true;
        window.clearTimeout(gTimer.current);
        gTimer.current = window.setTimeout(() => (gPending.current = false), 800);
      } else if (gPending.current) {
        const to = GOTO_MAP[e.key.toLowerCase()];
        if (to) navigate(to);
        gPending.current = false;
        window.clearTimeout(gTimer.current);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, toggleSidebar, toggleTheme]);

  return (
    <ShellContext.Provider
      value={{
        toggleSidebar,
        setSidebarCollapsed,
        openPalette,
        openHelp,
        sidebarCollapsed: collapsed,
        sidebarWidth,
        setSidebarWidth,
        sidebarResizing,
        setSidebarResizing,
        mobileMenuOpen,
        setMobileMenuOpen,
      }}
    >
      <div className="relative min-h-[100dvh] bg-[var(--bg-0)] text-1">
        {/* Desktop left rail */}
        <div className="max-md:hidden">
          <Sidebar />
        </div>

        {/* Mobile drawer */}
        {mobileMenuOpen && (
          <>
            <div
              className="fixed inset-0 z-[60] bg-black/55 backdrop-blur-[3px] md:hidden"
              onClick={closeMobileMenu}
            />
            <div
              className="fixed bottom-0 left-0 top-0 z-[65] md:hidden"
              style={{ paddingTop: 'env(safe-area-inset-top)' }}
            >
              <Sidebar drawer onNavigate={closeMobileMenu} />
            </div>
          </>
        )}

        {/* Main content column */}
        <div
          style={{ paddingLeft: isMobile ? 0 : collapsed ? COLLAPSED_SIDEBAR_WIDTH : sidebarWidth }}
          className={cn(
            'relative z-10 flex min-h-[100dvh] flex-col',
            !sidebarResizing && 'transition-[padding-left] duration-150 ease-out',
          )}
        >
          {/* Mobile-only minimal 48px bar */}
          <header
            className="sticky top-0 z-30 flex h-12 shrink-0 items-center justify-between border-b border-[var(--sb-border)] bg-[var(--sb-bg)] px-3 text-[var(--sb-text)] md:hidden"
            style={{ paddingTop: 'env(safe-area-inset-top)' }}
          >
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="打开导航"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--sb-text-2)] transition-colors hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text)]"
            >
              <Menu size={18} />
            </button>
            <Link to="/" aria-label="XVI Robotics" className="flex items-center text-[var(--sb-text)]">
              <BrandLogo variant="wordmark" decorative className="h-[15px] w-[126px]" />
            </Link>
            <button
              type="button"
              onClick={openPalette}
              aria-label="搜索"
              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--sb-text-2)] transition-colors hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text)]"
            >
              <Search size={17} />
            </button>
          </header>

          <main className={cn('flex-1', sidebarResizing && 'pointer-events-none select-none')}>
            <Suspense
              fallback={
                <PageSkeleton
                  variant={location.pathname.startsWith('/memory') || location.pathname.startsWith('/chat') ? 'split' : 'page'}
                />
              }
            >
              <RouteErrorBoundary resetKey={location.pathname}>
                <Outlet />
              </RouteErrorBoundary>
            </Suspense>
          </main>
        </div>

        {paletteOpen && (
          <Suspense fallback={null}>
            <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
          </Suspense>
        )}

        {/* Keyboard shortcuts modal */}
        {helpOpen && (
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
            onClick={() => setHelpOpen(false)}
          >
            <aside
              className="flex max-h-[82dvh] w-full max-w-[400px] flex-col overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elev)] shadow-[var(--elev-shadow)]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-5">
                <span className="text-[15px] font-semibold text-1">快捷键</span>
                <button
                  type="button"
                  onClick={() => setHelpOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
                  aria-label="关闭"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-5 py-2">
                {SHORTCUT_ROWS.map((row) => (
                  <div
                    key={row.desc}
                    className="flex items-center justify-between border-b border-[var(--border-subtle)] py-2.5 last:border-0"
                  >
                    <span className="text-[13px] text-2">{row.desc}</span>
                    <span className="flex gap-1">
                      {row.keys.map((k) => (
                        <kbd key={k} className="kbd">
                          {k}
                        </kbd>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </aside>
          </div>
        )}
      </div>
    </ShellContext.Provider>
  );
}
