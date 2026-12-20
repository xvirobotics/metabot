/* ============================================================
   recent.ts — ⌘K "Recent" source (redesign §2.4): the last 8 entities
   opened from the command palette, persisted across sessions.
   Kept framework-free so the palette and tests share one code path.
   ============================================================ */

import type { EntityRef } from '../lib/entityref';

const RECENT_KEY = 'metabot-core:recent-entities';
export const RECENT_LIMIT = 8;

export interface RecentEntity {
  ref: EntityRef;
  label: string;
  at: number;
}

function readAll(): RecentEntity[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is RecentEntity =>
        x != null &&
        typeof x === 'object' &&
        typeof (x as RecentEntity).label === 'string' &&
        typeof (x as RecentEntity).at === 'number' &&
        (x as RecentEntity).ref != null &&
        typeof (x as RecentEntity).ref.value === 'string',
    );
  } catch {
    return [];
  }
}

export function listRecent(): RecentEntity[] {
  return readAll().sort((a, b) => b.at - a.at).slice(0, RECENT_LIMIT);
}

/** Record a selection; newest first, de-duped by ref, capped at 8. */
export function recordRecent(ref: EntityRef, label: string, at: number = Date.now()): void {
  try {
    const rest = readAll().filter((x) => !(x.ref.kind === ref.kind && x.ref.value === ref.value));
    const next = [{ ref, label, at }, ...rest].slice(0, RECENT_LIMIT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable — recent simply does not persist */
  }
}

/** Test helper: wipe the persisted list. */
export function clearRecent(): void {
  try {
    localStorage.removeItem(RECENT_KEY);
  } catch {
    /* ignore */
  }
}
