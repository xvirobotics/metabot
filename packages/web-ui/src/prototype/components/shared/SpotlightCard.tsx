import type { CSSProperties, ReactNode } from 'react';
import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { springGentle } from '@/lib/motion';
import { useSpotlight } from '@/lib/useSpotlight';

/**
 * SpotlightCard — S3 跟随光交互卡（design.md §1 S3 / §6.5）
 * 全站可点击卡片的统一 hover 语言：spotlight 径向光 + 1px 边框提亮跟随指针，
 * hover translateY(-2px) springGentle（lift 可关闭）。
 *
 * @example
 * <SpotlightCard variant="violet" onClick={…} className="p-4">…</SpotlightCard>
 * <SpotlightCard lite lift={false}>列表行</SpotlightCard>
 */
export default function SpotlightCard({
  variant = 'default',
  lite = false,
  lift = true,
  className,
  children,
  onClick,
  style,
}: {
  /** Agent 域用 violet */
  variant?: 'default' | 'violet';
  /** 列表行版：半径 180px、低透明度，避免整屏扫光 */
  lite?: boolean;
  /** hover translateY(-2px)，默认开启 */
  lift?: boolean;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
  style?: CSSProperties;
}) {
  const { ref, onPointerMove } = useSpotlight<HTMLDivElement>();
  return (
    <motion.div
      ref={ref}
      onPointerMove={onPointerMove}
      whileHover={lift ? { y: -2 } : undefined}
      transition={springGentle}
      onClick={onClick}
      className={cn(
        'spotlight',
        variant === 'violet' && 'spotlight--violet',
        lite && 'spotlight-lite',
        onClick && 'cursor-pointer',
        className,
      )}
      style={style}
    >
      {children}
    </motion.div>
  );
}
