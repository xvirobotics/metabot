/* Client-side mirror of the server owner-auth rules
   (packages/server/src/t5t/owner-auth.ts). Used only to decide which write
   affordances to render — the server remains the real gate, and every write
   path still handles a 403 (the UI copy for that case lives in
   lib/t5t-api.ts `t5tError`). */

import { useEffect, useState } from 'react';
import { api, type ProjectSummary, type WhoamiResponse } from '../../lib/api';

export type T5tAccessProject = Pick<ProjectSummary, 'leaderEmail' | 'allowedUsers'>;

let whoamiPromise: Promise<WhoamiResponse> | null = null;

/** Shared whoami read — the board and project pages both need identity to
    gate write affordances, so fetch once per session. */
export function getWhoami(): Promise<WhoamiResponse> {
  if (!whoamiPromise) {
    whoamiPromise = api.whoami().catch((e) => {
      whoamiPromise = null; // do not cache failures
      throw e;
    });
  }
  return whoamiPromise;
}

/** whoami for the current viewer, or null while loading / when unavailable. */
export function useWhoami(): WhoamiResponse | null {
  const [me, setMe] = useState<WhoamiResponse | null>(null);
  useEffect(() => {
    let live = true;
    getWhoami()
      .then((w) => {
        if (live) setMe(w);
      })
      .catch(() => {
        /* identity unavailable — UI stays read-only */
      });
    return () => {
      live = false;
    };
  }, []);
  return me;
}

function emailOf(me: WhoamiResponse | null): string {
  return (me?.botName ?? '').trim().toLowerCase();
}

/**
 * Can the viewer write to this project? Mirrors requireOwner: admin always;
 * leader match; allowedUsers member. A project with neither leader nor
 * allowed users is read-only for everyone — including the historical author.
 */
export function canWriteProject(project: T5tAccessProject, me: WhoamiResponse | null): boolean {
  if (!me) return false;
  if (me.role === 'admin') return true;
  const caller = emailOf(me);
  if (!caller) return false;
  const leader = (project.leaderEmail || '').trim().toLowerCase();
  if (leader && caller === leader) return true;
  return (project.allowedUsers || []).some((u) => (u || '').trim().toLowerCase() === caller);
}

/** Only the leader (or an admin) manages the collaborator ACL. */
export function canManageProject(project: Pick<ProjectSummary, 'leaderEmail'>, me: WhoamiResponse | null): boolean {
  if (!me) return false;
  if (me.role === 'admin') return true;
  const leader = (project.leaderEmail || '').trim().toLowerCase();
  return Boolean(leader) && emailOf(me) === leader;
}
