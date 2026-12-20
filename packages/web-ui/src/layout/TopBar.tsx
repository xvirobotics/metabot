import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { LogOut, Menu, Moon, Search, Settings, Sun, UserRound } from 'lucide-react';
import { api, ApiError, type WhoamiResponse } from '../lib/api';
import { clearApiToken } from '../lib/auth';
import { DropdownMenu, IconButton, Kbd } from '../ui';
import { Breadcrumb } from './Breadcrumb';
import { usePrefs } from './theme';
import styles from './TopBar.module.css';

/* ============================================================
   TopBar — [⌘K trigger][breadcrumb] … [theme][identity avatar menu]
   (redesign §4.1: the old nav-link row retires; identity enters the
   topbar for the first time via /api/whoami).
   ============================================================ */

function initialsFor(who: WhoamiResponse): string {
  const name = who.ownerName || who.botName;
  return name.slice(0, 1).toUpperCase() || '?';
}

function AvatarMenu() {
  const nav = useNavigate();
  const [who, setWho] = useState<WhoamiResponse | null>(null);

  useEffect(() => {
    let live = true;
    api
      .whoami()
      .then((w) => {
        if (live) setWho(w);
      })
      .catch((e) => {
        // 401 already bounces to sign-in inside api.ts; anything else just
        // leaves the generic avatar in place — identity is nice-to-have.
        if (e instanceof ApiError && e.status === 401) return;
      });
    return () => {
      live = false;
    };
  }, []);

  const displayName = who ? who.ownerName || who.botName : null;

  return (
    <DropdownMenu
      align="end"
      trigger={
        <button type="button" className={styles.avatarButton} aria-label="Account menu">
          <span className={styles.avatar} aria-hidden>
            {who ? initialsFor(who) : <UserRound size={16} />}
          </span>
          {displayName ? <span className={styles.avatarName}>{displayName}</span> : null}
        </button>
      }
      items={[
        {
          label: who ? (
            <span className={styles.identity}>
              <span className={styles.identityName}>{who.ownerName || who.botName}</span>
              <span className={styles.identityMeta}>
                {who.botName} · {who.role}
                {who.authSource ? ` · ${who.authSource}` : ''}
              </span>
            </span>
          ) : (
            'Identity unavailable'
          ),
          icon: <UserRound size={16} />,
          disabled: true,
        },
        {
          label: 'Settings',
          icon: <Settings size={16} />,
          shortcut: 'g ,',
          onSelect: () => nav('/settings'),
        },
        {
          label: 'Sign out',
          icon: <LogOut size={16} />,
          onSelect: () => {
            clearApiToken(true);
          },
        },
      ]}
    />
  );
}

export function TopBar({
  onOpenPalette,
  onToggleMenu,
}: {
  onOpenPalette: () => void;
  onToggleMenu: () => void;
}) {
  const loc = useLocation();
  const { resolved, toggleTheme } = usePrefs();
  const next = resolved === 'dark' ? 'light' : 'dark';

  return (
    <header className={styles.topbar}>
      <IconButton
        className={styles.hamburger}
        aria-label="Toggle navigation"
        onClick={onToggleMenu}
      >
        <Menu size={16} aria-hidden />
      </IconButton>

      <button type="button" className={styles.paletteTrigger} onClick={onOpenPalette}>
        <Search size={14} aria-hidden />
        <span className={styles.palettePlaceholder}>Search or command…</span>
        <Kbd>⌘K</Kbd>
      </button>

      <Breadcrumb pathname={loc.pathname} />

      <div className={styles.right}>
        <IconButton
          aria-label={`Switch to ${next} mode`}
          aria-pressed={resolved === 'light'}
          title={`Switch to ${next} mode ( t )`}
          onClick={toggleTheme}
        >
          {resolved === 'dark' ? <Sun size={16} aria-hidden /> : <Moon size={16} aria-hidden />}
        </IconButton>
        <AvatarMenu />
      </div>
    </header>
  );
}
