/* FavoritesView — hub view ?view=favorites: starred documents. */

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Star } from 'lucide-react';
import { api, ApiError, type DocumentSummary } from '../../lib/api';
import { DocRow } from '../DocRow';
import { AsyncState, Button, EmptyState } from '../../ui';
import styles from './DocTable.module.css';

export function FavoritesView() {
  const nav = useNavigate();
  const [docs, setDocs] = useState<DocumentSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .listFavoriteDocuments(200)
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
    <section aria-label="Favorite documents">
      <h2 className="ds-eyebrow">
        Favorites — {docs ? `${docs.length} starred` : 'starred documents'}
      </h2>
      <AsyncState
        loading={!docs && !err}
        error={err}
        onRetry={() => setNonce((n) => n + 1)}
        empty={
          docs?.length === 0 ? (
            <EmptyState
              icon={<Star size={20} />}
              title="No starred documents"
              description="Star the documents you reach for often — from the reader's action bar — and they'll be listed here."
              action={
                <Button variant="secondary" onClick={() => nav('/memory')}>
                  Browse recent documents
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
