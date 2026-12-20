import { motion } from 'framer-motion';
import { cn } from '@/lib/utils';
import type { T5TTimelineType } from '@/data/t5t';

/**
 * T5T 时间线条目 — 与共享 TimelineItem 同视觉语言，额外支持 danger 红点（瓶颈事件）。
 * 点颜色：评论青 / 变更黄 / 完成绿 / 提问紫 / 瓶颈红。
 */

const TYPE_COLOR: Record<T5TTimelineType, string> = {
  comment: 'var(--accent)',
  change: 'var(--warn)',
  done: 'var(--ok)',
  question: 'var(--agent-violet)',
  danger: 'var(--danger)',
};

export default function T5TTimelineItem({
  type,
  time,
  children,
  last = false,
  className,
}: {
  type: T5TTimelineType;
  /** mono 时间标签，如 09:12 / 昨天 */
  time: string;
  children: React.ReactNode;
  last?: boolean;
  className?: string;
}) {
  const color = TYPE_COLOR[type];
  return (
    <motion.div
      initial={{ opacity: 0, x: -12 }}
      whileInView={{ opacity: 1, x: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.3 }}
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
            transition={{ duration: 0.6, ease: 'easeOut' }}
            className="mt-1 w-px flex-1 origin-top"
            style={{ background: 'var(--border-subtle)' }}
          />
        )}
      </div>
      <div className="min-w-0 flex-1 pb-6">
        <div className="font-mono text-[11px] text-3">{time}</div>
        <div className="mt-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3.5 py-2.5 text-[13px] text-2 transition-colors hover:border-[var(--border-strong)]">
          {children}
        </div>
      </div>
    </motion.div>
  );
}
