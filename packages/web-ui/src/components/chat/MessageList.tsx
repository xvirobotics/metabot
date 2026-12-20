/* ============================================================
   MessageList — paged timeline with disciplined scrolling (§5.3):
   - pins to the bottom ONLY when the user is already at the bottom
     (streaming text never yanks the scroll position mid-read);
   - "Load earlier" prepends the previous page and preserves the
     viewport anchor instead of jumping.
   ============================================================ */

import { useLayoutEffect, useRef, useState, type ReactNode, type UIEvent } from 'react';
import type { ChatFile, ChatMessage } from '../../lib/chat-api';
import { Button, Skeleton } from '../../ui';
import type { OutgoingStatus } from './use-chat-state';
import type { TimelineRun } from './chat-types';
import { MessageBubble } from './MessageBubble';
import styles from './MessageList.module.css';

/** Distance from the bottom (px) that still counts as "at the bottom". */
export const PIN_THRESHOLD_PX = 48;

export function isNearBottom(
  scrollTop: number,
  clientHeight: number,
  scrollHeight: number,
  threshold: number = PIN_THRESHOLD_PX,
): boolean {
  return scrollHeight - scrollTop - clientHeight <= threshold;
}

export interface MessageListProps {
  conversationId: string;
  messages: ChatMessage[] | null;
  outgoing: Map<string, OutgoingStatus>;
  runsByTrigger: Map<string, TimelineRun[]>;
  files: ChatFile[];
  hasMore: boolean;
  loadingEarlier: boolean;
  onLoadEarlier: () => void;
  onEnsureRunEvents: (runId: string) => void;
  onAnswer: (runId: string, toolUseId: string, answer: string) => Promise<void>;
  onCancel: (runId: string) => Promise<void>;
  onRetryOutgoing: (localId: string) => void;
  onDismissOutgoing: (localId: string) => void;
  /** Rendered when the conversation is loaded but has no messages. */
  emptyState?: ReactNode;
}

export function MessageList({
  conversationId,
  messages,
  outgoing,
  runsByTrigger,
  files,
  hasMore,
  loadingEarlier,
  onLoadEarlier,
  onEnsureRunEvents,
  onAnswer,
  onCancel,
  onRetryOutgoing,
  onDismissOutgoing,
  emptyState,
}: MessageListProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const atBottomRef = useRef(true);
  const prependAnchorRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const [prevConversation, setPrevConversation] = useState(conversationId);

  // Conversation switch: reset the pin so the fresh window lands at bottom.
  if (prevConversation !== conversationId) {
    setPrevConversation(conversationId);
    atBottomRef.current = true;
    prependAnchorRef.current = null;
  }

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    // A "Load earlier" prepend just landed: restore the reading anchor.
    const anchor = prependAnchorRef.current;
    if (anchor) {
      prependAnchorRef.current = null;
      el.scrollTop = el.scrollHeight - anchor.scrollHeight + anchor.scrollTop;
      return;
    }

    if (atBottomRef.current) {
      el.scrollTop = el.scrollHeight;
    }
    // messages / runs / files identity changes drive this effect — every
    // stream increment re-pins while (and only while) the user is at bottom.
  }, [messages, runsByTrigger, files, conversationId]);

  const handleScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    atBottomRef.current = isNearBottom(el.scrollTop, el.clientHeight, el.scrollHeight);
  };

  const handleLoadEarlier = () => {
    const el = scrollerRef.current;
    if (el) {
      prependAnchorRef.current = { scrollHeight: el.scrollHeight, scrollTop: el.scrollTop };
    }
    onLoadEarlier();
  };

  return (
    <div className={styles.scroller} ref={scrollerRef} onScroll={handleScroll} data-testid="chat-message-scroller">
      <div className={styles.column}>
        {hasMore ? (
          <div className={styles.earlierRow}>
            <Button variant="ghost" size="sm" disabled={loadingEarlier} onClick={handleLoadEarlier}>
              {loadingEarlier ? 'Loading…' : 'Load earlier messages'}
            </Button>
          </div>
        ) : null}

        {messages === null ? (
          <div className={styles.loading} aria-busy="true">
            <Skeleton lines={3} />
          </div>
        ) : messages.length === 0 ? (
          emptyState ?? null
        ) : (
          messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              outgoing={outgoing.get(message.id)}
              runs={runsByTrigger.get(message.id) || []}
              files={files}
              onEnsureRunEvents={onEnsureRunEvents}
              onAnswer={onAnswer}
              onCancel={onCancel}
              onRetryOutgoing={onRetryOutgoing}
              onDismissOutgoing={onDismissOutgoing}
            />
          ))
        )}
      </div>
    </div>
  );
}
