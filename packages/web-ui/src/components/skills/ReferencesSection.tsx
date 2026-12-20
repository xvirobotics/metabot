/* ============================================================
   ReferencesSection — /skills/:name reference bundle browser (§5.5).
   Fetches GET /api/skills/:name/references lazily; hidden entirely
   when the skill has no bundle (404 no_references is not an error).
   ============================================================ */

import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { ApiError } from '../../lib/api';
import { Button, Skeleton } from '../../ui';
import {
  NoReferencesError,
  fetchSkillReferences,
  type SkillReferencesResponse,
} from './skill-utils';
import styles from './ReferencesSection.module.css';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'hidden' }
  | { kind: 'error'; error: Error }
  | { kind: 'ready'; data: SkillReferencesResponse };

function formatBytes(content: string): string {
  const bytes = new Blob([content]).size;
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function ReferenceFile({
  path,
  content,
  encoding,
  open,
  onToggle,
}: {
  path: string;
  content: string;
  encoding?: 'base64';
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <li className={styles.file}>
      <button
        type="button"
        className={styles.fileHead}
        aria-expanded={open}
        onClick={onToggle}
      >
        <ChevronRight
          size={14}
          aria-hidden
          className={open ? styles.chevronOpen : styles.chevron}
        />
        <span className={styles.filePath}>{path}</span>
        <span className={styles.fileSize}>{formatBytes(content)}</span>
      </button>
      {open ? (
        encoding === 'base64' ? (
          <p className={styles.binaryNote}>
            Binary file — contents are stored base64-encoded and are not previewed here. Install
            the skill to use it.
          </p>
        ) : (
          <pre className={styles.fileBody}>{content}</pre>
        )
      ) : null}
    </li>
  );
}

export function ReferencesSection({ name, version }: { name: string; version?: number }) {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [reloadKey, setReloadKey] = useState(0);
  const [openPaths, setOpenPaths] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    let live = true;
    setState({ kind: 'loading' });
    fetchSkillReferences(name)
      .then((data) => {
        if (live) setState({ kind: 'ready', data });
      })
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof NoReferencesError) setState({ kind: 'hidden' });
        else if (e instanceof ApiError && e.status === 401) return; // api.ts bounces to sign-in
        else setState({ kind: 'error', error: e instanceof Error ? e : new Error(String(e)) });
      });
    return () => {
      live = false;
    };
  }, [name, reloadKey]);

  const toggle = useCallback((path: string) => {
    setOpenPaths((cur) => {
      const next = new Set(cur);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  if (state.kind === 'hidden') return null;

  return (
    <section className={styles.section} aria-label="References">
      <h2 className={styles.sectionTitle}>
        References
        {state.kind === 'ready' ? (
          <span className={styles.count}>
            {state.data.files.length} file{state.data.files.length === 1 ? '' : 's'}
            {version !== undefined ? ` · v${version}` : ''}
          </span>
        ) : null}
      </h2>

      {state.kind === 'loading' ? <Skeleton lines={3} /> : null}

      {state.kind === 'error' ? (
        <div className={styles.error} role="alert">
          <p className={styles.errorWhat}>{state.error.message}</p>
          <p className={styles.errorText}>
            The reference bundle could not be loaded; the rest of the skill detail is unaffected.
          </p>
          <p className={styles.errorText}>Check your connection, then try again.</p>
          <Button variant="secondary" size="sm" onClick={() => setReloadKey((k) => k + 1)}>
            Retry
          </Button>
        </div>
      ) : null}

      {state.kind === 'ready' ? (
        <ul className={styles.fileList}>
          {state.data.files.map((f) => (
            <ReferenceFile
              key={f.path}
              path={f.path}
              content={f.content}
              encoding={f.encoding}
              open={openPaths.has(f.path)}
              onToggle={() => toggle(f.path)}
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}
