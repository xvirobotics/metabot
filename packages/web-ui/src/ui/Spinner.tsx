import { cn } from './cn';
import styles from './Spinner.module.css';

export interface SpinnerProps {
  size?: 'sm' | 'md';
  label?: string;
  className?: string;
}

/** Border spinner (transform-only rotate). */
export function Spinner({ size = 'md', label = 'Loading', className }: SpinnerProps) {
  return (
    <span
      role="status"
      aria-label={label}
      data-size={size}
      className={cn(styles.spinner, className)}
    />
  );
}
