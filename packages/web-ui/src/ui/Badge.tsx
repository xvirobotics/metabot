import type { HTMLAttributes } from 'react';
import { cn } from './cn';
import styles from './Badge.module.css';

export type BadgeTone = 'default' | 'success' | 'warning' | 'error' | 'info' | 'outline';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  /** Show a status dot. Status still rides on the label text — hue is
      never the only signal (§3.1 hard rule). */
  dot?: boolean;
}

/** Status/label chip in the xs grade. */
export function Badge({ tone = 'default', dot = false, className, children, ...props }: BadgeProps) {
  return (
    <span data-tone={tone} className={cn(styles.badge, className)} {...props}>
      {dot ? <span className={styles.dot} aria-hidden /> : null}
      {children}
    </span>
  );
}
