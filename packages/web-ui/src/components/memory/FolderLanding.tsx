/* ============================================================
   FolderLanding — the folder path page, no longer a dead end
   (redesign §5.2): child folders + this folder's documents (sortable,
   updated-desc default) + "Open in tree" focus jump + "New document"
   scoped to this folder.
   ============================================================ */

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ArrowDown, ArrowUp, Folder, ListTree, Plus } from 'lucide-react';
import { api, ApiError, type DocumentSummary, type FolderTreeNode } from '../../lib/api';
import { DocRow } from '../DocRow';
import { Button, EmptyState, cn } from '../../ui';
import styles from './FolderLanding.module.css';
import tableStyles from './DocTable.module.css';

interface Props {
  folderPath: string;
  folderId: string;
  docs: DocumentSummary[];
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreError: string | null;
  onLoadMore(): void;
  onOpenInTree(): void;
  onNewDocument(): void;
}

function findNodeByPath(node: FolderTreeNode, path: string): FolderTreeNode | null {
  if (node.path === path) return node;
  for (const child of node.children) {
    const found = findNodeByPath(child, path);
    if (found) return found;
  }
  return null;
}

export function FolderLanding({
  folderPath,
  folderId,
  docs,
  hasMore,
  loadingMore,
  loadMoreError,
  onLoadMore,
  onOpenInTree,
  onNewDocument,
}: Props) {
  const [tree, setTree] = useState<FolderTreeNode | null>(null);
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  useEffect(() => {
    let live = true;
    api
      .folderTree()
      .then((t) => {
        if (live) setTree(t);
      })
      .catch((e) => {
        // Subfolder list is supplementary — the document table still works.
        if (e instanceof ApiError && e.status === 401) return;
      });
    return () => {
      live = false;
    };
  }, [folderId]);

  const children = useMemo(() => (tree ? findNodeByPath(tree, folderPath)?.children ?? [] : []), [tree, folderPath]);

  const sorted = useMemo(() => {
    const dir = sortDir === 'desc' ? -1 : 1;
    return [...docs].sort((a, b) => dir * a.updated_at.localeCompare(b.updated_at));
  }, [docs, sortDir]);

  const name = folderPath === '/' ? '/' : folderPath.split('/').pop();

  return (
    <section aria-label={`Folder ${folderPath}`} className={styles.root}>
      <header className={styles.head}>
        <div className={styles.headMain}>
          <h1 className={styles.title}>{name}</h1>
          <div className={cn(styles.meta, 'ds-mono')}>
            <span>{folderPath}</span>
            <span>
              {docs.length} document{docs.length === 1 ? '' : 's'}
              {children.length > 0 ? ` · ${children.length} folder${children.length === 1 ? '' : 's'}` : ''}
            </span>
          </div>
        </div>
        <div className={styles.actions}>
          <Button variant="ghost" onClick={onOpenInTree} title="Focus this folder in the tree">
            <ListTree size={14} aria-hidden="true" /> Open in tree
          </Button>
          <Button variant="secondary" onClick={onNewDocument}>
            <Plus size={14} aria-hidden="true" /> New document
          </Button>
        </div>
      </header>

      {children.length > 0 ? (
        <nav aria-label="Subfolders" className={styles.subfolders}>
          {children.map((c) => (
            <Link key={c.id} to={`/memory${c.path}`} className={styles.subfolder}>
              <Folder size={13} aria-hidden="true" />
              <span>{c.name}</span>
              {c.document_count > 0 ? (
                <span className={cn(styles.subfolderCount, 'tabular-nums')}>{c.document_count}</span>
              ) : null}
            </Link>
          ))}
        </nav>
      ) : null}

      <div className={tableStyles.headRow}>
        <h2 className="ds-eyebrow">Documents in this folder</h2>
        {docs.length > 1 ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
            title={sortDir === 'desc' ? 'Newest first — switch to oldest first' : 'Oldest first — switch to newest first'}
          >
            {sortDir === 'desc' ? (
              <ArrowDown size={13} aria-hidden="true" />
            ) : (
              <ArrowUp size={13} aria-hidden="true" />
            )}
            updated {sortDir === 'desc' ? 'newest' : 'oldest'}
          </Button>
        ) : null}
      </div>
      {docs.length === 0 ? (
        <EmptyState
          icon={<Folder size={20} />}
          title="This folder is empty"
          description="Documents created in this folder will show up here."
          action={
            <Button variant="secondary" onClick={onNewDocument}>
              <Plus size={14} aria-hidden="true" /> New document
            </Button>
          }
        />
      ) : (
        <ul className={tableStyles.list}>
          {sorted.map((d) => (
            <li key={d.id}>
              <DocRow doc={d} />
            </li>
          ))}
        </ul>
      )}
      {hasMore || loadMoreError ? (
        <div className={tableStyles.moreRow}>
          {loadMoreError ? <span role="alert">More documents unavailable · {loadMoreError}</span> : null}
          {hasMore ? (
            <Button variant="secondary" size="sm" onClick={onLoadMore} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : 'Load more documents'}
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
