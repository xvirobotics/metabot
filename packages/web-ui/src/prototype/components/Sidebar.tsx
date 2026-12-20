import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Blocks,
  Bot,
  ChevronsUpDown,
  FolderGit2,
  FolderKanban,
  Keyboard,
  MessageSquare,
  Moon,
  PanelLeft,
  Search,
  Server,
  Sun,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { cn } from '@/lib/utils';
import { useTheme } from '@/lib/theme-context';
import {
  COLLAPSED_SIDEBAR_WIDTH,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  useShell,
} from '@/lib/shell';
import Avatar from '@/components/shared/Avatar';
import BrandLogo from '@/components/shared/BrandLogo';
import { useRealData } from '@/data/real-data';
import { useUnread } from '../../lib/unread';

interface PrimaryNavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number | string; strokeWidth?: number; className?: string }>;
  match: (pathname: string) => boolean;
  badge?: number;
}

const PRIMARY_ITEMS: PrimaryNavItem[] = [
  {
    to: '/',
    label: '项目',
    icon: FolderKanban,
    match: (p) =>
      p === '/' ||
      p.startsWith('/projects') ||
      p.startsWith('/milestones') ||
      p.startsWith('/milestone-1') ||
      p.startsWith('/analytics') ||
      p.startsWith('/workspace') ||
      p.startsWith('/t5t'),
  },
  {
    to: '/memory',
    label: '知识库',
    icon: FolderGit2,
    match: (p) => p.startsWith('/memory') || p.startsWith('/users'),
  },
  {
    to: '/chat',
    label: '对话',
    icon: MessageSquare,
    match: (p) => p.startsWith('/chat'),
  },
  {
    to: '/agents',
    label: 'Agents',
    icon: Bot,
    match: (p) => p.startsWith('/agents'),
  },
  {
    to: '/skills',
    label: '技能',
    icon: Blocks,
    match: (p) => p.startsWith('/skills'),
  },
];

const SECONDARY_NAV: PrimaryNavItem[] = [
  { to: '/people', label: '团队', icon: Users, match: (p) => p.startsWith('/people') },
  { to: '/cli', label: '终端接入', icon: Terminal, match: (p) => p.startsWith('/cli') || p.startsWith('/bridge') },
];

const SECONDARY_ITEMS = [
  { to: '/bridge', label: 'Agent 安装指南', icon: Server },
];

export default function Sidebar({ drawer = false, onNavigate }: { drawer?: boolean; onNavigate?: () => void }) {
  const { theme, toggleTheme } = useTheme();
  const {
    sidebarCollapsed: shellCollapsed,
    toggleSidebar,
    openPalette,
    openHelp,
    sidebarWidth = DEFAULT_SIDEBAR_WIDTH,
    setSidebarWidth,
    sidebarResizing = false,
    setSidebarResizing,
  } = useShell();
  const collapsed = drawer ? false : shellCollapsed;
  const { pathname } = useLocation();
  const { currentUser, chatSessions } = useRealData();
  const liveUnread = useUnread('chat');
  const unreadTotal = liveUnread || chatSessions.reduce((sum, session) => sum + session.unread, 0);

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const startResize = useCallback(
    (event: React.MouseEvent) => {
      if (!setSidebarWidth) return;
      event.preventDefault();
      setSidebarResizing?.(true);

      const onMouseMove = (moveEvent: MouseEvent) => {
        const next = Math.round(
          Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, moveEvent.clientX)),
        );
        setSidebarWidth(next);
      };

      const onMouseUp = () => {
        setSidebarResizing?.(false);
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };

      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [setSidebarResizing, setSidebarWidth],
  );

  const resetWidth = useCallback(() => {
    setSidebarWidth?.(DEFAULT_SIDEBAR_WIDTH);
  }, [setSidebarWidth]);

  const items = PRIMARY_ITEMS.map((item) => (item.to === '/chat' ? { ...item, badge: unreadTotal } : item));

  const renderItems = (list: PrimaryNavItem[]) => (
    <>
          {list.map((item) => {
              const Icon = item.icon;
              const isActive = item.match(pathname);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  title={collapsed ? item.label : undefined}
                  onClick={onNavigate}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'group relative flex h-10 items-center rounded-full text-[14.5px] transition-colors',
                    collapsed ? 'justify-center px-0' : 'gap-3 px-3.5',
                    isActive
                      ? 'bg-[var(--sb-active)] font-semibold text-[var(--sb-text)]'
                      : 'text-[var(--sb-text-2)] hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text)]',
                  )}
                >
                  <Icon
                    size={18}
                    strokeWidth={isActive ? 2.25 : 1.75}
                    className={cn(
                      'shrink-0',
                      isActive ? 'text-[var(--sb-text)]' : 'text-[var(--sb-text-2)]',
                    )}
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                  {!collapsed && item.badge ? (
                    <span className="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-[11px] font-semibold tabular-nums text-white">
                      {item.badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
    </>
  );

  return (
    <aside
      style={{ width: drawer ? 248 : collapsed ? COLLAPSED_SIDEBAR_WIDTH : sidebarWidth }}
      className={cn(
        'flex flex-col border-r border-[var(--sb-border)] bg-[var(--sb-bg)] text-[var(--sb-text)]',
        !sidebarResizing && 'transition-[width] duration-150 ease-out',
        drawer ? 'h-full pb-[env(safe-area-inset-bottom)]' : 'fixed left-0 top-0 z-40 h-[100dvh]',
      )}
    >
      {/* Top brand + collapse toggle (ChatGPT style, no bottom divider) */}
      <div
        className={cn(
          'flex h-12 shrink-0 items-center',
          collapsed ? 'justify-center px-0' : 'justify-between gap-2 px-3',
        )}
      >
        {collapsed ? (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-label="展开侧边栏"
            title="展开侧边栏 ["
            className="group flex h-8 w-8 items-center justify-center rounded-full text-[var(--sb-text)] transition-colors hover:bg-[var(--sb-hover)]"
          >
            <BrandLogo variant="mark" decorative className="h-[18px] w-7 group-hover:hidden" />
            <PanelLeft size={16} className="hidden text-[var(--sb-text-2)] group-hover:block" />
          </button>
        ) : (
          <>
            <Link
              to="/"
              onClick={onNavigate}
              aria-label="XVI Robotics"
              className="flex min-w-0 items-center text-[var(--sb-text)] transition-opacity hover:opacity-80"
            >
              <BrandLogo variant="wordmark" decorative className="h-[18px] w-[144px] max-w-full" />
            </Link>
            {drawer ? (
              <button
                type="button"
                onClick={onNavigate}
                aria-label="关闭导航"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--sb-text-3)] transition-colors hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text)]"
              >
                <X size={16} />
              </button>
            ) : (
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="折叠侧边栏"
                title="折叠侧边栏 ["
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--sb-text-3)] transition-colors hover:bg-[var(--sb-hover)] hover:text-[var(--sb-text)]"
              >
                <PanelLeft size={16} />
              </button>
            )}
          </>
        )}
      </div>

      {/* Compact search trigger */}
      <div className={cn('shrink-0 pb-1.5', collapsed ? 'px-2' : 'px-2.5')}>
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            openPalette();
          }}
          title={collapsed ? '搜索 (⌘K)' : undefined}
          aria-label="搜索"
          className={cn(
            'flex h-10 w-full items-center rounded-full border border-[var(--sb-border)] bg-[var(--sb-field)] text-[14px] text-[var(--sb-text-3)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--sb-text-2)]',
            pathname.startsWith('/search') && 'bg-[var(--sb-active)] text-[var(--sb-text)]',
            collapsed ? 'justify-center px-0' : 'gap-2.5 px-3.5',
          )}
        >
          <Search size={16} className="shrink-0 text-[var(--sb-text-3)]" />
          {!collapsed && (
            <>
              <span className="truncate">搜索</span>
              <kbd className="ml-auto hidden rounded-md px-1 font-mono text-[11px] leading-none text-[var(--sb-text-3)] md:inline-flex">
                ⌘K
              </kbd>
            </>
          )}
        </button>
      </div>

      {/* 5 primary destinations */}
      <nav aria-label="主导航" className={cn('flex-1 overflow-y-auto pb-2 pt-3', collapsed ? 'px-2' : 'px-2.5')}>
        <div className="flex flex-col gap-1">
          {renderItems(items)}
        </div>
        <div className={cn('my-3 h-px bg-[var(--sb-border)]', collapsed ? 'mx-2' : 'mx-3')} />
        <div className="flex flex-col gap-1">
          {renderItems(SECONDARY_NAV)}
        </div>
      </nav>

      {/* Bottom user profile row + floating popover menu */}
      <div ref={menuRef} className={cn('relative shrink-0 p-2.5', collapsed && 'px-2')}>
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          title={collapsed ? currentUser.name : undefined}
          className={cn(
            'flex w-full items-center rounded-full py-2 text-left transition-colors hover:bg-[var(--sb-hover)]',
            menuOpen && 'bg-[var(--sb-hover)]',
            collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
          )}
        >
          <Avatar id={currentUser.email} size={26} />
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--sb-text)]">
                {currentUser.name}
              </span>
              <ChevronsUpDown size={13} className="shrink-0 text-[var(--sb-text-3)]" />
            </>
          )}
        </button>

        {menuOpen && (
          <div
            role="menu"
            className={cn(
              'absolute z-50 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elev)] p-1.5 text-1 shadow-[var(--elev-shadow)]',
              collapsed ? 'bottom-2 left-full ml-2 w-[224px]' : 'bottom-full left-2 right-2 mb-1.5 min-w-[208px]',
            )}
          >
            <div className="px-2.5 py-2">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[13px] font-medium text-1">{currentUser.name}</span>
                {currentUser.role === 'admin' && (
                  <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-ink)]">
                    管理员
                  </span>
                )}
              </div>
              <div className="truncate text-[11.5px] text-3">{currentUser.email}</div>
            </div>

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            {SECONDARY_ITEMS.map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onNavigate?.();
                }}
                className="flex h-9 items-center gap-2.5 rounded-xl px-3 text-[13.5px] text-1 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
              >
                <Icon size={14} className="shrink-0 text-3" />
                <span className="truncate">{label}</span>
              </Link>
            ))}

            <div className="my-1 h-px bg-[var(--border-subtle)]" />

            <button
              type="button"
              role="menuitem"
              onClick={toggleTheme}
              className="flex h-9 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[13.5px] text-1 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
            >
              {theme === 'dark' ? (
                <Sun size={14} className="shrink-0 text-3" />
              ) : (
                <Moon size={14} className="shrink-0 text-3" />
              )}
              <span className="flex-1 truncate">{theme === 'dark' ? '浅色外观' : '深色外观'}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                openHelp();
              }}
              className="flex h-9 w-full items-center gap-2.5 rounded-xl px-3 text-left text-[13.5px] text-1 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
            >
              <Keyboard size={14} className="shrink-0 text-3" />
              <span className="flex-1 truncate">快捷键</span>
              <kbd className="kbd">?</kbd>
            </button>
          </div>
        )}
      </div>

      {/* Draggable width handle (double-click resets to 204px) */}
      {!drawer && !collapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="拖拽调整侧边栏宽度"
          title="拖拽调整侧边栏宽度（双击复位）"
          onMouseDown={startResize}
          onDoubleClick={resetWidth}
          className="group/sidebar-resizer absolute -right-1 top-0 z-50 hidden h-full w-2 cursor-col-resize select-none md:block"
        >
          <div
            className={cn(
              'mx-auto h-full w-[2px] transition-colors duration-150',
              sidebarResizing
                ? 'bg-[var(--accent)]'
                : 'bg-transparent group-hover/sidebar-resizer:bg-[var(--border-strong)]',
            )}
          />
        </div>
      )}
    </aside>
  );
}
