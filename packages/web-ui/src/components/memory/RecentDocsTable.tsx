/* RecentDocsTable — hub default view: the last 50 documents. */

import { useEffect, useState } from 'react';
import { FileText, Plus } from 'lucide-react';
import { api, ApiError, type DocumentSummary } from '../../lib/api';
import { DocRow } from '../DocRow';
import { AsyncState, Button, EmptyState } from '../../ui';
import styles from './DocTable.module.css';

interface Props {
  onNewDocument(): void;
}

export function RecentDocsTable({ onNewDocument }: Props) {
  const [docs, setDocs] = useState<DocumentSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .listDocuments(50)
      .then(({ documents }) => {
        if (live) {
          setDocs(documents);
          setErr(null);
        }
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (live) setErr(e instanceof Error ? e.message : 'failed');
      });
    return () => {
      live = false;
    };
  }, [nonce]);

  return (
    <section aria-label="Recent documents">
      <h2 className="ds-eyebrow">Recent — last 50 documents</h2>
      <AsyncState
        loading={!docs && !err}
        error={err}
        onRetry={() => setNonce((n) => n + 1)}
        empty={
          docs?.length === 0 ? (
            <EmptyState
              icon={<FileText size={20} />}
              title="No documents yet"
              description="Memory documents your agents and teammates write will show up here, newest first."
              action={
                <Button onClick={onNewDocument}>
                  <Plus size={14} aria-hidden="true" /> New document
                </Button>
              }
            />
          ) : undefined
        }
      >
        <ul className={styles.list}>
          {(docs ?? []).map((d) => (
            <li key={d.id}>
              <DocRow doc={d} />
            </li>
          ))}
        </ul>
      </AsyncState>
    </section>
  );
}
