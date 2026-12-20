import { Inbox } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * EmptyState — Quiet minimal empty state without radar animations or framer-motion.
 */
export default function EmptyState({
  title,
  description,
  action,
  size: _size,
  className,
}: {
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
  size?: number;
  className?: string;
}) {
  void _size;
  return (
    <div className={cn('flex flex-col items-center justify-center py-14 text-center', className)}>
      <div className="flex h-11 w-11 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] text-[var(--accent-ink)]">
        <Inbox size={20} strokeWidth={1.75} />
      </div>
      <h3 className="mt-4 text-[15px] font-semibold text-1">{title}</h3>
      {description && <p className="mt-1.5 max-w-[340px] text-[13px] leading-relaxed text-3">{description}</p>}
      {action && (
        <button
          type="button"
          onClick={action.onClick}
          className="xvi-btn-primary mt-4 h-8 px-3.5 text-[12.5px]"
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
