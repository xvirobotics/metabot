import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { easeOutExpo } from '@/lib/motion';

/**
 * StatChip / DataFigure — V2 统计数字块（design.md §4.3 / §8）
 * 大数字 Space Grotesk 700 + tabular-nums；眉题 eyebrow 规格；
 * count-up 700ms easeOutExpo（V1 线性 → V2 先快后缓）；
 * hover 数字下方 2px grad-accent 短线 scaleX 0→1。
 * 可选 gradient（hero 级数字）与 delta 增减箭头。
 */

function useCountUp(target: number, duration = 700, delay = 0): number {
  const [value, setValue] = useState(0);
  const raf = useRef(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    if (reduce) {
      setValue(target);
      return;
    }
    let start: number | null = null;
    const timer = window.setTimeout(() => {
      const tick = (t: number) => {
        if (start === null) start = t;
        const p = Math.min((t - start) / duration, 1);
        // easeOutExpo：先快后缓
        const eased = p >= 1 ? 1 : 1 - Math.pow(2, -10 * p);
        setValue(Math.round(target * eased));
        if (p < 1) raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
    }, delay);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf.current);
    };
  }, [target, duration, delay, reduce]);
  return value;
}

export default function StatChip({
  label,
  value,
  color = 'text-1',
  pulse = false,
  pulseColor = 'var(--accent)',
  delay = 0,
  gradient = false,
  delta,
  className,
}: {
  label: string;
  value: number;
  /** tailwind 颜色类，如 text-accent / text-violet / text-ok */
  color?: string;
  /** 是否显示脉冲点 */
  pulse?: boolean;
  pulseColor?: string;
  delay?: number;
  /** hero 级数字：aurora gradient text（§4.3，仅首页 4 个主统计使用） */
  gradient?: boolean;
  /** 增减量徽标，如 { direction: 'up', text: '+20%' } → ▲ ok 色 12px Inter 600 */
  delta?: { direction: 'up' | 'down'; text: string };
  className?: string;
}) {
  const display = useCountUp(value, 700, delay);
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, delay: delay / 1000, ease: easeOutExpo }}
      className={cn('group/stat flex flex-col gap-1', className)}
    >
      <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-3">
        {pulse && (
          <span className="relative inline-flex h-1.5 w-1.5">
            <span
              className="absolute inset-0 rounded-full animate-pulse-ring"
              style={{ background: pulseColor }}
            />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full" style={{ background: pulseColor }} />
          </span>
        )}
        {label}
      </span>
      <span className="relative inline-flex items-baseline gap-2 self-start">
        <span
          className={cn('data-num text-[28px] leading-none', gradient ? 'gradient-text' : color)}
        >
          {display.toLocaleString()}
        </span>
        {delta && (
          <span
            className={cn(
              'text-[12px] font-semibold',
              delta.direction === 'up' ? 'text-ok' : 'text-danger',
            )}
          >
            {delta.direction === 'up' ? '▲' : '▼'} {delta.text}
          </span>
        )}
        {/* hover 显现的 2px 渐变短线 */}
        <span
          aria-hidden
          className="absolute -bottom-1.5 left-0 h-[2px] w-full origin-left scale-x-0 rounded-full transition-transform duration-200 group-hover/stat:scale-x-100"
          style={{ background: 'var(--grad-accent)' }}
        />
      </span>
    </motion.div>
  );
}
