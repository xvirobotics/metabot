import type { ReactNode } from 'react';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { Skeleton } from './Skeleton';
import styles from './AsyncState.module.css';

export interface AsyncStateProps<T = unknown> {
  loading?: boolean;
  error?: Error | string | null;
  /** true → default empty state; a ReactNode → rendered as custom empty. */
  empty?: boolean | ReactNode;
  onRetry?: () => void;
  data?: T;
  children: ReactNode | ((data: T | undefined) => ReactNode);
}

/**
 * One wrapper for the three async states every view used to hand-roll:
 * loading (Skeleton rows) / error (what·why·how + retry) / empty.
 * Resolved content is `children` (or a function of `data`).
 */
export function AsyncState<T = unknown>({
  loading = false,
  error = null,
  empty = false,
  onRetry,
  data,
  children,
}: AsyncStateProps<T>) {
  if (loading) {
    return (
      <div className={styles.loading} aria-busy="true">
        <Skeleton lines={3} />
      </div>
    );
  }

  if (error) {
    const message = error instanceof Error ? error.message : String(error);
    return (
      <div className={styles.error} role="alert">
        {/* what happened · why · what to do · action (§5.8 error template) */}
        <p className={styles.errorWhat}>{message}</p>
        <p className={styles.errorWhy}>The request could not be completed, so nothing on this view was updated.</p>
        <p className={styles.errorHow}>Check your connection, then try again.</p>
        {onRetry ? (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        ) : null}
      </div>
    );
  }

  if (empty) {
    return typeof empty === 'boolean' ? (
      <EmptyState
        title="Nothing here yet"
        description="When there is something to show, it will appear here."
      />
    ) : (
      <>{empty}</>
    );
  }

  if (typeof children === 'function') return <>{children(data)}</>;
  return <>{children}</>;
}
