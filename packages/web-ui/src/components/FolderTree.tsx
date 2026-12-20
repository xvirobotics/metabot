/* ============================================================
   FolderTree — keyboard-reachable memory folder tree (redesign §6 Tree).

   Accessibility contract (APG treeview):
   - role=tree / treeitem / group, aria-expanded on folders,
     aria-selected on the row matching the current URL, aria-level.
   - Roving tabindex: exactly one row is tabbable (focused row, else the
     active row, else the root). Tab enters the tree, arrows move inside.
   - ArrowUp/Down move across VISIBLE rows; ArrowRight opens a closed
     folder (or steps into an open one); ArrowLeft closes an open folder
     (or jumps to the parent row); Enter activates (navigate / load more);
     Home/End jump to the first/last visible row.

   Row-local state (open/docs) stays in NodeRow; the tree-level keydown
   handler reuses each row's declarative click behavior for toggle/activation,
   so commands are ready in the same commit as the row and DOM order stays the
   single source of truth for navigation.
   ============================================================ */

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ChevronRight, FileText, Star } from 'lucide-react';
import { api, type FolderTreeNode, type DocumentSummary, ApiError } from '../lib/api';
import { isHtmlContentType } from '../lib/format';
import { AsyncState, cn } from '../ui';
import styles from './FolderTree.module.css';

/** External focus request ("Open in tree" from the folder landing page). */
export interface TreeFocusRequest {
  path: string;
  nonce: number;
}

interface Props {
  activePath?: string;
  focusRequest?: TreeFocusRequest | null;
}

export const FOLDER_DOCUMENT_PAGE_SIZE = 100;

export function mergeDocumentPages(current: DocumentSummary[], incoming: DocumentSummary[]): DocumentSummary[] {
  const byId = new Map(current.map((doc) => [doc.id, doc]));
  for (const doc of incoming) byId.set(doc.id, doc);
  return [...byId.values()].sort((a, b) => a.title.localeCompare(b.title));
}

export function directActiveDocumentPath(node: FolderTreeNode, activePath: string): string | null {
  if (!activePath || activePath === node.path || node.children.some((child) => child.path === activePath)) return null;
  const slash = activePath.lastIndexOf('/');
  const parentPath = slash <= 0 ? '/' : activePath.slice(0, slash);
  return parentPath === node.path ? activePath : null;
}

function countDocs(n: FolderTreeNode): number {
  return n.document_count + n.children.reduce((sum, c) => sum + countDocs(c), 0);
}

/** Visible rows in DOM order — the single source of truth for arrow nav. */
function visibleTreeItems(root: HTMLUListElement | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>('[role="treeitem"]'));
}

/* Rows keep roving-tabindex state in context so a focus change anywhere
   re-renders the tree exactly once at the top. */
const TreeFocusContext = createContext<{ setFocused(path: string): void } | null>(null);

export function FolderTree({ activePath, focusRequest }: Props) {
  const [tree, setTree] = useState<FolderTreeNode | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const rootRef = useRef<HTMLUListElement | null>(null);
  const nav = useNavigate();
  const loc = useLocation();

  // The active memory path drives doc/folder highlighting. Derive it from the
  // URL so the tree stays in sync regardless of which view is mounted.
  const rawPath = loc.pathname.replace(/^\/memory/, '');
  const activeMemPath = activePath ?? (rawPath && rawPath !== '/' ? rawPath : '/');

  useEffect(() => {
    // Fetch once per reloadKey; api.folderTree() is TTL-memoized (30s) so
    // navigations within the memory view don't re-fetch the whole tree.
    let live = true;
    api
      .folderTree()
      .then((t) => {
        if (live) {
          setTree(t);
          setErr(null);
        }
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return; // App-level handler bounces
        if (live) setErr(e instanceof Error ? e.message : 'failed');
      });
    return () => {
      live = false;
    };
  }, [reloadKey]);

  useEffect(() => {
    // Favorites toggle refreshes star glyphs; document writes (create/delete)
    // refresh the tree itself.
    const refresh = () => setReloadKey((n) => n + 1);
    window.addEventListener('metabot-memory-favorites-changed', refresh);
    window.addEventListener('metabot-memory-tree-changed', refresh);
    return () => {
      window.removeEventListener('metabot-memory-favorites-changed', refresh);
      window.removeEventListener('metabot-memory-tree-changed', refresh);
    };
  }, []);

  // "Open in tree": make the row tabbable and focus it once rendered.
  useEffect(() => {
    if (!focusRequest?.path) return;
    setFocusedPath(focusRequest.path);
    const frame = window.requestAnimationFrame(() => {
      visibleTreeItems(rootRef.current)
        .find((el) => el.getAttribute('data-tree-path') === focusRequest.path)
        ?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusRequest?.path, focusRequest?.nonce]);

  const onPick = useMemo(
    () => (p: string) => {
      nav('/memory' + (p === '/' ? '' : p));
    },
    [nav],
  );

  const focusCtx = useMemo(() => ({ setFocused: setFocusedPath }), []);
  // The one tabbable row: focused row → active row → tree root.
  const tabbablePath = focusedPath ?? activeMemPath ?? tree?.path ?? '/';

  const handleKeyDown = (e: React.KeyboardEvent<HTMLUListElement>) => {
    const target = ((e.target as HTMLElement | null)?.closest?.('[role="treeitem"]') ?? null) as HTMLElement | null;
    const root = rootRef.current;
    if (!target || !root || !root.contains(target)) return;
    const rows = visibleTreeItems(root);
    const idx = rows.indexOf(target);
    if (idx < 0) return;

    const focusAt = (next: number) => rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus();

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        focusAt(idx + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusAt(idx - 1);
        break;
      case 'Home':
        e.preventDefault();
        focusAt(0);
        break;
      case 'End':
        e.preventDefault();
        focusAt(rows.length - 1);
        break;
      case 'ArrowRight': {
        e.preventDefault();
        if (target.dataset.canExpand === 'true') {
          if (target.dataset.expanded !== 'true') {
            target.querySelector<HTMLElement>('[data-tree-toggle="true"]')?.click();
          } else {
            focusAt(idx + 1); // open folder → first row inside it
          }
        }
        break;
      }
      case 'ArrowLeft': {
        e.preventDefault();
        if (target.dataset.canExpand === 'true' && target.dataset.expanded === 'true') {
          target.querySelector<HTMLElement>('[data-tree-toggle="true"]')?.click();
        } else {
          const parent = target.getAttribute('data-parent-path');
          if (parent) rows.find((el) => el.getAttribute('data-tree-path') === parent)?.focus();
        }
        break;
      }
      case 'Enter':
      case ' ':
        e.preventDefault();
        target.click();
        break;
      default:
        return;
    }
  };

  return (
    <div className={styles.root}>
      <div className={styles.head}>
        <span className="ds-eyebrow">Folders</span>
        {tree ? (
          <span className={cn(styles.headCount, 'tabular-nums')} title={`${countDocs(tree)} documents`}>
            {countDocs(tree)}
          </span>
        ) : null}
      </div>
      <AsyncState loading={!tree && !err} error={err} onRetry={() => setReloadKey((n) => n + 1)}>
        {tree ? (
          <TreeFocusContext.Provider value={focusCtx}>
            <ul role="tree" aria-label="Memory folders" className={styles.tree} ref={rootRef} onKeyDown={handleKeyDown}>
              <NodeRow
                node={tree}
                depth={0}
                parentPath={null}
                activePath={activeMemPath}
                reloadKey={reloadKey}
                onPick={onPick}
                tabbablePath={tabbablePath}
              />
            </ul>
          </TreeFocusContext.Provider>
        ) : null}
      </AsyncState>
    </div>
  );
}

/* Track focus for the roving tabindex (focus can arrive via mouse too). */
function useTrackFocus(path: string) {
  const ctx = useContext(TreeFocusContext);
  return () => ctx?.setFocused(path);
}

interface RowProps {
  node: FolderTreeNode;
  depth: number;
  parentPath: string | null;
  activePath: string;
  reloadKey: number;
  onPick(path: string): void;
  tabbablePath: string;
}

function NodeRow({ node, depth, parentPath, activePath, reloadKey, onPick, tabbablePath }: RowProps) {
  // Auto-expand if the active path lives inside this subtree. Default is a
  // collapsed tree: root level open, plus whichever branch is active.
  const inside = activePath === node.path || activePath.startsWith(node.path === '/' ? '/' : node.path + '/');
  const [open, setOpen] = useState(depth === 0 || inside);
  const [docs, setDocs] = useState<DocumentSummary[] | null>(null);
  const [docsErr, setDocsErr] = useState<string | null>(null);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [hasMoreDocs, setHasMoreDocs] = useState(false);
  const nextOffset = useRef(0);
  const loadedReloadKey = useRef<number | null>(null);
  const trackFocus = useTrackFocus(node.path);

  useEffect(() => {
    if (inside) setOpen(true);
  }, [inside]);

  useEffect(() => {
    if (!open || loadedReloadKey.current === reloadKey) return;
    if (node.document_count === 0) {
      setDocs([]);
      setDocsErr(null);
      setLoadingDocs(false);
      setHasMoreDocs(false);
      nextOffset.current = 0;
      loadedReloadKey.current = reloadKey;
      return;
    }
    let live = true;
    setDocs(null);
    setDocsErr(null);
    setLoadingDocs(true);
    setHasMoreDocs(false);
    nextOffset.current = 0;
    api
      .listDocumentsByFolder(node.id, FOLDER_DOCUMENT_PAGE_SIZE, 0)
      .then(({ documents }) => {
        if (!live) return;
        setDocs(mergeDocumentPages([], documents));
        nextOffset.current = documents.length;
        setHasMoreDocs(documents.length === FOLDER_DOCUMENT_PAGE_SIZE);
        loadedReloadKey.current = reloadKey;
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (live) setDocsErr(e instanceof Error ? e.message : 'failed');
      })
      .finally(() => {
        if (live) setLoadingDocs(false);
      });
    return () => {
      live = false;
    };
  }, [open, node.id, node.document_count, reloadKey]);

  const hasChildren = node.children.length > 0 || node.document_count > 0;
  const active = activePath === node.path;
  const label = depth === 0 ? '/' : node.name;
  const unloadedActiveDocument = directActiveDocumentPath(node, activePath);
  const showActivePlaceholder =
    unloadedActiveDocument !== null && !(docs ?? []).some((doc) => doc.path === unloadedActiveDocument);

  const loadMoreDocuments = () => {
    if (loadingDocs || !hasMoreDocs) return;
    setLoadingDocs(true);
    setDocsErr(null);
    const offset = nextOffset.current;
    void api
      .listDocumentsByFolder(node.id, FOLDER_DOCUMENT_PAGE_SIZE, offset)
      .then(({ documents }) => {
        setDocs((current) => mergeDocumentPages(current ?? [], documents));
        nextOffset.current = offset + documents.length;
        setHasMoreDocs(documents.length === FOLDER_DOCUMENT_PAGE_SIZE);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return;
        setDocsErr(e instanceof Error ? e.message : 'failed');
      })
      .finally(() => setLoadingDocs(false));
  };

  return (
    <li role="none">
      <div
        role="treeitem"
        aria-expanded={hasChildren ? open : undefined}
        aria-selected={active}
        aria-level={depth + 1}
        aria-label={depth === 0 ? '/ (root folder)' : undefined}
        data-tree-path={node.path}
        data-parent-path={parentPath ?? undefined}
        data-can-expand={hasChildren ? 'true' : 'false'}
        data-expanded={open ? 'true' : 'false'}
        tabIndex={tabbablePath === node.path ? 0 : -1}
        className={cn(styles.row, active && styles.rowActive)}
        style={{ '--depth': depth } as React.CSSProperties}
        title={label}
        onClick={() => onPick(node.path)}
        onFocus={trackFocus}
      >
        <span
          data-tree-toggle="true"
          className={cn(styles.chev, !hasChildren && styles.chevLeaf, open && styles.chevOpen)}
          aria-hidden="true"
          onClick={(e) => {
            // Dedicated disclosure target: mouse-only toggle, never navigates.
            // Keyboard users get the same via ArrowLeft/ArrowRight.
            e.stopPropagation();
            if (hasChildren) setOpen((o) => !o);
          }}
        >
          <ChevronRight size={12} />
        </span>
        <span className={styles.name}>{label}</span>
        {node.document_count > 0 ? (
          <span className={cn(styles.count, 'tabular-nums')}>{node.document_count}</span>
        ) : null}
      </div>
      {open && hasChildren && (
        <ul role="group" className={styles.group}>
          {node.children.map((c) => (
            <NodeRow
              key={c.id}
              node={c}
              depth={depth + 1}
              parentPath={node.path}
              activePath={activePath}
              reloadKey={reloadKey}
              onPick={onPick}
              tabbablePath={tabbablePath}
            />
          ))}
          {node.document_count > 0 && docs === null && !docsErr && loadingDocs && (
            <li role="none">
              <div className={styles.note} style={{ '--depth': depth + 1 } as React.CSSProperties}>
                loading documents…
              </div>
            </li>
          )}
          {docsErr && (
            <li role="none">
              <div className={styles.note} role="alert" style={{ '--depth': depth + 1 } as React.CSSProperties}>
                documents unavailable · {docsErr}
              </div>
            </li>
          )}
          {(docs ?? []).map((d) => (
            <DocLeaf
              key={d.id}
              doc={d}
              depth={depth + 1}
              parentPath={node.path}
              active={activePath === d.path}
              onPick={onPick}
              tabbablePath={tabbablePath}
            />
          ))}
          {showActivePlaceholder && (
            <ActionRow
              path={unloadedActiveDocument}
              depth={depth + 1}
              parentPath={node.path}
              label={unloadedActiveDocument.split('/').pop() ?? unloadedActiveDocument}
              active
              activate={() => onPick(unloadedActiveDocument)}
              tabbablePath={tabbablePath}
            />
          )}
          {hasMoreDocs && (
            <ActionRow
              path={`${node.path}#load-more`}
              depth={depth + 1}
              parentPath={node.path}
              label={loadingDocs ? 'loading more…' : 'load more…'}
              busy={loadingDocs}
              activate={loadMoreDocuments}
              tabbablePath={tabbablePath}
            />
          )}
        </ul>
      )}
    </li>
  );
}

interface DocLeafProps {
  doc: DocumentSummary;
  depth: number;
  parentPath: string;
  active: boolean;
  onPick(path: string): void;
  tabbablePath: string;
}

function DocLeaf({ doc, depth, parentPath, active, onPick, tabbablePath }: DocLeafProps) {
  const trackFocus = useTrackFocus(doc.path);
  const isHtml = isHtmlContentType(doc.content_type);

  return (
    <li role="none">
      <div
        role="treeitem"
        aria-selected={active}
        data-tree-path={doc.path}
        data-parent-path={parentPath}
        data-can-expand="false"
        tabIndex={tabbablePath === doc.path ? 0 : -1}
        className={cn(styles.row, active && styles.rowActive)}
        style={{ '--depth': depth } as React.CSSProperties}
        title={doc.title || doc.path}
        onClick={() => onPick(doc.path)}
        onFocus={trackFocus}
      >
        <span className={cn(styles.leafIcon, isHtml && styles.leafIconHtml)} aria-hidden="true">
          <FileText size={12} />
        </span>
        <span className={styles.name}>{doc.title || doc.path.split('/').pop()}</span>
        {doc.starred ? (
          <span className={styles.star} aria-label="starred">
            <Star size={10} fill="currentColor" aria-hidden="true" />
          </span>
        ) : null}
      </div>
    </li>
  );
}

interface ActionRowProps {
  path: string;
  depth: number;
  parentPath: string;
  label: string;
  active?: boolean;
  busy?: boolean;
  activate(): void;
  tabbablePath: string;
}

/** Synthetic row for the active-doc placeholder and the load-more action. */
function ActionRow({
  path,
  depth,
  parentPath,
  label,
  active = false,
  busy = false,
  activate,
  tabbablePath,
}: ActionRowProps) {
  const trackFocus = useTrackFocus(path);

  return (
    <li role="none">
      <div
        role="treeitem"
        aria-selected={active}
        aria-disabled={busy || undefined}
        data-tree-path={path}
        data-parent-path={parentPath}
        data-can-expand="false"
        tabIndex={tabbablePath === path ? 0 : -1}
        className={cn(styles.row, styles.actionRow, active && styles.rowActive)}
        style={{ '--depth': depth } as React.CSSProperties}
        title={path.startsWith('/') && !path.includes('#') ? path : label}
        onClick={() => activate()}
        onFocus={trackFocus}
      >
        <span className={styles.leafIcon} aria-hidden="true">
          <FileText size={12} />
        </span>
        <span className={styles.name}>{label}</span>
      </div>
    </li>
  );
}
