import { cn } from '@/lib/utils';

export type BadgeVariant =
  | 'content-md'
  | 'content-html'
  | 'vis-private'
  | 'vis-published'
  | 'vis-shared'
  | 'status-ok'
  | 'status-warn'
  | 'status-danger'
  | 'status-terminated'
  | 'status-unknown'
  | 'status-running'
  | 'violet'
  | 'neutral';

const VARIANT_STYLES: Record<BadgeVariant, string> = {
  'content-md': 'text-2 border-[var(--border-subtle)] bg-[var(--bg-2)]',
  'content-html': 'text-2 border-[var(--border-subtle)] bg-[var(--bg-2)]',
  'vis-private': 'text-3 border-[var(--border-subtle)] bg-[var(--bg-2)]',
  'vis-published': 'text-1 border-[var(--border-subtle)] bg-[var(--bg-2)]',
  'vis-shared': 'text-ok border-transparent bg-[var(--ok-soft)]',
  'status-ok': 'text-ok border-transparent bg-[var(--ok-soft)]',
  'status-warn': 'text-warn border-transparent bg-[var(--warn-soft)]',
  'status-danger': 'text-danger border-transparent bg-[var(--danger-soft)]',
  'status-terminated': 'text-terminated border-transparent bg-[var(--terminated-soft)]',
  'status-unknown': 'text-unknown border-transparent bg-[var(--unknown-soft)]',
  'status-running': 'text-1 border-[var(--border-subtle)] bg-[var(--running-soft)]',
  violet: 'text-2 border-[var(--border-subtle)] bg-[var(--bg-2)]',
  neutral: 'text-2 border-[var(--border-subtle)] bg-[var(--bg-2)]',
};

const DOT_COLOR: Partial<Record<BadgeVariant, string>> = {
  'status-ok': 'var(--ok)',
  'status-warn': 'var(--warn)',
  'status-danger': 'var(--danger)',
  'status-terminated': 'var(--terminated)',
  'status-unknown': 'var(--unknown)',
  'status-running': 'var(--running)',
};

export default function Badge({
  variant,
  children,
  className,
}: {
  variant: BadgeVariant;
  children?: React.ReactNode;
  className?: string;
}) {
  const dotBg = DOT_COLOR[variant];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-1.5 py-0.5 text-[11px] font-medium leading-none whitespace-nowrap',
        VARIANT_STYLES[variant],
        className,
      )}
    >
      {dotBg && (
        <span
          className={cn(
            'inline-block h-1.5 w-1.5 rounded-full',
            variant === 'status-running' && 'motion-safe:animate-[pulse-glow_1.8s_ease-out_infinite]',
          )}
          style={{ background: dotBg }}
        />
      )}
      {children}
    </span>
  );
}
