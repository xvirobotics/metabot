import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import { easeOutExpo } from '@/lib/motion';
import { useSpotlight } from '@/lib/useSpotlight';

/**
 * TimelineItem — V2（design.md §8 / T5T delta.7）
 * 竖线改 2px 纵向渐变（accent 35% → slate 8%）；状态点带 glow；
 * 条目卡 matte + highlight-inset + spotlight-lite；进场竖线 scaleY 0→1。
 */

export type TimelineType = 'comment' | 'change' | 'done' | 'question';

const TYPE_COLOR: Record<TimelineType, string> = {
  comment: 'var(--accent)',
  change: 'var(--warn)',
  done: 'var(--ok)',
  question: 'var(--accent-3)',
};

export default function TimelineItem({
  type,
  time,
  children,
  last = false,
  className,
}: {
  type: TimelineType;
  /** mono 时间标签，如 09:12 / 昨天 */
  time: string;
  children: React.ReactNode;
  last?: boolean;
  className?: string;
}) {
  const color = TYPE_COLOR[type];
  const { ref, onPointerMove } = useSpotlight<HTMLDivElement>();
  return (
    <motion.div
      initial={{ opacity: 0, x: -12 }}
      whileInView={{ opacity: 1, x: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.3, ease: easeOutExpo }}
      className={cn('relative flex gap-4', className)}
    >
      <div className="flex w-3 shrink-0 flex-col items-center">
        <span
          className="mt-1.5 inline-block h-2 w-2 rounded-full"
          style={{ background: color, boxShadow: `0 0 8px ${color}` }}
        />
        {!last && (
          <motion.span
            initial={{ scaleY: 0 }}
            whileInView={{ scaleY: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.7, ease: easeOutExpo }}
            className="mt-1 w-[2px] flex-1 origin-top rounded-full"
            style={{
              background:
                'linear-gradient(180deg, rgba(34,211,238,0.35), rgba(148,163,184,0.08))',
            }}
          />
        )}
      </div>
      <div className="min-w-0 flex-1 pb-6">
        <div className="font-mono text-[11px] text-3">{time}</div>
        <div
          ref={ref}
          onPointerMove={onPointerMove}
          className="spotlight spotlight-lite mt-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3.5 py-2.5 text-[13px] text-2 shadow-highlight-inset transition-colors hover:border-[var(--border-strong)]"
        >
          {children}
        </div>
      </div>
    </motion.div>
  );
}
