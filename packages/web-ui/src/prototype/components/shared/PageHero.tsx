import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * PageHero — Clean editorial page header
 */
export default function PageHero({
  eyebrow: _eyebrow,
  title,
  description,
  figures,
  children,
  className,
}: {
  eyebrow?: string;
  title: ReactNode;
  description?: string;
  figures?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5', className)}>
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-[26px] font-semibold leading-[1.2] tracking-[-0.02em] text-1">
            {title}
          </h1>
          {description && (
            <p className="mt-1.5 max-w-[620px] text-[13.5px] leading-relaxed text-2">
              {description}
            </p>
          )}
        </div>
        {figures && <div className="flex shrink-0 flex-wrap items-start gap-7">{figures}</div>}
      </div>
      {children && <div>{children}</div>}
    </div>
  );
}
