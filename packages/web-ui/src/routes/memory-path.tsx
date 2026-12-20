/* ============================================================
   MemoryPath — the reader at /memory/* (redesign §5.2):
   - /memory/<doc path>  → Reader (title block + action bar + TOC + body)
   - /memory/<folder>    → FolderLanding (child folders + documents,
                           "Open in tree", "New document") — no dead end
   - /memory (root, if mounted without an exact hub route) → root folder
   Favorites live in the hub (?view=favorites); this route is the reader.
   ============================================================ */

import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { api, ApiError, type DocumentFull, type DocumentSummary } from '../lib/api';
import { AsyncState } from '../ui';
import { MemoryLayout, type TreeFocusRequest } from '../components/memory/MemoryLayout';
import { Reader } from '../components/memory/Reader';
import { FolderLanding } from '../components/memory/FolderLanding';
import { NewDocumentDialog } from '../components/memory/NewDocumentDialog';

const FOLDER_DOCUMENT_PAGE_SIZE = 100;

type View =
  | { kind: 'loading' }
  | { kind: 'doc'; doc: DocumentFull }
  | { kind: 'folder'; folderPath: string; folderId: string; docs: DocumentSummary[]; hasMore: boolean }
  | { kind: 'error'; msg: string };

export function MemoryPath() {
  const loc = useLocation();
  // /memory/foo/bar → path '/foo/bar' ; /memory → '/'
  // React Router returns the URL-encoded pathname, so CJK segments arrive
  // as `%XX` sequences. Decode each segment before handing the path to api.*,
  // which re-encodes via encodeIdOrPath — double-encoding would produce
  // `%25XX` upstream and miss the SQLite lookup. Decode-until-stable per
  // segment self-heals address-bar values stuck at `%2540` (over-encoded `@`);
  // memory paths never contain a literal `%`, so iterating is safe.
  const raw = loc.pathname.replace(/^\/memory/, '');
  const path = raw
    ? raw
        .split('/')
        .map((seg) => (seg ? fullyDecodeSegment(seg) : seg))
        .join('/') || '/'
    : '/';

  const [view, setView] = useState<View>({ kind: 'loading' });
  const [nonce, setNonce] = useState(0);
  const [treeFocus, setTreeFocus] = useState<TreeFocusRequest | null>(null);
  const [newDocOpen, setNewDocOpen] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setView({ kind: 'loading' });
    resolve(path)
      .then((v) => {
        if (live) setView(v);
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (live) setView({ kind: 'error', msg: e instanceof Error ? e.message : 'failed' });
      });
    return () => {
      live = false;
    };
  }, [path, nonce]);

  // The tree highlights whatever the reader is showing (or resolving to).
  const activePath = view.kind === 'doc' ? view.doc.path : view.kind === 'folder' ? view.folderPath : path;

  return (
    <MemoryLayout activePath={activePath} treeFocus={treeFocus}>
      {view.kind === 'doc' ? (
        <Reader
          doc={view.doc}
          onStarChange={(doc) =>
            setView((cur) =>
              cur.kind === 'doc' && cur.doc.id === doc.id ? { kind: 'doc', doc: { ...cur.doc, ...doc } } : cur,
            )
          }
        />
      ) : null}
      {view.kind === 'folder' ? (
        <FolderLanding
          folderPath={view.folderPath}
          folderId={view.folderId}
          docs={view.docs}
          hasMore={view.hasMore}
          loadingMore={loadingMore}
          loadMoreError={loadMoreError}
          onLoadMore={() => void loadMoreFolderDocuments(view.folderId)}
          onOpenInTree={() => setTreeFocus({ path: view.folderPath, nonce: Date.now() })}
          onNewDocument={() => setNewDocOpen(true)}
        />
      ) : null}
      {view.kind === 'loading' ? (
        <AsyncState loading>
          <span />
        </AsyncState>
      ) : null}
      {view.kind === 'error' ? (
        <AsyncState error={view.msg} onRetry={() => setNonce((n) => n + 1)}>
          <span />
        </AsyncState>
      ) : null}
      <NewDocumentDialog
        open={newDocOpen}
        onOpenChange={setNewDocOpen}
        defaultFolder={view.kind === 'folder' ? { id: view.folderId, path: view.folderPath } : null}
      />
    </MemoryLayout>
  );

  async function loadMoreFolderDocuments(folderId: string) {
    if (loadingMore || view.kind !== 'folder' || !view.hasMore || view.folderId !== folderId) return;
    const offset = view.docs.length;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const { documents } = await api.listDocumentsByFolder(folderId, FOLDER_DOCUMENT_PAGE_SIZE, offset);
      setView((current) => {
        if (current.kind !== 'folder' || current.folderId !== folderId) return current;
        const byId = new Map(current.docs.map((doc) => [doc.id, doc]));
        for (const doc of documents) byId.set(doc.id, doc);
        return {
          ...current,
          docs: [...byId.values()],
          hasMore: documents.length === FOLDER_DOCUMENT_PAGE_SIZE,
        };
      });
    } catch (e) {
      setLoadMoreError(e instanceof Error ? e.message : 'failed');
    } finally {
      setLoadingMore(false);
    }
  }
}

function fullyDecodeSegment(seg: string): string {
  let cur = seg;
  for (let i = 0; i < 5; i++) {
    let next: string;
    try {
      next = decodeURIComponent(cur);
    } catch {
      return cur;
    }
    if (next === cur) return cur;
    cur = next;
  }
  return cur;
}

async function resolve(path: string): Promise<View> {
  // Try document first; if 404, fall back to the folder landing.
  try {
    const doc = await api.getDocument(path);
    return { kind: 'doc', doc };
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 404) throw e;
  }
  try {
    const folder = await api.getFolder(path);
    const { documents } = await api.listDocumentsByFolder(folder.id, FOLDER_DOCUMENT_PAGE_SIZE, 0);
    return {
      kind: 'folder',
      folderPath: folder.path,
      folderId: folder.id,
      docs: documents,
      hasMore: documents.length === FOLDER_DOCUMENT_PAGE_SIZE,
    };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) {
      return { kind: 'error', msg: `not found · ${path}` };
    }
    throw e;
  }
}
