import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from './cn';
import styles from './IconButton.module.css';

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & {
  /** Icon-only buttons have no visible text — an accessible name is mandatory. */
  'aria-label': string;
  variant?: 'ghost' | 'secondary';
  size?: 'sm' | 'md';
};

/** Square icon-only button; aria-label is a required prop by design. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { variant = 'ghost', size = 'md', type = 'button', className, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      data-variant={variant}
      data-size={size}
      className={cn(styles.iconButton, className)}
      {...props}
    />
  );
});
