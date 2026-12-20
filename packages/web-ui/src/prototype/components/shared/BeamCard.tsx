import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * BeamCard — S2 光束边框卡（design.md §1 S2）
 * 双层结构：外层 1px padding conic 渐变壳 + 内层实底卡（bg-2 + highlight-inset）。
 *
 * - 静态态（默认）：光束停在 210deg，像「边缘反光」
 * - animated="hover"：hover 时 beam-spin 6s 旋转
 * - animated={true}：常开旋转（全站仅「运行中 Run 卡」一处允许）
 *
 * 每视口动画态光束卡 ≤ 2 张（动画预算 §6.6）。
 * @property 不支持的旧浏览器自动降级为静态渐变边框。
 *
 * @example
 * <BeamCard animated="hover" innerClassName="p-6">…</BeamCard>
 */
export default function BeamCard({
  animated = false,
  className,
  innerClassName,
  children,
  onClick,
  style,
}: {
  animated?: boolean | 'hover';
  className?: string;
  innerClassName?: string;
  children: ReactNode;
  onClick?: () => void;
  style?: CSSProperties;
}) {
  return (
    <div
      className={cn(
        'beam-card',
        animated === true && 'beam-card--animated',
        animated === 'hover' && 'beam-card--hover-animated',
        onClick && 'cursor-pointer',
        className,
      )}
      onClick={onClick}
      style={style}
    >
      <div className={cn('beam-card-inner', innerClassName)}>{children}</div>
    </div>
  );
}
