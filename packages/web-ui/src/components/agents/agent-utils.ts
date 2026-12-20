/* ============================================================
   agent-utils.ts — owner grouping for /agents (redesign §5.6).
   Pure helpers kept separate from the view for unit tests.
   ============================================================ */

import type { AgentSummary } from '../../lib/api';

export interface OwnerGroup {
  owner: string;
  agents: AgentSummary[];
}

/** Chat route contract preserved from the legacy page: open/start the
    agent DM via the query param the chat route already consumes. */
export const agentChatHref = (botName: string): string =>
  `/chat?agent=${encodeURIComponent(botName)}`;

/** Unified entity reference (lib/entityref.ts) — copied for chat @-mentions. */
export const agentRef = (botName: string): string => `agent:${botName}`;

/**
 * Bucket agents by owner identity. Legacy rows with no ownerName stay
 * visible under "(unknown owner)" instead of falling back to host/IP.
 */
export function bucketByOwner(agents: readonly AgentSummary[]): OwnerGroup[] {
  const byOwner = new Map<string, AgentSummary[]>();
  for (const a of agents) {
    const key = a.ownerName || '(unknown owner)';
    const arr = byOwner.get(key);
    if (arr) arr.push(a);
    else byOwner.set(key, [a]);
  }
  const groups: OwnerGroup[] = [];
  for (const [owner, list] of byOwner) {
    list.sort((x, y) => x.botName.localeCompare(y.botName));
    groups.push({ owner, agents: list });
  }
  groups.sort((a, b) => a.owner.localeCompare(b.owner));
  return groups;
}

/** Pick the group shown in the table: ?owner= param when it exists,
    otherwise the first group (legacy page semantics). */
export function selectGroup(groups: readonly OwnerGroup[], wantedOwner: string | null): OwnerGroup | null {
  if (wantedOwner) {
    const found = groups.find((g) => g.owner === wantedOwner);
    if (found) return found;
  }
  return groups[0] ?? null;
}
