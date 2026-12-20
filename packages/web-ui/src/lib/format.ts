export function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return iso;
  const diff = Date.now() - then;
  const min = 60_000;
  const hour = 60 * min;
  const day = 24 * hour;
  if (diff < min) return 'just now';
  if (diff < hour) return `${Math.floor(diff / min)}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  if (diff < 30 * day) return `${Math.floor(diff / day)}d ago`;
  return new Date(iso).toISOString().slice(0, 10);
}

export function formatAbsolute(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 19) + 'Z';
}

/** Normalize a stored content_type to its bare MIME (drop `; charset=…`, case). */
function bareMime(ct: string | null | undefined): string {
  return (ct || '').split(';')[0].trim().toLowerCase();
}

/**
 * True when a document should be treated as HTML. Tolerates charset suffixes
 * (`text/html; charset=utf-8`) and casing so HTML docs reliably get the HTML
 * renderer + full-width reader layout instead of falling through to markdown.
 */
export function isHtmlContentType(ct: string | null | undefined): boolean {
  return bareMime(ct) === 'text/html';
}

export function contentTypeBadge(ct: string): string {
  if (isHtmlContentType(ct)) return 'HTML';
  if (bareMime(ct) === 'text/markdown') return 'MD';
  return ct;
}
