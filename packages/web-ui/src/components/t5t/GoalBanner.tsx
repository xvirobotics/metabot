import { Pencil, Target } from 'lucide-react';
import { Button, EmptyState, IconButton } from '../../ui';
import styles from './GoalBanner.module.css';

interface GoalBannerProps {
  goal: string | null | undefined;
  /** Viewer can write to the project (owner gate, see access.ts). */
  canWrite: boolean;
  /** Open the goal edit dialog. */
  onEdit: () => void;
}

/** Project goal statement. Click-to-edit for owners (§5.4 operation
    symmetry); the empty state invites the first goal instead of quoting a
    CLI command. */
export function GoalBanner({ goal, canWrite, onEdit }: GoalBannerProps) {
  if (!goal) {
    return (
      <EmptyState
        icon={<Target size={20} aria-hidden />}
        title="No goal set"
        description={
          canWrite
            ? 'A one-line goal keeps the board readable — set the first one.'
            : 'The project owner has not set a goal yet.'
        }
        action={canWrite ? <Button onClick={onEdit}>Set a goal</Button> : undefined}
      />
    );
  }
  return (
    <div className={styles.banner}>
      <Target size={16} aria-hidden className={styles.icon} />
      <div className={styles.body}>
        <div className="ds-eyebrow">Goal</div>
        <p className={styles.text}>{goal}</p>
      </div>
      {canWrite ? (
        <IconButton aria-label="Edit goal" onClick={onEdit} className={styles.edit}>
          <Pencil size={14} aria-hidden />
        </IconButton>
      ) : null}
    </div>
  );
}
