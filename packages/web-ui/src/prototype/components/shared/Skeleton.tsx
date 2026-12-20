import { cn } from '@/lib/utils';

/** Skeleton — V2 极光 shimmer（§6.4，1.8s 更慢更沉稳；reduced-motion 静态） */
export default function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton', className)} />;
}
