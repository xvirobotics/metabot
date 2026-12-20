import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * GlowButton — Solid matte primary CTA button (zero framer-motion or neon glow).
 */
export default function GlowButton({
  variant = 'accent',
  magnetic: _magnetic = false,
  className,
  children,
  onClick,
  disabled,
  type = 'button',
}: {
  variant?: 'accent' | 'danger';
  magnetic?: boolean;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  void _magnetic;
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-[13px] font-medium transition-opacity active:scale-[0.99]',
        variant === 'danger'
          ? 'bg-[var(--danger)] text-white hover:opacity-90'
          : 'bg-[var(--accent)] text-[var(--accent-fg)] hover:opacity-88',
        disabled && 'cursor-not-allowed opacity-45',
        className,
      )}
    >
      {children}
    </button>
  );
}
