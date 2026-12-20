/* ============================================================
   skill-utils.ts — skills partition shared logic (redesign §5.5):
   the real install command (`metabot skills install <name>`,
   confirmed against `./bin/metabot skills --help`), the references
   endpoint fetcher (GET /api/skills/:name/references — intentionally
   NOT added to lib/api.ts, which this milestone must not modify),
   and pure table sort/filter helpers kept separate for unit tests.
   ============================================================ */

import { ApiError, type SkillSummary } from '../../lib/api';

/** Verified against `./bin/metabot skills --help` (worktree ./bin/metabot):
    `metabot skills install <name> [--to <dir>]` downloads the full bundle.
    The retired `mh install` from the old UI must not reappear here. */
export const SKILL_INSTALL_COMMAND = (name: string): string => `metabot skills install ${name}`;

/** Publish command for the list-page empty state action. */
export const SKILL_PUBLISH_COMMAND_HINT = 'metabot skills publish <name> --from <dir>';

// ---- GET /api/skills/:name/references (not wrapped in lib/api.ts) ----
// Wire shape mirrors packages/server/src/skills/skill-routes.ts
// getSkillReferences: { name, version, files: [{ path, content, encoding? }] }.
// `encoding: 'base64'` marks binary payloads (packages/skill-hub bundle format).

export interface SkillReferenceFile {
  path: string;
  content: string;
  encoding?: 'base64';
}

export interface SkillReferencesResponse {
  name: string;
  version: number;
  files: SkillReferenceFile[];
}

/**
 * Thrown when the skill exists but has no reference bundle (server answers
 * 404 no_references) — callers treat this as "hide the section", not an error.
 */
export class NoReferencesError extends Error {
  constructor() {
    super('no_references');
    this.name = 'NoReferencesError';
  }
}

/**
 * Minimal standalone GET mirroring lib/api.ts request() semantics (cookie
 * auth, ApiError on failure). Lives here because this milestone is not
 * allowed to extend lib/api.ts.
 */
export async function fetchSkillReferences(name: string): Promise<SkillReferencesResponse> {
  const res = await fetch(`/api/skills/${encodeURIComponent(name)}/references`, {
    headers: { Accept: 'application/json' },
    credentials: 'include',
  });
  const text = await res.text();
  let body: unknown = undefined;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (!res.ok) {
    const code =
      body && typeof body === 'object' && 'error' in body
        ? String((body as { error: unknown }).error)
        : res.statusText || 'request_failed';
    if (res.status === 404 && code === 'no_references') throw new NoReferencesError();
    throw new ApiError(res.status, code);
  }
  return body as SkillReferencesResponse;
}

// ---- list table: sort / filter (pure, unit-tested) ----

export type SkillSortKey = 'name' | 'usage' | 'recent';
export type SortDirection = 'asc' | 'desc';

export function defaultDirection(key: SkillSortKey): SortDirection {
  return key === 'name' ? 'asc' : 'desc';
}

function timeOrNull(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Stable sort; skills missing the sort value always sink to the bottom. */
export function sortSkills(
  skills: readonly SkillSummary[],
  key: SkillSortKey,
  direction: SortDirection,
): SkillSummary[] {
  const sign = direction === 'asc' ? 1 : -1;
  const byName = (a: SkillSummary, b: SkillSummary) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  return [...skills].sort((a, b) => {
    if (key === 'name') return byName(a, b) * sign;
    const av = key === 'usage' ? (a.usageCount ?? null) : timeOrNull(a.lastUsedAt);
    const bv = key === 'usage' ? (b.usageCount ?? null) : timeOrNull(b.lastUsedAt);
    // Missing values sink regardless of sort direction — the sink rule must
    // not be multiplied by the direction sign.
    if (av === null && bv === null) return byName(a, b);
    if (av === null) return 1;
    if (bv === null) return -1;
    if (av === bv) return byName(a, b);
    return (av < bv ? -1 : 1) * sign;
  });
}

export function allTags(skills: readonly SkillSummary[]): string[] {
  const set = new Set<string>();
  for (const s of skills) for (const t of s.tags) set.add(t);
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** Text matches name or description (case-insensitive); tag matches exactly. */
export function filterSkills(
  skills: readonly SkillSummary[],
  text: string,
  tag: string | null,
): SkillSummary[] {
  const needle = text.trim().toLowerCase();
  return skills.filter((s) => {
    if (tag && !s.tags.includes(tag)) return false;
    if (!needle) return true;
    return (
      s.name.toLowerCase().includes(needle) ||
      (s.description ?? '').toLowerCase().includes(needle)
    );
  });
}
