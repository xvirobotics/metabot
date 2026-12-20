import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { CommandPalette } from '../command/CommandPalette';
import { ShortcutHelp } from '../command/ShortcutHelp';
import { registerShortcut, installGlobalShortcuts } from '../lib/shortcuts';
import { useUnread } from '../lib/unread';
import { Badge, cn, IconButton, Tooltip } from '../ui';
import { NAV_GROUPS, type NavItem } from './nav';
import { toggleTheme } from './theme';
import { TopBar } from './TopBar';
import styles from './AppShell.module.css';

/* ============================================================
   AppShell — sidebar 240px + topbar + content (redesign §4.1).
   Owns: sidebar collapse (persisted), the mobile drawer, the global
   shortcut listener + registrations, the ⌘K palette and the `?` help
   dialog. Page chrome below the topbar belongs to the routes.
   ============================================================ */

const SIDEBAR_STATE_KEY = 'metabot-core:sidebar-collapsed';

function readSidebarCollapsed(): boolean {
  try {
    const stored = localStorage.getItem(SIDEBAR_STATE_KEY);
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch {
    /* fall through to the width-based default */
  }
  // Same first-run rule as the legacy shell: phone-width starts collapsed.
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(max-width: 640px)').matches
    );
  } catch {
    return false;
  }
}

function UnreadBadge({ unreadKey }: { unreadKey: string }) {
  const count = useUnread(unreadKey);
  if (count <= 0) return null;
  return (
    <Badge tone="default" className={styles.badge}>
      {count > 99 ? '99+' : count}
    </Badge>
  );
}

function NavEntry({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const link = (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) => cn(styles.item, isActive && styles.itemActive)}
      aria-label={collapsed ? item.label : undefined}
    >
      <item.icon size={16} aria-hidden className={styles.itemIcon} />
      <span className={styles.itemLabel}>{item.label}</span>
      {item.unreadKey ? <UnreadBadge unreadKey={item.unreadKey} /> : null}
    </NavLink>
  );
  if (!collapsed) return link;
  return (
    <Tooltip content={item.label} side="right" delayDuration={200}>
      {link}
    </Tooltip>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState<boolean>(readSidebarCollapsed);
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  const navRef = useRef(nav);
  navRef.current = nav;

  const toggleSidebar = useCallback(() => {
    setCollapsed((cur) => {
      const next = !cur;
      try {
        localStorage.setItem(SIDEBAR_STATE_KEY, next ? '1' : '0');
      } catch {
        /* storage unavailable — collapse only for this session */
      }
      return next;
    });
  }, []);

  // Navigating dismisses the drawer (mobile) — it is an overlay, not a pane.
  useEffect(() => {
    setMenuOpen(false);
  }, [loc.pathname]);

  // One listener, one registry: every global shortcut in the app lives here.
  useEffect(() => {
    const go = (to: string) => () => navRef.current(to);
    const unregister = [
      registerShortcut({
        keys: '⌘K',
        description: 'Open command palette',
        group: 'Actions',
        handler: () => setPaletteOpen((open) => !open),
      }),
      registerShortcut({
        keys: '/',
        description: 'Open command palette',
        group: 'Actions',
        handler: () => setPaletteOpen(true),
      }),
      registerShortcut({
        keys: '?',
        description: 'Keyboard shortcuts',
        group: 'Actions',
        handler: () => setHelpOpen(true),
      }),
      registerShortcut({
        keys: '[',
        description: 'Toggle sidebar',
        group: 'Appearance',
        handler: toggleSidebar,
      }),
      registerShortcut({
        keys: 't',
        description: 'Toggle dark / light theme',
        group: 'Appearance',
        handler: toggleTheme,
      }),
      registerShortcut({ keys: 'g o', description: 'Go to Overview', group: 'Navigation', handler: go('/') }),
      registerShortcut({ keys: 'g c', description: 'Go to Chat', group: 'Navigation', handler: go('/chat') }),
      registerShortcut({ keys: 'g t', description: 'Go to T5T', group: 'Navigation', handler: go('/t5t') }),
      registerShortcut({ keys: 'g m', description: 'Go to Memory', group: 'Navigation', handler: go('/memory') }),
      registerShortcut({ keys: 'g s', description: 'Go to Skills', group: 'Navigation', handler: go('/skills') }),
      registerShortcut({ keys: 'g a', description: 'Go to Agents', group: 'Navigation', handler: go('/agents') }),
      registerShortcut({ keys: 'g ,', description: 'Go to Settings', group: 'Navigation', handler: go('/settings') }),
    ];
    const uninstall = installGlobalShortcuts();
    return () => {
      unregister.forEach((fn) => fn());
      uninstall();
    };
  }, [toggleSidebar]);

  return (
    <div className={styles.shell} data-collapsed={collapsed ? '' : undefined}>
      <div
        className={styles.scrim}
        data-open={menuOpen ? '' : undefined}
        onClick={() => setMenuOpen(false)}
        aria-hidden
      />
      <aside className={styles.sidebar} data-open={menuOpen ? '' : undefined}>
        <Link to="/" className={styles.logo} aria-label="MetaBot console — Overview">
          <span className={styles.logoName}>{collapsed ? 'M' : 'MetaBot'}</span>
          {!collapsed && <span className={styles.logoSub}>console</span>}
        </Link>
        <nav className={styles.nav} aria-label="Primary">
          {NAV_GROUPS.map((group, gi) => (
            <div className={styles.group} key={group.label ?? gi}>
              {group.label && !collapsed ? (
                <div className={cn(styles.groupLabel, 'ds-eyebrow')}>{group.label}</div>
              ) : null}
              {collapsed && gi > 0 ? <div className={styles.groupRule} aria-hidden /> : null}
              {group.items.map((item) => (
                <NavEntry key={item.to} item={item} collapsed={collapsed} />
              ))}
            </div>
          ))}
        </nav>
        <div className={styles.sidebarFoot}>
          <Tooltip content={collapsed ? 'Expand sidebar ( [ )' : 'Collapse sidebar ( [ )'} side="right" delayDuration={200}>
            <IconButton
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-pressed={collapsed}
              onClick={toggleSidebar}
            >
              {collapsed ? (
                <PanelLeftOpen size={16} aria-hidden />
              ) : (
                <PanelLeftClose size={16} aria-hidden />
              )}
            </IconButton>
          </Tooltip>
        </div>
      </aside>
      <div className={styles.column}>
        <TopBar onOpenPalette={() => setPaletteOpen(true)} onToggleMenu={() => setMenuOpen((o) => !o)} />
        <main className={styles.content}>{children}</main>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onToggleSidebar={toggleSidebar} />
      <ShortcutHelp open={helpOpen} onOpenChange={setHelpOpen} />
    </div>
  );
}
