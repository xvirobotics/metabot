import { TriangleAlert } from 'lucide-react';
import { Link } from 'react-router';
import type { AnomalyItem, AnomalyReason } from '../../lib/api';
import { formatRelative } from '../../lib/format';
import { Badge, type BadgeTone } from '../../ui';
import styles from './AnomalyZone.module.css';

/* The board payload has always carried `anomalies`; the legacy UI dropped the
   field on the floor and this component was never imported (redesign §A).
   Mounted at the top of the board — one glance answers "what is stuck". */

const TONE: Record<AnomalyReason, BadgeTone> = {
  kill_red: 'error',
  no_owner: 'error',
  stale: 'warning',
  stale_bottleneck: 'warning',
  no_goal: 'warning',
  no_evaluator: 'warning',
};

const REASON_LABEL: Record<AnomalyReason, string> = {
  no_owner: 'no owner',
  stale: 'stale',
  kill_red: 'kill criteria hit',
  no_goal: 'no goal',
  no_evaluator: 'no evaluator',
  stale_bottleneck: 'stale bottleneck',
};

export function AnomalyZone({ items }: { items: AnomalyItem[] }) {
  // Healthy board = no zone at all. Anomalies are an exception surface, not
  // an action surface, so there is no empty state to invite a click into.
  if (items.length === 0) return null;
  return (
    <section className={styles.zone} aria-label="Project anomalies">
      <div className={styles.head}>
        <span className="ds-eyebrow">Anomalies</span>
        <Badge tone="error">{items.length}</Badge>
      </div>
      <ul className={styles.list}>
        {items.map((a) => (
          <li key={`${a.project}:${a.reason}`}>
            <Link to={`/t5t/${encodeURIComponent(a.project)}`} className={styles.card}>
              <span className={styles.cardHead}>
                <TriangleAlert size={14} aria-hidden className={styles.icon} />
                <span className={styles.project}>{a.project}</span>
                <Badge tone={TONE[a.reason]}>{REASON_LABEL[a.reason]}</Badge>
              </span>
              <span className={styles.detail}>{a.detail}</span>
              {a.lastPush ? (
                <span className={styles.lastPush}>last push {formatRelative(a.lastPush)}</span>
              ) : (
                <span className={styles.lastPush}>never pushed</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
