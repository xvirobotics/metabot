/* ============================================================
   ConversationMenu — per-conversation management (contract §B):
   Rename (dialog + input), Archive / Unarchive (one-shot),
   Delete (type-the-title confirm; creator-only server-side).
   Trigger is a "…" menu in the conversation header.
   ============================================================ */

import { Archive, ArchiveRestore, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChatConversationSummary } from '../../lib/chat-api';
import { Button, Dialog, DropdownMenu, IconButton } from '../../ui';
import styles from './ConversationMenu.module.css';

export interface ConversationMenuProps {
  conversation: ChatConversationSummary;
  /** All three resolve true on success; rollback + toast live in the hook. */
  onRename: (title: string) => Promise<boolean>;
  onSetArchived: (archived: boolean) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}

export function ConversationMenu({ conversation, onRename, onSetArchived, onDelete }: ConversationMenuProps) {
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [title, setTitle] = useState(conversation.title);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (renameOpen) setTitle(conversation.title);
    if (deleteOpen) setConfirmText('');
  }, [renameOpen, deleteOpen, conversation.title]);

  const trimmed = title.trim();
  const canSaveRename = trimmed.length > 0 && trimmed !== conversation.title && !busy;
  const canDelete = confirmText.trim() === conversation.title && !busy;

  const submitRename = async () => {
    if (!canSaveRename) return;
    setBusy(true);
    try {
      const ok = await onRename(trimmed);
      if (ok) setRenameOpen(false);
    } finally {
      setBusy(false);
    }
  };

  const submitDelete = async () => {
    if (!canDelete) return;
    setBusy(true);
    try {
      const ok = await onDelete();
      if (ok) setDeleteOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DropdownMenu
        trigger={
          <IconButton aria-label="Conversation actions" variant="ghost">
            <MoreHorizontal size={16} aria-hidden />
          </IconButton>
        }
        align="end"
        items={[
          {
            label: 'Rename conversation',
            icon: <Pencil size={14} aria-hidden />,
            onSelect: () => setRenameOpen(true),
          },
          conversation.archived
            ? {
                label: 'Unarchive conversation',
                icon: <ArchiveRestore size={14} aria-hidden />,
                onSelect: () => void onSetArchived(false),
              }
            : {
                label: 'Archive conversation',
                icon: <Archive size={14} aria-hidden />,
                onSelect: () => void onSetArchived(true),
              },
          {
            label: 'Delete conversation',
            icon: <Trash2 size={14} aria-hidden />,
            destructive: true,
            onSelect: () => setDeleteOpen(true),
          },
        ]}
      />

      <Dialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        title="Rename conversation"
        description="The new title is visible to every participant."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenameOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!canSaveRename} onClick={() => void submitRename()}>
              {busy ? 'Saving…' : 'Rename conversation'}
            </Button>
          </>
        }
      >
        <input
          className={styles.input}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void submitRename();
            }
          }}
          aria-label="Conversation title"
          maxLength={200}
          autoFocus
        />
      </Dialog>

      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete conversation?"
        description={
          <>
            This permanently deletes <strong>{conversation.title}</strong> — messages, runs and
            file records — for every participant. Only the creator can delete a conversation.
            Type the conversation title to confirm.
          </>
        }
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={!canDelete} onClick={() => void submitDelete()}>
              {busy ? 'Deleting…' : 'Delete conversation'}
            </Button>
          </>
        }
      >
        <input
          className={styles.input}
          value={confirmText}
          onChange={(event) => setConfirmText(event.target.value)}
          placeholder={conversation.title}
          aria-label="Type the conversation title to confirm deletion"
        />
      </Dialog>
    </>
  );
}
