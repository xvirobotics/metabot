import { cn } from '@/lib/utils';

/**
 * PageSkeleton — 路由级加载占位：页头 + 指标卡 + 内容块，与真实页面版式一致，避免空白闪烁。
 */
export default function PageSkeleton({ variant = 'page', className }: { variant?: 'page' | 'split'; className?: string }) {
  if (variant === 'split') {
    return (
      <div role="status" aria-label="加载中" className={cn('flex h-[100dvh] w-full', className)}>
        <div className="hidden w-[264px] shrink-0 flex-col gap-2 border-r border-[var(--border-subtle)] p-3 lg:flex">
          <div className="skeleton h-9 w-full rounded-full" />
          {Array.from({ length: 9 }).map((_, i) => (
            <div key={i} className="skeleton h-7" style={{ width: `${88 - (i % 4) * 12}%` }} />
          ))}
        </div>
        <div className="flex-1 px-10 py-12">
          <div className="mx-auto max-w-[720px]">
            <div className="skeleton h-8 w-2/3" />
            <div className="skeleton mt-4 h-4 w-1/3" />
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton mt-4 h-4" style={{ width: `${96 - (i % 3) * 14}%` }} />
            ))}
          </div>
        </div>
      </div>
    );
  }
  return (
    <div role="status" aria-label="加载中" className={cn('mx-auto w-full max-w-[1320px] px-4 py-8 sm:px-6', className)}>
      <div className="skeleton h-4 w-24" />
      <div className="skeleton mt-3 h-8 w-56" />
      <div className="skeleton mt-3 h-4 w-80 max-w-full" />
      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="skeleton h-[92px] rounded-xl" />
        ))}
      </div>
      <div className="skeleton mt-6 h-[360px] rounded-xl" />
    </div>
  );
}
