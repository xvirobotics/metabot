import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Eyebrow — V2 区块眉题（design.md §4.1 / §8）
 * `▍` accent 竖块 + Inter 600 11px uppercase +0.16em text-3；
 * 右侧可挂 mono 计数（如 `50 / 1,284`，合法数据）；bare 去除竖块。
 *
 * @example
 * <Eyebrow count="50 / 1,284">RECENT MEMORY</Eyebrow>
 */
export default function Eyebrow({
  children,
  bare = false,
  count,
  className,
}: {
  children: ReactNode;
  /** 去掉 ▍ 竖块（侧栏分组眉题等密集场景） */
  bare?: boolean;
  /** 右侧 mono 计数（路径/数量类真数据） */
  count?: string;
  className?: string;
}) {
  return (
    <span className={cn('eyebrow', bare && 'eyebrow--bare', className)}>
      {children}
      {count && (
        <span className="font-mono text-[11px] normal-case tracking-normal text-3">{count}</span>
      )}
    </span>
  );
}
