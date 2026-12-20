import { useSyncExternalStore } from 'react';

/* ============================================================
   unread.ts — tiny global unread-count store (redesign §4.1:
   the chat unread badge is lifted out of chat and into the shell
   sidebar; the sidebar must not own chat polling).

   Contract for producers (B2 / chat lives elsewhere):
     import { setUnread } from '../lib/unread';
     setUnread('chat', totalUnread);   // absolute count, not a delta
   Call it whenever fresh conversation data lands (poll / SSE), and
   with 0 when everything is read. The store never fetches by itself.

   Consumers (shell sidebar):
     const count = useUnread('chat'); // 0 when nobody published yet
   ============================================================ */

const counts = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;

/** Publish an absolute unread count; negative values clamp to 0. */
export function setUnread(key: string, count: number): void {
  const next = Math.max(0, Math.floor(count));
  if (counts.get(key) === next) return;
  if (next === 0) counts.delete(key);
  else counts.set(key, next);
  version += 1;
  for (const listener of listeners) listener();
}

export function getUnread(key: string): number {
  return counts.get(key) ?? 0;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Current unread count for a key; 0 until any producer publishes. */
export function useUnread(key: string): number {
  useSyncExternalStore(subscribe, () => version);
  return getUnread(key);
}

/** Test-only: reset all counts so suites stay isolated. */
export function clearUnreadStore(): void {
  counts.clear();
  version += 1;
  for (const listener of listeners) listener();
}
