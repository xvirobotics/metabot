import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { Monitor, Moon, Rows3, Sun } from 'lucide-react';
import { api, ApiError, type WhoamiResponse } from '../lib/api';
import { useShortcuts } from '../lib/shortcuts';
import { usePrefs, type Density, type ThemeMode } from '../layout/theme';
import { CliTokenCard } from '../components/cli/CliTokenCard';
import { AsyncState, Badge, cn, Kbd } from '../ui';
import styles from './Settings.module.css';

/* ============================================================
   Settings — `/settings` (redesign §5.7): everything "mine" in one
   place. Sections: Profile (whoami), Appearance (theme mode +
   density — prefs single-sourced in layout/theme.ts), Shortcuts
   (same live registry as the `?` dialog).
   ============================================================ */

function SectionCard({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className={styles.card}>
      <header className={styles.cardHead}>
        <p className="ds-eyebrow">{eyebrow}</p>
        <h2 className={styles.cardTitle}>{title}</h2>
      </header>
      {children}
    </section>
  );
}

// ----------------------------------------------------------------- Profile

function ProfileSection() {
  const [who, setWho] = useState<WhoamiResponse | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    api
      .whoami()
      .then((w) => {
        if (live) {
          setWho(w);
          setLoading(false);
        }
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (live) {
          setError(e instanceof Error ? e : new Error(String(e)));
          setLoading(false);
        }
      });
    return () => {
      live = false;
    };
  }, []);

  const rows: { label: string; value: React.ReactNode; mono?: boolean }[] = who
    ? [
        { label: 'Name / email', value: who.ownerName || '—' },
        { label: 'User ref', value: who.botName, mono: true },
        { label: 'Role', value: who.role },
        { label: 'Auth source', value: who.authSource || '—' },
        { label: 'Credential ID', value: who.credentialId ? `#${who.credentialId}` : '—', mono: true },
        {
          label: 'Public memory',
          value: who.memoryPublic ? (
            <Badge tone="success" dot>
              visible
            </Badge>
          ) : (
            <Badge tone="default" dot>
              private
            </Badge>
          ),
        },
      ]
    : [];

  return (
    <SectionCard eyebrow="Profile" title="Who you are here">
      <AsyncState loading={loading} error={error}>
        <dl className={styles.profileRows}>
          {rows.map((row) => (
            <div key={row.label} className={styles.profileRow}>
              <dt className={styles.profileLabel}>{row.label}</dt>
              <dd className={cn(styles.profileValue, row.mono && 'ds-mono')}>{row.value}</dd>
            </div>
          ))}
        </dl>
      </AsyncState>
    </SectionCard>
  );
}

// --------------------------------------------------------------- Appearance

const THEME_OPTIONS: { mode: ThemeMode; label: string; icon: React.ReactNode; hint: string }[] = [
  { mode: 'system', label: 'System', icon: <Monitor size={16} aria-hidden />, hint: 'Follows your OS appearance' },
  { mode: 'dark', label: 'Dark', icon: <Moon size={16} aria-hidden />, hint: 'The console default' },
  { mode: 'light', label: 'Light', icon: <Sun size={16} aria-hidden />, hint: 'Full light token set' },
];

const DENSITY_OPTIONS: { density: Density; label: string; hint: string }[] = [
  { density: 'comfortable', label: 'Comfortable', hint: 'Roomier rows — the default' },
  { density: 'compact', label: 'Compact', hint: 'Denser tables and lists' },
];

function AppearanceSection() {
  const { mode, density, setThemeMode, setDensity } = usePrefs();
  return (
    <SectionCard eyebrow="Appearance" title="Theme and density">
      <div className={styles.optionGroup}>
        <div className={styles.optionLabel}>Theme</div>
        <div className={styles.optionRow} role="radiogroup" aria-label="Theme">
          {THEME_OPTIONS.map((opt) => (
            <button
              key={opt.mode}
              type="button"
              role="radio"
              aria-checked={mode === opt.mode}
              data-active={mode === opt.mode || undefined}
              className={styles.option}
              onClick={() => setThemeMode(opt.mode)}
            >
              <span className={styles.optionIcon}>{opt.icon}</span>
              <span className={styles.optionText}>
                <span className={styles.optionName}>{opt.label}</span>
                <span className={styles.optionHint}>{opt.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className={styles.optionGroup}>
        <div className={styles.optionLabel}>Density</div>
        <div className={styles.optionRow} role="radiogroup" aria-label="Density">
          {DENSITY_OPTIONS.map((opt) => (
            <button
              key={opt.density}
              type="button"
              role="radio"
              aria-checked={density === opt.density}
              data-active={density === opt.density || undefined}
              className={styles.option}
              onClick={() => setDensity(opt.density)}
            >
              <span className={styles.optionIcon}>
                <Rows3 size={16} aria-hidden />
              </span>
              <span className={styles.optionText}>
                <span className={styles.optionName}>{opt.label}</span>
                <span className={styles.optionHint}>{opt.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </SectionCard>
  );
}

// --------------------------------------------------------------- Shortcuts

function ShortcutsSection() {
  const groups = useShortcuts();
  return (
    <SectionCard eyebrow="Shortcuts" title="Keyboard map">
      <p className={styles.shortcutsNote}>
        Same list as the <Kbd>?</Kbd> overlay — read from the live registry, so it never drifts.
      </p>
      <div className={styles.shortcutGroups}>
        {groups.map(({ group, items }) => (
          <div key={group} className={styles.shortcutGroup}>
            <h3 className={cn(styles.shortcutGroupTitle, 'ds-eyebrow')}>{group}</h3>
            <ul className={styles.shortcutList}>
              {items.map((item) => (
                <li key={`${group}:${item.keys}`} className={styles.shortcutRow}>
                  <span>{item.description}</span>
                  <span className={styles.shortcutKeys}>
                    {item.keys.split(' ').map((key, i) => (
                      <Kbd key={i}>{key}</Kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </SectionCard>
  );
}

// --------------------------------------------------------------- CLI tokens

function CliSection() {
  return (
    <SectionCard eyebrow="Access" title="CLI tokens">
      <div id="cli">
        <CliTokenCard />
      </div>
    </SectionCard>
  );
}

export function SettingsPage() {
  const loc = useLocation();
  useEffect(() => {
    if (loc.hash === '#cli') {
      document.getElementById('cli')?.scrollIntoView({ block: 'start' });
    }
  }, [loc.hash]);
  return (
    <div className={styles.page}>
      <header className={styles.pageHead}>
        <p className="ds-eyebrow">Everything that is yours</p>
        <h1 className={styles.pageTitle}>Settings</h1>
      </header>
      <ProfileSection />
      <AppearanceSection />
      <CliSection />
      <ShortcutsSection />
    </div>
  );
}
