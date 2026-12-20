import { Check, ListChecks, Plus, X } from 'lucide-react';
import type { Evaluator } from '../../lib/api';
import { Badge, Button, EmptyState, IconButton } from '../../ui';
import styles from './EvaluatorPanel.module.css';

interface EvaluatorPanelProps {
  evaluators: Evaluator[] | null | undefined;
  canWrite: boolean;
  /** Toggle the met flag; parent owns the optimistic update + rollback. */
  onToggleMet: (evaluator: Evaluator) => void;
  onAdd: () => void;
}

/** Kill-criteria checks for a project. Owners toggle met inline; the toggle
    is a real button (previously read-only with a CLI hint). */
export function EvaluatorPanel({ evaluators, canWrite, onToggleMet, onAdd }: EvaluatorPanelProps) {
  const list = evaluators ?? [];
  return (
    <section className={styles.panel} aria-label="Evaluators">
      <div className={styles.head}>
        <span className="ds-eyebrow">Evaluators</span>
        <Badge tone="default">{list.length}</Badge>
        {canWrite ? (
          <Button variant="ghost" size="sm" onClick={onAdd} className={styles.add}>
            <Plus size={14} aria-hidden /> Add evaluator
          </Button>
        ) : null}
      </div>

      {list.length === 0 ? (
        <EmptyState
          icon={<ListChecks size={20} aria-hidden />}
          title="No evaluators defined"
          description={
            canWrite
              ? 'Evaluators are the kill-criteria checks WIP items attach to.'
              : 'The project owner has not defined evaluators yet.'
          }
          action={canWrite ? <Button onClick={onAdd}>Add evaluator</Button> : undefined}
        />
      ) : (
        <ul className={styles.list}>
          {list.map((e) => (
            <li key={e.evaluatorId} className={styles.row}>
              {canWrite ? (
                <IconButton
                  aria-label={`Mark evaluator ${e.evaluatorId} ${e.met ? 'unmet' : 'met'}`}
                  aria-pressed={e.met}
                  onClick={() => onToggleMet(e)}
                  className={styles.check}
                  data-met={e.met ? '' : undefined}
                >
                  {e.met ? <Check size={14} aria-hidden /> : <X size={14} aria-hidden />}
                </IconButton>
              ) : (
                <span
                  className={styles.checkStatic}
                  data-met={e.met ? '' : undefined}
                  role="img"
                  aria-label={e.met ? 'met' : 'unmet'}
                >
                  {e.met ? <Check size={14} aria-hidden /> : <X size={14} aria-hidden />}
                </span>
              )}
              <div className={styles.text}>
                <div className={styles.desc}>{e.description}</div>
                <div className={`${styles.eid} ds-mono`}>{e.evaluatorId}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
