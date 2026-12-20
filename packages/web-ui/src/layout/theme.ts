import { useSyncExternalStore } from 'react';

/* ============================================================
   theme.ts — single source of truth for appearance preferences
   (redesign §3.1 hard rule: data-theme, color-scheme and
   meta[name=theme-color] are always written together, here only).

   Persistence keys:
   - metabot-core:theme      'dark' | 'light' — the RESOLVED theme.
     Kept in sync for the pre-paint bootstrap in index.html and the
     legacy App.tsx readTheme() (both read this key only), so first
     paint never flashes the wrong theme.
   - metabot-core:theme-mode 'system' | 'dark' | 'light' — the user's
     choice. 'system' follows prefers-color-scheme live.
   - metabot-core:density    'compact' | 'comfortable' — row density,
     mirrored to <html data-density>. tokens.css maps it to --row-height /
     --row-padding-block; this module only owns persistence + the dataset.
   ============================================================ */

export type ResolvedTheme = 'dark' | 'light';
export type ThemeMode = 'system' | ResolvedTheme;
export type Density = 'compact' | 'comfortable';

const THEME_KEY = 'metabot-core:theme';
const THEME_MODE_KEY = 'metabot-core:theme-mode';
const DENSITY_KEY = 'metabot-core:density';

/** --background as hex, same values as the index.html bootstrap. */
export const THEME_META_COLOR: Record<ResolvedTheme, string> = {
  dark: '#0a0c11',
  light: '#f3f5f8',
};

export interface Prefs {
  mode: ThemeMode;
  resolved: ResolvedTheme;
  density: Density;
}

function readStorage(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — prefs only live for this session */
  }
}

function systemTheme(): ResolvedTheme {
  try {
    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: light)').matches
    ) {
      return 'light';
    }
  } catch {
    /* fall through to the dark default */
  }
  return 'dark';
}

function resolveTheme(mode: ThemeMode): ResolvedTheme {
  return mode === 'system' ? systemTheme() : mode;
}

function readMode(): ThemeMode {
  const stored = readStorage(THEME_MODE_KEY);
  if (stored === 'system' || stored === 'dark' || stored === 'light') return stored;
  // Legacy reads (pre-M3 App.tsx) only knew the resolved key; honour a
  // stored 'light' choice instead of snapping back to dark once.
  return readStorage(THEME_KEY) === 'light' ? 'light' : 'dark';
}

function readDensity(): Density {
  return readStorage(DENSITY_KEY) === 'compact' ? 'compact' : 'comfortable';
}

/** Push the resolved theme into the DOM — the only place allowed to. */
function applyTheme(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  root.style.colorScheme = resolved;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.appendChild(meta);
  }
  meta.content = THEME_META_COLOR[resolved];
}

function applyDensity(density: Density): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.density = density;
}

let state: Prefs = {
  mode: readMode(),
  resolved: 'dark',
  density: readDensity(),
};
state = { ...state, resolved: resolveTheme(state.mode) };

const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function setState(patch: Partial<Prefs>) {
  state = { ...state, ...patch };
  emit();
}

// Follow the OS theme while mode is 'system' (one listener for the session).
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  try {
    window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
      if (state.mode !== 'system') return;
      const resolved = resolveTheme('system');
      writeStorage(THEME_KEY, resolved);
      applyTheme(resolved);
      setState({ resolved });
    });
  } catch {
    /* matchMedia exists but is not observable — system sync degrades to mount-time */
  }
}

// Apply whatever was persisted as soon as the module loads, so direct
// imports in tests / future entry points stay consistent with the DOM.
applyTheme(state.resolved);
applyDensity(state.density);

export function setThemeMode(mode: ThemeMode): void {
  const resolved = resolveTheme(mode);
  writeStorage(THEME_MODE_KEY, mode);
  writeStorage(THEME_KEY, resolved);
  applyTheme(resolved);
  setState({ mode, resolved });
}

/** Explicit dark↔light flip (topbar button, `t` shortcut): picks a side. */
export function toggleTheme(): void {
  setThemeMode(state.resolved === 'dark' ? 'light' : 'dark');
}

export function setDensity(density: Density): void {
  writeStorage(DENSITY_KEY, density);
  applyDensity(density);
  setState({ density });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): Prefs {
  return state;
}

/** Reactive view over the appearance prefs (theme mode, resolved, density). */
export function usePrefs(): Prefs & {
  setThemeMode: typeof setThemeMode;
  toggleTheme: typeof toggleTheme;
  setDensity: typeof setDensity;
} {
  const prefs = useSyncExternalStore(subscribe, getSnapshot);
  return { ...prefs, setThemeMode, toggleTheme, setDensity };
}
