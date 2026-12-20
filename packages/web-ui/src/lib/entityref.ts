/* ============================================================
   entityref.ts — unified entity references (redesign §4.3).

   One string format for the four first-class entities, shared by the
   ⌘K palette, the /search page, and (soon) chat @-mentions — one
   parser, one resolver, no per-feature forks:

     memory:<path>   e.g. memory:/notes/roadmap  (path keeps its '/'s)
     skill:<name>    e.g. skill:pdf
     t5t:<slug>      e.g. t5t:web-redesign
     agent:<bot>     e.g. agent:metabot-core

   Rendering lives in src/command/EntityRefChip.tsx (chip + icon + link).
   ============================================================ */

export type EntityKind = 'memory' | 'skill' | 't5t' | 'agent';

export interface EntityRef {
  kind: EntityKind;
  /** Kind-specific identifier: path / name / slug / bot name. Never empty. */
  value: string;
}

const KINDS: readonly EntityKind[] = ['memory', 'skill', 't5t', 'agent'];

/**
 * Parse 'kind:value' into an EntityRef. Returns null for missing/unknown
 * kinds and empty values. The value is everything after the FIRST ':' so
 * memory paths with colons survive intact.
 */
export function parseEntityRef(raw: string): EntityRef | null {
  const trimmed = raw.trim();
  const sep = trimmed.indexOf(':');
  if (sep <= 0) return null;
  const kind = trimmed.slice(0, sep).toLowerCase();
  const value = trimmed.slice(sep + 1).trim();
  if (!value || !(KINDS as readonly string[]).includes(kind)) return null;
  return { kind: kind as EntityKind, value };
}

/** Inverse of parseEntityRef — parse(format(ref)) round-trips. */
export function formatEntityRef(ref: EntityRef): string {
  return `${ref.kind}:${ref.value}`;
}

/**
 * Route for a ref, following the existing per-route conventions:
 * memory → /memory<path> · skill → /skills/:name · t5t → /t5t/:slug ·
 * agent → /chat?agent=<bot> (the chat route opens/creates the agent DM;
 * there is no agent detail route yet — see routes/search.tsx precedent).
 */
export function resolveRoute(ref: EntityRef): string {
  switch (ref.kind) {
    case 'memory': {
      const path = ref.value.startsWith('/') ? ref.value : `/${ref.value}`;
      return `/memory${path}`;
    }
    case 'skill':
      return `/skills/${encodeURIComponent(ref.value)}`;
    case 't5t':
      return `/t5t/${encodeURIComponent(ref.value)}`;
    case 'agent':
      return `/chat?agent=${encodeURIComponent(ref.value)}`;
  }
}

/** Short display label for a ref (memory shows the full path). */
export function entityLabel(ref: EntityRef): string {
  return ref.value;
}
