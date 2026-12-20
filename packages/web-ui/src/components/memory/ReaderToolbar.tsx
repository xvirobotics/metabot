/* ============================================================
   ReaderToolbar — the document action bar (redesign §5.2 fixed ops):
   Star toggle (IconButton, optimistic + rollback + toast) and a
   DropdownMenu with Copy reference (`memory:<path>`), View collaborators,
   and Delete (name-confirmation Dialog, destructive, full-chain naming
   §2.2.6: item "Delete…" → dialog "Delete document" → toast
   "Document deleted").
   ============================================================ */

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Copy, Link2, MoreHorizontal, Star, Trash2, Users } from 'lucide-react';
import { api, ApiError, type DocumentFull, type DocumentSummary } from '../../lib/api';
import { memoryDocumentUrl } from '../../lib/memory-link';
import { deleteDocument } from '../../lib/memory-api';
import { Button, Dialog, DropdownMenu, IconButton, useToast, cn } from '../../ui';
import styles from './ReaderToolbar.module.css';

interface Props {
  doc: DocumentFull;
  /** Server truth after a successful star toggle (merged into the view). */
  onDocChange(doc: DocumentSummary): void;
}

export function ReaderToolbar({ doc, onDocChange }: Props) {
  const { toast } = useToast();
  const [starOverride, setStarOverride] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const starred = starOverride ?? doc.starred === true;

  const toggleStar = async () => {
    if (busy) return;
    const next = !starred;
    setStarOverride(next); // optimistic: flip before the round-trip
    setBusy(true);
    try {
      const summary = next ? await api.starDocument(doc.id) : await api.unstarDocument(doc.id);
      setStarOverride(null);
      onDocChange(summary);
      window.dispatchEvent(new CustomEvent('metabot-memory-favorites-changed'));
      toast({ title: next ? 'Added to Favorites' : 'Removed from Favorites', variant: 'success' });
    } catch (e) {
      setStarOverride(null); // rollback
      if (!(e instanceof ApiError && e.status === 401)) {
        toast({
          title: 'Could not update Favorites. The request failed — check your connection and try again.',
          variant: 'error',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const copyReference = async () => {
    const ref = `memory:${doc.path}`;
    try {
      await navigator.clipboard.writeText(ref);
      toast({ title: `Reference copied — ${ref}`, variant: 'success' });
    } catch {
      toast({ title: `Could not access the clipboard. Copy it yourself: ${ref}`, variant: 'error' });
    }
  };

  const copyLink = async () => {
    const url = memoryDocumentUrl(doc.path);
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: 'Document link copied', variant: 'success' });
    } catch {
      toast({ title: `Could not access the clipboard. Copy it yourself: ${url}`, variant: 'error' });
    }
  };

  return (
    <div className={styles.bar}>
      <IconButton
        aria-label={starred ? 'Remove from Favorites' : 'Add to Favorites'}
        aria-pressed={starred}
        disabled={busy}
        onClick={() => void toggleStar()}
        className={cn(starred && styles.starOn)}
        title={starred ? 'Remove from Favorites' : 'Add to Favorites'}
      >
        <Star size={16} aria-hidden="true" fill={starred ? 'currentColor' : 'none'} />
      </IconButton>
      <IconButton aria-label="Copy document link" onClick={() => void copyLink()} title="Copy link">
        <Link2 size={16} aria-hidden="true" />
      </IconButton>
      <DropdownMenu
        align="end"
        trigger={
          <IconButton aria-label="Document actions">
            <MoreHorizontal size={16} aria-hidden="true" />
          </IconButton>
        }
        items={[
          { label: 'Copy reference', icon: <Copy size={14} />, onSelect: () => void copyReference() },
          {
            label: 'View collaborators',
            icon: <Users size={14} />,
            onSelect: () => setCollabOpen(true),
          },
          {
            label: 'Delete…',
            icon: <Trash2 size={14} />,
            destructive: true,
            onSelect: () => setDeleteOpen(true),
          },
        ]}
      />
      <CollaboratorsDialog doc={doc} open={collabOpen} onOpenChange={setCollabOpen} />
      <DeleteDocumentDialog doc={doc} open={deleteOpen} onOpenChange={setDeleteOpen} />
    </div>
  );
}

function CollaboratorsDialog({
  doc,
  open,
  onOpenChange,
}: {
  doc: DocumentFull;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const agents = [...new Set(doc.collaborators.map((a) => a.trim()).filter(Boolean))];
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Collaborators"
      description={
        agents.length > 0
          ? 'Agents that can edit this document.'
          : 'No collaborators — only the owner can edit this document.'
      }
    >
      {agents.length > 0 ? (
        <ul className={styles.collabList}>
          {agents.map((agent) => (
            <li key={agent} className={styles.collabRow}>
              <span className={styles.collabAvatar} aria-hidden="true">
                {agent.slice(0, 1).toUpperCase()}
              </span>
              <span className={cn(styles.collabName, 'ds-mono')}>@{agent}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </Dialog>
  );
}

function DeleteDocumentDialog({
  doc,
  open,
  onOpenChange,
}: {
  doc: DocumentFull;
  open: boolean;
  onOpenChange(open: boolean): void;
}) {
  const { toast } = useToast();
  const nav = useNavigate();
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The confirmation token is the last path segment — short enough to type,
  // specific enough to prove which document is being deleted.
  const expected = doc.path.split('/').pop() || doc.path;
  const matches = confirmText === expected;

  useEffect(() => {
    if (open) {
      setConfirmText('');
      setError(null);
      setBusy(false);
    }
  }, [open]);

  const doDelete = async () => {
    if (!matches || busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteDocument(doc.id);
      onOpenChange(false);
      toast({ title: 'Document deleted', variant: 'success' });
      window.dispatchEvent(new CustomEvent('metabot-memory-tree-changed'));
      // Land on the containing folder so the reader never shows a dead path.
      const slash = doc.path.lastIndexOf('/');
      const parent = slash <= 0 ? '' : doc.path.slice(0, slash);
      nav(`/memory${parent}`);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) {
        const msg = e instanceof Error ? e.message : 'request failed';
        setError(`Could not delete the document (${msg}). Nothing was deleted — try again.`);
      }
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Delete document"
      description={
        <>
          This permanently deletes <span className="ds-mono">{doc.path}</span>. There is no undo. Type{' '}
          <span className="ds-mono">{expected}</span> to confirm.
        </>
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!matches || busy} onClick={() => void doDelete()}>
            Delete document
          </Button>
        </>
      }
    >
      <label className={styles.confirmLabel} htmlFor="delete-confirm-input">
        Document name
      </label>
      <input
        id="delete-confirm-input"
        className={styles.input}
        value={confirmText}
        onChange={(e) => setConfirmText(e.target.value)}
        placeholder={expected}
        autoComplete="off"
        spellCheck={false}
      />
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
