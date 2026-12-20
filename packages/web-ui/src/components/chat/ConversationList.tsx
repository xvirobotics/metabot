/* ============================================================
   ConversationList — chat rail: search, Active/Archived filter,
   unread badges, New chat entry (redesign §5.3).
   ============================================================ */

import { Plus, Search } from 'lucide-react';
import type { ChatConversationSummary } from '../../lib/chat-api';
import { formatRelative } from '../../lib/format';
import { Badge, Button, cn } from '../../ui';
import { participantLabel } from './chat-types';
import styles from './ConversationList.module.css';

export interface ConversationListProps {
  conversations: ChatConversationSummary[] | null;
  error: string | null;
  activeId: string | null;
  query: string;
  onQueryChange: (query: string) => void;
  showArchived: boolean;
  onShowArchivedChange: (show: boolean) => void;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onRetry: () => void;
}

function previewText(conv: ChatConversationSummary): string {
  if (conv.lastMessage?.content) return conv.lastMessage.content;
  const names = conv.participants
    .filter((p) => !(p.kind === 'user' && p.ref === conv.createdBy))
    .map(participantLabel)
    .slice(0, 3)
    .join(', ');
  return names || 'No messages yet';
}

function matchesQuery(conv: ChatConversationSummary, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (conv.title.toLowerCase().includes(q)) return true;
  if (conv.lastMessage?.content.toLowerCase().includes(q)) return true;
  return conv.participants.some(
    (p) => p.ref.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q),
  );
}

export function ConversationList({
  conversations,
  error,
  activeId,
  query,
  onQueryChange,
  showArchived,
  onShowArchivedChange,
  onSelect,
  onNewChat,
  onRetry,
}: ConversationListProps) {
  const visible = (conversations || []).filter((conv) => matchesQuery(conv, query));
  return (
    <div className={styles.rail}>
      <div className={styles.head}>
        <h2 className={styles.title}>Chats</h2>
        <Button variant="primary" size="sm" onClick={onNewChat}>
          <Plus size={14} aria-hidden /> New chat
        </Button>
      </div>

      <label className={styles.search}>
        <Search size={14} aria-hidden className={styles.searchIcon} />
        <input
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder="Search conversations"
          aria-label="Search conversations"
          className={styles.searchInput}
        />
      </label>

      <div className={styles.filter} role="group" aria-label="Conversation filter">
        <button
          type="button"
          className={cn(styles.filterButton, !showArchived && styles.filterActive)}
          aria-pressed={!showArchived}
          onClick={() => onShowArchivedChange(false)}
        >
          Active
        </button>
        <button
          type="button"
          className={cn(styles.filterButton, showArchived && styles.filterActive)}
          aria-pressed={showArchived}
          onClick={() => onShowArchivedChange(true)}
        >
          Archived
        </button>
      </div>

      {error ? (
        <div className={styles.errorBox} role="alert">
          <p className={styles.errorWhat}>Could not load conversations ({error}).</p>
          <p className={styles.errorHow}>Check your connection, then retry.</p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        </div>
      ) : null}

      {!error && conversations === null ? (
        <p className={styles.hint}>Loading…</p>
      ) : null}

      {!error && conversations !== null && visible.length === 0 ? (
        <p className={styles.hint}>
          {query
            ? 'No conversations match this search.'
            : showArchived
              ? 'No archived conversations.'
              : 'No conversations yet — start one with New chat.'}
        </p>
      ) : null}

      {visible.length > 0 ? (
        <ul className={styles.list}>
          {visible.map((conv) => (
            <li key={conv.id}>
              <button
                type="button"
                className={cn(styles.row, conv.id === activeId && styles.rowActive)}
                onClick={() => onSelect(conv.id)}
                aria-current={conv.id === activeId ? 'true' : undefined}
              >
                <span className={styles.rowTitle}>
                  <span className={styles.rowTitleText}>{conv.title}</span>
                  {conv.unreadCount > 0 ? (
                    <Badge tone="default" className={styles.unread}>
                      {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                    </Badge>
                  ) : null}
                </span>
                <span className={styles.rowPreview}>{previewText(conv)}</span>
                <span className={styles.rowMeta}>
                  <span>{conv.kind === 'dm' ? 'DM' : 'Group'}</span>
                  {conv.archived ? <span>Archived</span> : null}
                  <span className="ds-mono">
                    {conv.lastMessageAt ? formatRelative(conv.lastMessageAt) : 'new'}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
