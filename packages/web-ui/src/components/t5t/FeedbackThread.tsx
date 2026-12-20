import { MessageSquarePlus, MessagesSquare, Send } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, ApiError, type FeedbackEntry, type T5TEntry } from '../../lib/api';
import { formatAbsolute } from '../../lib/format';
import { t5tError } from '../../lib/t5t-api';
import { Badge, Button, EmptyState, useToast } from '../../ui';
import formStyles from './forms.module.css';
import styles from './FeedbackThread.module.css';

function highlightMentions(text: string) {
  return text.split(/(@[\w.-]+)/g).map((part, i) =>
    part.startsWith('@') ? (
      <span key={i} className={styles.mention}>
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

interface FeedbackThreadProps {
  feedback: FeedbackEntry[];
  entries: T5TEntry[];
  onPosted: () => void;
  /** Optional: open the push-entry dialog (used by the no-entries empty state). */
  onPushEntry?: () => void;
}

/** Feedback thread on entries, with @mention highlighting and a composer.
    The composer needs at least one entry to attach to. */
export function FeedbackThread({ feedback, entries, onPosted, onPushEntry }: FeedbackThreadProps) {
  const { toast } = useToast();
  const [target, setTarget] = useState(entries[0]?.entryId ?? '');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const trimmed = text.trim();
  const canPost = Boolean(target) && trimmed.length > 0 && !busy;

  const submit = async () => {
    if (!canPost) return;
    setBusy(true);
    try {
      const mentions = Array.from(new Set((trimmed.match(/@[\w.-]+/g) ?? []).map((m) => m.slice(1))));
      await api.postT5tFeedback({ onEntry: target, comment: trimmed, mentions });
      setText('');
      onPosted();
      toast({ title: 'Feedback posted', variant: 'success' });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return;
      toast({ title: t5tError(e, 'Post feedback').message, variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.panel} aria-label="Feedback">
      <div className={styles.head}>
        <span className="ds-eyebrow">Feedback</span>
        <Badge tone="default">{feedback.length}</Badge>
      </div>

      {feedback.length === 0 ? (
        <EmptyState
          icon={<MessagesSquare size={20} aria-hidden />}
          title="No feedback yet"
          description={
            entries.length > 0
              ? 'Comment on an entry — @name mentions notify people.'
              : 'Feedback attaches to an entry; push the first one.'
          }
          action={
            entries.length > 0 ? (
              <Button
                onClick={() => {
                  textRef.current?.focus();
                }}
              >
                Write feedback
              </Button>
            ) : onPushEntry ? (
              <Button onClick={onPushEntry}>
                <MessageSquarePlus size={14} aria-hidden /> Push an entry
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ol className={styles.thread}>
          {feedback.map((f) => (
            <li key={f.docId || f.feedbackId} className={styles.item}>
              <div className={styles.itemHead}>
                <span className={styles.itemWho}>
                  <strong>{f.from}</strong> on <span className={`${styles.on} ds-mono`}>{f.onEntry}</span>
                </span>
                <span className={styles.when}>{formatAbsolute(f.createdAt)}</span>
              </div>
              <div className={styles.itemBody}>{highlightMentions(f.comment)}</div>
            </li>
          ))}
        </ol>
      )}

      {entries.length > 0 ? (
        <div className={styles.composer}>
          <span className="ds-eyebrow">Add feedback</span>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="fb-target">
              Reply to entry
            </label>
            <select
              id="fb-target"
              className={formStyles.select}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              {entries.map((e) => (
                <option key={e.entryId} value={e.entryId}>
                  {e.date} · {e.author} · {e.entryId}
                </option>
              ))}
            </select>
          </div>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="fb-text">
              Comment
            </label>
            <textarea
              id="fb-text"
              ref={textRef}
              className={formStyles.textarea}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Comment… @name mentions are supported"
              rows={4}
              spellCheck={false}
            />
          </div>
          <div className={styles.composerRow}>
            <Button onClick={() => void submit()} disabled={!canPost}>
              <Send size={14} aria-hidden /> {busy ? 'Sending…' : 'Send feedback'}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
