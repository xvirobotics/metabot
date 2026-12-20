import { Tooltip } from '../ui';
import styles from './CollaboratorChips.module.css';

export interface CollaboratorChipsProps {
  collaborators?: string[];
  label?: string;
}

/** Stacked initial-avatar chips; each chip's Tooltip carries the full @name. */
export function CollaboratorChips({ collaborators = [], label = 'shared agents' }: CollaboratorChipsProps) {
  const agents = [...new Set(collaborators.map((agent) => agent.trim()).filter(Boolean))];
  if (agents.length === 0) return null;

  return (
    <ul className={styles.chips} aria-label={label}>
      {agents.map((agent) => (
        <li key={agent} className={styles.item}>
          <Tooltip content={`@${agent}`} side="bottom" delayDuration={200}>
            {/* span + tabIndex so keyboard focus also reveals the tooltip */}
            <span className={styles.chip} tabIndex={0} aria-label={`@${agent}`}>
              {agent.slice(0, 1).toUpperCase()}
            </span>
          </Tooltip>
        </li>
      ))}
    </ul>
  );
}
