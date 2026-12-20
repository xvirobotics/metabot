import { cn } from './cn';
import styles from './Skeleton.module.css';

export interface SkeletonProps {
  /** Number of placeholder lines. */
  lines?: number;
  /** CSS width for every line (e.g. '40%'); default full width, last line 60%. */
  width?: string;
  className?: string;
}

/** Loading placeholder lines. Decorative — hidden from assistive tech; the
    wrapping AsyncState exposes aria-busy instead. */
export function Skeleton({ lines = 1, width, className }: SkeletonProps) {
  return (
    <div className={cn(styles.root, className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className={styles.line} style={width ? { width } : undefined} />
      ))}
    </div>
  );
}
