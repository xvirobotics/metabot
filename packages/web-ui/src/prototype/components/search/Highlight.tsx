import { useMemo } from 'react';
import type { ReactNode } from 'react';

/**
 * Highlight — 关键词高亮（design/search.md §3）
 * 命中片段用 accent-soft 底 + accent 字的 <mark> 标出（大小写不敏感）。
 */
export default function Highlight({ text, query }: { text: string; query: string }) {
  const parts = useMemo<ReactNode[]>(() => {
    const terms = query
      .trim()
      .split(/\s+/)
      .filter((t) => t && !t.includes(':'))
      .map((t) => t.toLowerCase());
    if (terms.length === 0) return [text];

    const nodes: ReactNode[] = [];
    let rest = text;
    let key = 0;
    while (rest.length > 0) {
      const lower = rest.toLowerCase();
      let hitIdx = -1;
      let hitLen = 0;
      for (const t of terms) {
        const i = lower.indexOf(t);
        if (i >= 0 && (hitIdx < 0 || i < hitIdx)) {
          hitIdx = i;
          hitLen = t.length;
        }
      }
      if (hitIdx < 0) {
        nodes.push(rest);
        break;
      }
      if (hitIdx > 0) nodes.push(rest.slice(0, hitIdx));
      nodes.push(
        <mark key={key++} className="rounded-sm bg-accent-soft px-0.5 text-accent">
          {rest.slice(hitIdx, hitIdx + hitLen)}
        </mark>,
      );
      rest = rest.slice(hitIdx + hitLen);
    }
    return nodes;
  }, [text, query]);

  return <>{parts}</>;
}
