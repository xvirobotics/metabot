import type { HTMLAttributes } from 'react';
import { cn } from './cn';
import styles from './Kbd.module.css';

/** Keyboard shortcut hint — renders <kbd> (⌘K, /, g m …). */
export function Kbd({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <kbd className={cn(styles.kbd, className)} {...props} />;
}
