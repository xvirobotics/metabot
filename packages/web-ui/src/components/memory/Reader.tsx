/* ============================================================
   Reader — the document page (redesign §5.2): title block (title /
   author / mono timestamps / type badge / tags / collaborator chips),
   right-aligned action bar (ReaderToolbar), TOC (H2/H3 anchors — sticky
   rail on desktop, top disclosure ≤1024px), then the body: markdown in
   the serif reading column, or the sandboxed HTML iframe (behavior
   unchanged, chrome from lib/render-html).
   ============================================================ */

import { useMemo } from 'react';
import type { DocumentFull, DocumentSummary } from '../../lib/api';
import { contentTypeBadge, formatAbsolute, isHtmlContentType } from '../../lib/format';
import { HtmlDocFrame } from '../../lib/render-html';
import { CollaboratorChips } from '../CollaboratorChips';
import { Badge, cn } from '../../ui';
import { DocToc, DocTocDetails, extractToc } from './DocToc';
import { MarkdownBody } from './MarkdownBody';
import { ReaderToolbar } from './ReaderToolbar';
import styles from './Reader.module.css';

interface Props {
  doc: DocumentFull;
  onStarChange(doc: DocumentSummary): void;
}

export function Reader({ doc, onStarChange }: Props) {
  const isHtml = isHtmlContentType(doc.content_type);
  const source = doc.content || '';
  const toc = useMemo(() => (isHtml ? [] : extractToc(source)), [source, isHtml]);

  return (
    <div className={cn(styles.grid, toc.length > 0 && !isHtml && styles.gridWithToc)}>
      <article className={styles.article}>
        <header className={styles.head}>
          <div className={styles.titleRow}>
            <h1 className={styles.title}>{doc.title || doc.path}</h1>
            <ReaderToolbar doc={doc} onDocChange={onStarChange} />
          </div>
          <div className={styles.meta}>
            <span className={styles.author}>{doc.created_by || 'unknown'}</span>
            <span className={cn(styles.stamp, 'ds-mono')}>updated {formatAbsolute(doc.updated_at)}</span>
            {doc.starred_at ? (
              <span className={cn(styles.stamp, 'ds-mono')}>starred {formatAbsolute(doc.starred_at)}</span>
            ) : null}
            <Badge tone={isHtml ? 'warning' : 'success'}>{contentTypeBadge(doc.content_type)}</Badge>
            {doc.tags.map((t) => (
              <Badge key={t} tone="outline">
                #{t}
              </Badge>
            ))}
          </div>
          <CollaboratorChips collaborators={doc.collaborators} />
        </header>
        {!isHtml && toc.length > 0 ? <DocTocDetails items={toc} /> : null}
        {isHtml ? (
          <div className={styles.frameWrap}>
            <HtmlDocFrame content={source} title={doc.title || doc.path} />
          </div>
        ) : (
          <MarkdownBody source={source} toc={toc} />
        )}
      </article>
      {!isHtml && toc.length > 0 ? <DocToc items={toc} /> : null}
    </div>
  );
}
