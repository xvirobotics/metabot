import { Link } from 'react-router';
import { Star } from 'lucide-react';
import type { DocumentSummary } from '../lib/api';
import { contentTypeBadge, formatAbsolute, formatRelative, isHtmlContentType } from '../lib/format';
import { Badge, cn } from '../ui';
import styles from './DocRow.module.css';

interface Props {
  doc: DocumentSummary;
}

/** One document line: type badge · title · path · tags · mono timestamp. */
export function DocRow({ doc }: Props) {
  const isHtml = isHtmlContentType(doc.content_type);
  return (
    <Link to={`/memory${doc.path}`} className={styles.row}>
      <Badge tone={isHtml ? 'warning' : 'success'} className={styles.typeBadge}>
        {contentTypeBadge(doc.content_type)}
      </Badge>
      <span className={styles.main}>
        {doc.starred ? (
          <span className={styles.star} aria-label="starred">
            <Star size={11} fill="currentColor" aria-hidden="true" />
          </span>
        ) : null}
        <span className={styles.title}>{doc.title || doc.path.split('/').pop()}</span>
        <span className={cn(styles.path, 'ds-mono')}>{doc.path}</span>
      </span>
      {doc.tags.length > 0 ? (
        <span className={styles.tags}>
          {doc.tags.slice(0, 3).map((t) => (
            <Badge tone="outline" key={t}>
              #{t}
            </Badge>
          ))}
        </span>
      ) : null}
      <span className={cn(styles.ts, 'ds-mono', 'tabular-nums')} title={formatAbsolute(doc.updated_at)}>
        {formatRelative(doc.updated_at)}
      </span>
    </Link>
  );
}
