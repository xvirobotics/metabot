import { useMemo } from 'react';
import type { T5TEntry } from '../../lib/api';
import { Badge } from '../../ui';
import styles from './T5TTimeline.module.css';

// metabot-core entries carry only `retracts` (the entryId this one supersedes).
// There is no inverse `retracted_by`, so derive the retracted set: an entry is
// retracted iff some other entry's `retracts` points at its entryId.
export function T5TTimeline({ entries }: { entries: T5TEntry[] }) {
  const retractedBy = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) {
      if (e.retracts) map.set(e.retracts, e.entryId);
    }
    return map;
  }, [entries]);

  if (entries.length === 0) return null;
  return (
    <ol className={styles.timeline}>
      {entries.map((e) => {
        const supersededBy = retractedBy.get(e.entryId);
        const retracted = Boolean(supersededBy);
        return (
          <li
            key={e.docId || e.entryId}
            className={styles.entry}
            data-retracted={retracted ? '' : undefined}
            aria-label={`T5T ${e.date} ${e.author}`}
          >
            <div className={styles.head}>
              <span className={styles.who}>
                <span className={`${styles.date} ds-mono`}>{e.date}</span>
                <span className={styles.author}>{e.author}</span>
              </span>
              {retracted && <Badge tone="default">retracted → {supersededBy}</Badge>}
              {e.retracts && <Badge tone="warning">retracts ← {e.retracts}</Badge>}
            </div>
            <ol className={styles.items}>
              {e.items.map((it, i) => (
                <li key={i} className={styles.item}>
                  <span className={`${styles.n} ds-mono`}>{i + 1}.</span>
                  <span className={styles.itemText}>{it}</span>
                </li>
              ))}
            </ol>
            <div className={`${styles.docid} ds-mono`}>{e.entryId}</div>
          </li>
        );
      })}
    </ol>
  );
}
