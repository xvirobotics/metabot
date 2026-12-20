export interface CanonicalPerson {
  key: string;
  displayName: string;
  email: string | null;
  aliases: string[];
}

/**
 * Personal Edition keeps no hardcoded employee directory.
 * Override or map identities locally as needed.
 */
const KNOWN_PEOPLE: CanonicalPerson[] = [];

const ALIAS_LOOKUP = new Map<string, CanonicalPerson>();
for (const p of KNOWN_PEOPLE) {
  ALIAS_LOOKUP.set(p.key.toLowerCase(), p);
  ALIAS_LOOKUP.set(p.displayName.toLowerCase(), p);
  if (p.email) ALIAS_LOOKUP.set(p.email.toLowerCase(), p);
  for (const a of p.aliases) {
    ALIAS_LOOKUP.set(a.toLowerCase(), p);
  }
}

export function resolveCanonicalPerson(raw: string | null | undefined): {
  key: string;
  displayName: string;
  email: string | null;
} | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  const direct = ALIAS_LOOKUP.get(lower);
  if (direct) return { key: direct.key, displayName: direct.displayName, email: direct.email };

  const local = lower.includes('@') ? lower.split('@')[0] : lower;
  const byLocal = ALIAS_LOOKUP.get(local);
  if (byLocal) return { key: byLocal.key, displayName: byLocal.displayName, email: byLocal.email };

  return {
    key: local,
    displayName: trimmed.includes('@') ? trimmed.split('@')[0] : trimmed,
    email: trimmed.includes('@') ? trimmed : null,
  };
}

export function samePerson(a: string | null | undefined, b: string | null | undefined): boolean {
  const pa = resolveCanonicalPerson(a);
  const pb = resolveCanonicalPerson(b);
  if (!pa || !pb) return false;
  return pa.key === pb.key;
}
