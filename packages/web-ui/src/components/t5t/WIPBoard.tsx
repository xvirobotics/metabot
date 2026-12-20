import { Check, Columns3, EllipsisVertical, Plus, X } from 'lucide-react';
import { useMemo } from 'react';
import type { WIPBoardColumn, WIPItem, WipStatus } from '../../lib/api';
import { Badge, Button, DropdownMenu, EmptyState, IconButton } from '../../ui';
import { WIP_STATUS_TONE } from './StatusPill';
import styles from './WIPBoard.module.css';

interface WIPBoardProps {
  columns: WIPBoardColumn[] | null | undefined;
  canWrite: boolean;
  /** Optimistic status transition; parent rolls back on failure. */
  onTransition: (item: WIPItem, status: WipStatus) => void;
  onAddWip: (evaluatorId: string) => void;
  onAddEvaluator: () => void;
}

const STATUS_LABEL: Record<WipStatus, string> = {
  doing: 'doing',
  queued: 'queued',
  done: 'done',
};

const ORDER: Record<WipStatus, number> = { doing: 0, queued: 1, done: 2 };

function sortItems(items: WIPItem[]): WIPItem[] {
  return [...items].sort((a, b) => {
    const d = ORDER[a.status] - ORDER[b.status];
    if (d !== 0) return d;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
}

function WIPCard({ item, canWrite, onTransition }: { item: WIPItem; canWrite: boolean; onTransition: WIPBoardProps['onTransition'] }) {
  return (
    <div className={styles.card} data-status={item.status}>
      <div className={styles.cardMeta}>
        <Badge tone={WIP_STATUS_TONE[item.status]}>{STATUS_LABEL[item.status]}</Badge>
        {canWrite ? (
          <DropdownMenu
            align="end"
            trigger={
              <IconButton aria-label={`Actions for WIP item ${item.wipId}`} size="sm">
                <EllipsisVertical size={14} aria-hidden />
              </IconButton>
            }
            items={(['queued', 'doing', 'done'] as WipStatus[]).map((status) => ({
              label: `Move to ${STATUS_LABEL[status]}`,
              disabled: item.status === status,
              onSelect: () => onTransition(item, status),
            }))}
          />
        ) : null}
      </div>
      <div className={styles.cardBody}>{item.description}</div>
      <div className={styles.cardFoot}>
        <span className={`${styles.wipId} ds-mono`}>{item.wipId}</span>
        <span className={styles.author}>@{item.author}</span>
      </div>
    </div>
  );
}

function Column({ col, canWrite, onTransition, onAddWip }: {
  col: WIPBoardColumn;
  canWrite: boolean;
  onTransition: WIPBoardProps['onTransition'];
  onAddWip: WIPBoardProps['onAddWip'];
}) {
  const items = useMemo(() => sortItems(col.items), [col.items]);
  const tally = (status: WipStatus) => col.items.filter((i) => i.status === status).length;
  return (
    <div className={styles.column}>
      <div className={styles.colHead}>
        <span
          className={styles.met}
          data-met={col.evaluator.met ? '' : undefined}
          role="img"
          aria-label={col.evaluator.met ? 'evaluator met' : 'evaluator unmet'}
        >
          {col.evaluator.met ? <Check size={14} aria-hidden /> : <X size={14} aria-hidden />}
        </span>
        <h3 className={styles.colTitle} title={col.evaluator.description}>
          {col.evaluator.description}
        </h3>
        {canWrite ? (
          <IconButton
            aria-label={`Add WIP item to ${col.evaluator.evaluatorId}`}
            size="sm"
            onClick={() => onAddWip(col.evaluator.evaluatorId)}
          >
            <Plus size={14} aria-hidden />
          </IconButton>
        ) : null}
      </div>
      <div className={styles.tally}>
        doing {tally('doing')} · queued {tally('queued')} · done {tally('done')}
      </div>
      {items.length === 0 ? (
        <div className={styles.emptyCol}>
          No WIP items
          {canWrite ? (
            <Button variant="ghost" size="sm" onClick={() => onAddWip(col.evaluator.evaluatorId)}>
              Add a WIP item
            </Button>
          ) : null}
        </div>
      ) : (
        <ul className={styles.cards}>
          {items.map((it) => (
            <li key={it.docId || it.wipId}>
              <WIPCard item={it} canWrite={canWrite} onTransition={onTransition} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Per-evaluator WIP columns. Status transitions are optimistic (parent);
    the evaluator column itself never moves — the server locks it. */
export function WIPBoard({ columns, canWrite, onTransition, onAddWip, onAddEvaluator }: WIPBoardProps) {
  const list = columns ?? [];
  if (list.length === 0) {
    return (
      <EmptyState
        icon={<Columns3 size={20} aria-hidden />}
        title="No WIP board yet"
        description={
          canWrite
            ? 'The board has one column per evaluator — add the first evaluator to start tracking work.'
            : 'The project owner has not defined evaluators yet.'
        }
        action={canWrite ? <Button onClick={onAddEvaluator}>Add evaluator</Button> : undefined}
      />
    );
  }
  return (
    <section className={styles.board} aria-label="WIP board">
      <div className={styles.head}>
        <span className="ds-eyebrow">WIP board</span>
        <Badge tone="default">{list.length} columns</Badge>
      </div>
      <div className={styles.columns} role="list">
        {list.map((col) => (
          <div role="listitem" key={col.evaluator.evaluatorId} className={styles.columnWrap}>
            <Column col={col} canWrite={canWrite} onTransition={onTransition} onAddWip={onAddWip} />
          </div>
        ))}
      </div>
    </section>
  );
}
