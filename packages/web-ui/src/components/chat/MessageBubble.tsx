/* ============================================================
   MessageBubble — one chat message + the runs it triggered.
   User messages: right-aligned --accent bubble; assistant:
   left, full markdown; system: quiet centered line (§5.3).
   Local (optimistic) messages carry sending / failed affordances.
   ============================================================ */

import { RotateCcw, X } from 'lucide-react';
import type { ChatFile, ChatMessage } from '../../lib/chat-api';
import { formatAbsolute, formatRelative } from '../../lib/format';
import { renderMarkdown } from '../../lib/render-markdown';
import { Button, cn } from '../../ui';
import type { OutgoingStatus } from './use-chat-state';
import type { TimelineRun } from './chat-types';
import mdStyles from './markdown-body.module.css';
import { RunCard } from './RunCard';
import styles from './MessageBubble.module.css';

export interface MessageBubbleProps {
  message: ChatMessage;
  /** local-only lifecycle: absent for server-confirmed messages */
  outgoing?: OutgoingStatus;
  runs: TimelineRun[];
  files: ChatFile[];
  onEnsureRunEvents: (runId: string) => void;
  onAnswer: (runId: string, toolUseId: string, answer: string) => Promise<void>;
  onCancel: (runId: string) => Promise<void>;
  onRetryOutgoing: (localId: string) => void;
  onDismissOutgoing: (localId: string) => void;
}

export function MessageBubble({
  message,
  outgoing,
  runs,
  files,
  onEnsureRunEvents,
  onAnswer,
  onCancel,
  onRetryOutgoing,
  onDismissOutgoing,
}: MessageBubbleProps) {
  const isUser = message.kind === 'user';
  const isSystem = message.kind === 'system';

  if (isSystem) {
    return (
      <div className={styles.systemRow}>
        <span className={styles.systemText}>{message.content}</span>
      </div>
    );
  }

  return (
    <div className={cn(styles.row, isUser ? styles.rowUser : styles.rowAssistant)}>
      <article className={cn(styles.bubble, isUser ? styles.bubbleUser : styles.bubbleAssistant)}>
        <header className={styles.head}>
          <span className={styles.sender}>{message.senderDisplayName}</span>
          <time className={styles.time} dateTime={message.createdAt} title={formatAbsolute(message.createdAt)}>
            {formatRelative(message.createdAt)}
          </time>
        </header>

        {message.kind === 'assistant' ? (
          <div
            className={mdStyles.md}
            // sanitized upstream (marked + DOMPurify)
            dangerouslySetInnerHTML={{ __html: renderMarkdown(message.content) }}
          />
        ) : (
          <p className={styles.text}>{message.content}</p>
        )}

        {message.mentionedAgentRefs.length > 0 ? (
          <div className={styles.mentions}>
            {message.mentionedAgentRefs.map((ref) => (
              <span key={ref} className={styles.mentionChip}>
                @{ref}
              </span>
            ))}
          </div>
        ) : null}

        {outgoing === 'sending' ? <p className={styles.outgoing}>Sending…</p> : null}
        {outgoing === 'failed' ? (
          <div className={styles.failed} role="alert">
            <p className={styles.failedText}>
              Could not send this message. The connection or server rejected it — retry, or dismiss it.
            </p>
            <div className={styles.failedActions}>
              <Button variant="secondary" size="sm" onClick={() => onRetryOutgoing(message.id)}>
                <RotateCcw size={12} aria-hidden /> Retry
              </Button>
              <Button variant="ghost" size="sm" onClick={() => onDismissOutgoing(message.id)}>
                <X size={12} aria-hidden /> Dismiss
              </Button>
            </div>
          </div>
        ) : null}
      </article>

      {runs.length > 0 ? (
        <div className={styles.runs}>
          {runs.map((run) => (
            <RunCard
              key={run.id}
              run={run}
              files={files}
              onEnsureEvents={onEnsureRunEvents}
              onAnswer={onAnswer}
              onCancel={onCancel}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
