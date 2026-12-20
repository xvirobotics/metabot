/* ============================================================
   DocToc — table of contents for markdown documents (redesign §5.2).

   extractToc() derives H2/H3 entries from the markdown SOURCE (fenced
   code blocks skipped); MarkdownBody then stamps the same slugs as ids
   onto the rendered headings, in document order — the two stay in sync
   because both walk the same ordered list.
   ============================================================ */

import { ListTree } from 'lucide-react';
import { cn } from '../../ui';
import styles from './DocToc.module.css';

export interface TocItem {
  level: 2 | 3;
  text: string;
  slug: string;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Strip the inline markdown marks that survive into visible heading text. */
function plainHeadingText(raw: string): string {
  return raw
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') // [text](url) → text
    .replace(/[*_`~]/g, '')
    .trim();
}

export function extractToc(markdown: string): TocItem[] {
  const items: TocItem[] = [];
  const used = new Map<string, number>();
  let inFence = false;

  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const level = match[1].length as 2 | 3;
    const text = plainHeadingText(match[2]);
    if (!text) continue;
    const base = slugify(text) || `section-${items.length + 1}`;
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    items.push({ level, text, slug: seen === 0 ? base : `${base}-${seen}` });
  }
  return items;
}

function scrollTo(slug: string) {
  const el = document.getElementById(slug);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  // Keep the hash shareable without adding history entries per click.
  history.replaceState(null, '', `#${slug}`);
}

function TocList({ items }: { items: TocItem[] }) {
  return (
    <ul className={styles.list}>
      {items.map((item) => (
        <li key={item.slug}>
          <a
            href={`#${item.slug}`}
            className={cn(styles.link, item.level === 3 && styles.linkNested)}
            onClick={(e) => {
              e.preventDefault();
              scrollTo(item.slug);
            }}
          >
            {item.text}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Desktop: sticky rail on the right of the reading column (hidden ≤1024px). */
export function DocToc({ items }: { items: TocItem[] }) {
  if (items.length === 0) return null;
  return (
    <nav className={styles.rail} aria-label="On this page">
      <div className={cn(styles.label, 'ds-eyebrow')}>On this page</div>
      <TocList items={items} />
    </nav>
  );
}

/** ≤1024px: collapsible disclosure at the top of the article (hidden wider). */
export function DocTocDetails({ items }: { items: TocItem[] }) {
  if (items.length === 0) return null;
  return (
    <details className={styles.details}>
      <summary className={styles.summary}>
        <ListTree size={13} aria-hidden="true" />
        On this page ({items.length})
      </summary>
      <TocList items={items} />
    </details>
  );
}
