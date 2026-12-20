/* ============================================================
   NewDocumentDialog — global "New document" entry (redesign §5.2 write
   path v1): title + optional target folder → POST /api/memory/documents
   (endpoint whitelisted server-side; the server ACL-checks the folder
   namespace). Editing the body is out of scope this milestone — the doc
   is created empty and opened in the reader.
   ============================================================ */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError, type FolderTreeNode } from '../../lib/api';
import { Button, Dialog, useToast, cn } from '../../ui';
import styles from './NewDocumentDialog.module.css';

interface Props {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** Preselected folder (e.g. the folder landing page's folder). */
  defaultFolder?: { id: string; path: string } | null;
}

interface FolderOption {
  id: string;
  path: string;
  depth: number;
}

function flattenFolders(node: FolderTreeNode, depth = 0, out: FolderOption[] = []): FolderOption[] {
  for (const child of node.children) {
    out.push({ id: child.id, path: child.path, depth });
    flattenFolders(child, depth + 1, out);
  }
  return out;
}

export function NewDocumentDialog({ open, onOpenChange, defaultFolder }: Props) {
  const { toast } = useToast();
  const nav = useNavigate();
  const [title, setTitle] = useState('');
  const [folderId, setFolderId] = useState('');
  const [folders, setFolders] = useState<FolderOption[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset for each open; preselect the caller's folder context.
  useEffect(() => {
    if (open) {
      setTitle('');
      setFolderId(defaultFolder?.id ?? '');
      setError(null);
      setBusy(false);
    }
  }, [open, defaultFolder?.id]);

  useEffect(() => {
    if (!open) return;
    let live = true;
    api
      .folderTree()
      .then((tree) => {
        if (live) setFolders(flattenFolders(tree));
      })
      .catch(() => {
        // Folder list is optional metadata — the dialog still works with
        // just the default folder / server-chosen namespace.
        if (live) setFolders([]);
      });
    return () => {
      live = false;
    };
  }, [open]);

  const options = useMemo(() => {
    const list = folders ?? [];
    if (defaultFolder && !list.some((f) => f.id === defaultFolder.id)) {
      return [{ id: defaultFolder.id, path: defaultFolder.path, depth: 0 }, ...list];
    }
    return list;
  }, [folders, defaultFolder]);

  const submit = async () => {
    const trimmed = title.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const doc = await api.createDocument({
        title: trimmed,
        content: '',
        folder_id: folderId || undefined,
      });
      onOpenChange(false);
      toast({ title: 'Document created', variant: 'success' });
      window.dispatchEvent(new CustomEvent('metabot-memory-tree-changed'));
      await nav(`/memory${doc.path}`);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) {
        const msg = e instanceof Error ? e.message : 'request failed';
        // what · why · how (§5.8)
        setError(`Could not create the document (${msg}). Nothing was saved — fix the issue and try again.`);
      }
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New document"
      description="Create an empty memory document, then open it in the reader."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!title.trim() || busy} onClick={() => void submit()}>
            Create document
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label className={styles.label} htmlFor="new-doc-title">
          Title
        </label>
        <input
          id="new-doc-title"
          className={styles.input}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. deploy runbook"
          autoComplete="off"
          spellCheck={false}
        />
        <label className={styles.label} htmlFor="new-doc-folder">
          Folder <span className={styles.optional}>(optional)</span>
        </label>
        <select
          id="new-doc-folder"
          className={cn(styles.input, styles.select)}
          value={folderId}
          onChange={(e) => setFolderId(e.target.value)}
        >
          <option value="">— default namespace —</option>
          {options.map((f) => (
            <option key={f.id} value={f.id}>
              {' '.repeat(f.depth * 2)}
              {f.path}
            </option>
          ))}
        </select>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
