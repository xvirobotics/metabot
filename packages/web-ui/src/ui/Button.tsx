import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from './cn';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'destructive';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/**
 * Design-system button. Variants/sizes travel as data-* attributes so the
 * CSS module carries one class and the DOM stays inspectable
 * (`.button[data-variant='primary']`).
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', type = 'button', className, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      data-variant={variant}
      data-size={size}
      className={cn(styles.button, className)}
      {...props}
    />
  );
});
