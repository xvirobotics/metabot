import { useSyncExternalStore } from 'react';

/* ============================================================
   shortcuts.ts — global keyboard shortcut registry (redesign §4.1).

   One registry, rendered in two places (⌘K footer help / `?` dialog /
   Settings) and dispatched by one window keydown listener installed by
   the AppShell. Shortcut owners register { keys, description, group,
   handler }; the dispatcher derives matching from `keys`:

     '⌘K'     modifier chord — ⌘ (meta) OR ctrl both satisfy it (the
              cross-platform "mod" convention); fires even from inputs.
     'g m'    two-key sequence — head key, then the second key within
              SEQUENCE_WINDOW_MS.
     '/', '?', '[', 't' … single keys — suppressed while a field has
              focus (input / textarea / select / contenteditable), and
              never fire with meta/ctrl/alt held.

   `j`/`k` are reserved for upcoming list navigation (memory tree /
   palette rows are local) — nothing binds them globally yet.
   ============================================================ */

export interface ShortcutDef {
  /** Display form, e.g. '⌘K', 'g m', '[', '?'. Also the match spec. */
  keys: string;
  description: string;
  group: string;
  handler: () => void;
}

export const SEQUENCE_WINDOW_MS = 600;

const registry: ShortcutDef[] = [];
const listeners = new Set<() => void>();
let version = 0;

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

/**
 * Register a global shortcut. Returns an unregister function.
 * Duplicate `keys` are allowed-last-registration-wins on dispatch.
 */
export function registerShortcut(def: ShortcutDef): () => void {
  registry.push(def);
  emit();
  return () => {
    const i = registry.lastIndexOf(def);
    if (i >= 0) registry.splice(i, 1);
    emit();
  };
}

export function listShortcuts(): readonly ShortcutDef[] {
  return registry;
}

/** Registry content grouped for `?` help / Settings, insertion-ordered. */
export function groupedShortcuts(): { group: string; items: ShortcutDef[] }[] {
  const groups: { group: string; items: ShortcutDef[] }[] = [];
  for (const def of registry) {
    let g = groups.find((x) => x.group === def.group);
    if (!g) {
      g = { group: def.group, items: [] };
      groups.push(g);
    }
    g.items.push(def);
  }
  return groups;
}

/** Test-only: drop every registration so suites stay isolated. */
export function clearShortcuts(): void {
  registry.length = 0;
  emit();
}

function subscribeShortcuts(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reactive registry — ShortcutHelp / Settings re-render on (un)register. */
export function useShortcuts(): ReturnType<typeof groupedShortcuts> {
  useSyncExternalStore(subscribeShortcuts, () => version);
  return groupedShortcuts();
}

interface KeyLike {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

function inEditableField(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement;
  if (!el) return false;
  if ((el as HTMLElement).isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

type Matcher =
  | { type: 'chord'; key: string }
  | { type: 'sequence'; head: string; tail: string }
  | { type: 'single'; key: string };

function parseKeys(keys: string): Matcher {
  if (keys.startsWith('⌘') || keys.startsWith('⌃')) {
    return { type: 'chord', key: keys.slice(1).toLowerCase() };
  }
  const parts = keys.split(/\s+/).filter(Boolean);
  if (parts.length === 2) {
    return { type: 'sequence', head: parts[0].toLowerCase(), tail: parts[1].toLowerCase() };
  }
  return { type: 'single', key: keys };
}

function matcherFor(def: ShortcutDef): Matcher {
  return parseKeys(def.keys);
}

export interface ShortcutDispatcher {
  /** Dispatch one keydown; returns true when a shortcut consumed it. */
  dispatch: (e: KeyLike) => boolean;
}

/**
 * Pure dispatch core — exported so tests drive it without a DOM listener.
 * `now` is injectable for sequence-window tests.
 */
export function createDispatcher(now: () => number = () => Date.now()): ShortcutDispatcher {
  let pendingHead: { head: string; expiresAt: number } | null = null;

  const matchesSingle = (def: ShortcutDef, e: KeyLike): boolean => {
    const m = matcherFor(def);
    if (m.type === 'chord') {
      // '⌘' is the cross-platform "mod" key: meta on macOS, ctrl elsewhere.
      return e.key.toLowerCase() === m.key && (e.metaKey || e.ctrlKey);
    }
    if (m.type === 'single') {
      // Single keys must not fire while a modifier combo is held (except
      // shift — it is how '?' and many literal keys are produced).
      return e.key === m.key && !e.metaKey && !e.ctrlKey && !e.altKey;
    }
    return false;
  };

  const dispatch = (e: KeyLike): boolean => {
    // 1. Modifier chords fire from anywhere — ⌘K must work while typing.
    for (let i = registry.length - 1; i >= 0; i--) {
      const def = registry[i];
      if (matcherFor(def).type !== 'chord') continue;
      if (matchesSingle(def, e)) {
        pendingHead = null;
        def.handler();
        return true;
      }
    }

    if (inEditableField()) {
      pendingHead = null;
      return false;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return false;

    const at = now();

    // 2. A sequence tail, if a head is pending and the window is open.
    if (pendingHead) {
      const head = pendingHead;
      pendingHead = null;
      if (at <= head.expiresAt) {
        const tail = e.key.toLowerCase();
        for (let i = registry.length - 1; i >= 0; i--) {
          const def = registry[i];
          const m = matcherFor(def);
          if (m.type === 'sequence' && m.head === head.head && m.tail === tail) {
            def.handler();
            return true;
          }
        }
      }
    }

    // 3. Sequence heads: swallow the key and arm the window.
    for (let i = registry.length - 1; i >= 0; i--) {
      const def = registry[i];
      const m = matcherFor(def);
      if (m.type === 'sequence' && m.head === e.key.toLowerCase()) {
        pendingHead = { head: m.head, expiresAt: at + SEQUENCE_WINDOW_MS };
        return true;
      }
    }

    // 4. Plain single keys (last registration wins).
    for (let i = registry.length - 1; i >= 0; i--) {
      const def = registry[i];
      if (matcherFor(def).type === 'single' && matchesSingle(def, e)) {
        def.handler();
        return true;
      }
    }

    return false;
  };

  return { dispatch };
}

/**
 * Install the one global keydown listener. The AppShell calls this once on
 * mount and cleans up on unmount.
 */
export function installGlobalShortcuts(target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window): () => void {
  const dispatcher = createDispatcher();
  const onKey = (e: Event) => {
    const ke = e as KeyboardEvent;
    if (dispatcher.dispatch(ke)) ke.preventDefault();
  };
  target.addEventListener('keydown', onKey);
  return () => target.removeEventListener('keydown', onKey);
}
