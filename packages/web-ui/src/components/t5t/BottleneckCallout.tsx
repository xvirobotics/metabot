import { Pencil, Siren, X } from 'lucide-react';
import type { Bottleneck } from '../../lib/api';
import { Button, EmptyState, IconButton, Tooltip } from '../../ui';
import styles from './BottleneckCallout.module.css';

interface BottleneckCalloutProps {
  bottleneck: Bottleneck | null | undefined;
  canWrite: boolean;
  onEdit: () => void;
  onClear: () => void;
}

function ageLabel(iso: string): string {
  const created = Date.parse(iso);
  if (Number.isNaN(created)) return '';
  const days = Math.floor((Date.now() - created) / 86_400_000);
  return days < 1 ? 'today' : `${days}d ago`;
}

/** The current blocker. A cleared bottleneck counts as none (t5t contract);
    owners get edit/clear right on the callout. */
export function BottleneckCallout({ bottleneck, canWrite, onEdit, onClear }: BottleneckCalloutProps) {
  if (!bottleneck || bottleneck.cleared) {
    return (
      <EmptyState
        icon={<Siren size={20} aria-hidden />}
        title="No active bottleneck"
        description={
          canWrite
            ? 'Name the one thing blocking this project so the board can help.'
            : 'Nothing is blocking this project right now.'
        }
        action={canWrite ? <Button onClick={onEdit}>Set bottleneck</Button> : undefined}
      />
    );
  }
  return (
    <div className={styles.callout} role="note" aria-label="Current bottleneck">
      <Siren size={16} aria-hidden className={styles.icon} />
      <div className={styles.body}>
        <div className={styles.head}>
          <span className="ds-eyebrow">Bottleneck</span>
          <span className={styles.age}>{ageLabel(bottleneck.createdAt)}</span>
        </div>
        <p className={styles.text}>{bottleneck.text}</p>
      </div>
      {canWrite ? (
        <div className={styles.actions}>
          <IconButton aria-label="Edit bottleneck" onClick={onEdit}>
            <Pencil size={14} aria-hidden />
          </IconButton>
          <Tooltip content="Clear bottleneck" side="left" delayDuration={200}>
            <IconButton aria-label="Clear bottleneck" onClick={onClear}>
              <X size={14} aria-hidden />
            </IconButton>
          </Tooltip>
        </div>
      ) : null}
    </div>
  );
}
