/* ============================================================
   MarkdownBody — long-form markdown rendering (marked + DOMPurify,
   unchanged) with the serif reading face (§5.2 / appendix C.1 default:
   --font-serif, reader line-height, 680px centered column).

   Stamps TOC slugs as heading ids in document order so DocToc anchors
   resolve (the extractor and the DOM both walk the same ordered list).
   ============================================================ */

import { useEffect, useMemo, useRef } from 'react';
import { renderMarkdown } from '../../lib/render-markdown';
import type { TocItem } from './DocToc';
import styles from './MarkdownBody.module.css';

interface Props {
  source: string;
  toc: TocItem[];
}

export function MarkdownBody({ source, toc }: Props) {
  const ref = useRef<HTMLDivElement | null>(null);
  const html = useMemo(() => renderMarkdown(source), [source]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const headings = el.querySelectorAll('h2, h3');
    headings.forEach((heading, i) => {
      const item = toc[i];
      if (item) heading.id = item.slug;
    });
  }, [html, toc]);

  return <div ref={ref} className={styles.body} dangerouslySetInnerHTML={{ __html: html }} />;
}
