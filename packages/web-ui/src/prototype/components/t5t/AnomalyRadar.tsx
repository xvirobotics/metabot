import { motion } from 'framer-motion';
import { Clock, OctagonAlert, ShieldAlert, Target, UserX } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Badge, STATUS_LABEL } from '@/components/shared';
import { cn } from '@/lib/utils';
import type { AnomalyGroup } from '@/data/t5t';
import { cappedStagger } from '@/lib/motion';

/**
 * 异常专区 ANOMALY RADAR — 五类异常自动侦测卡组（横向滚动）。
 * danger 组卡有极轻微红色边框呼吸（2.4s 循环，reduced-motion 全局降级）。
 */

const GROUP_ICON: Record<AnomalyGroup['id'], LucideIcon> = {
  noOwner: UserX,
  stalled: Clock,
  terminationRisk: OctagonAlert,
  noGoal: Target,
  blockerStalled: ShieldAlert,
};

const TONE_TEXT: Record<AnomalyGroup['tone'], string> = {
  danger: 'text-danger',
  warn: 'text-warn',
};

function GroupBlock({ group, index }: { group: AnomalyGroup; index: number }) {
  const navigate = useNavigate();
  const Icon = GROUP_ICON[group.id];
  if (group.projects.length === 0) return null;
  return (
    <div className="min-w-0">
      <div
        className={cn(
          'flex items-center gap-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.12em]',
          TONE_TEXT[group.tone],
        )}
      >
        <Icon size={13} />
        {group.label}
        <span className="text-3">· {group.projects.length}</span>
      </div>
      <div className="mt-2.5 flex gap-2.5 overflow-x-auto pb-1">
        {group.projects.map((p, i) => (
          <motion.button
            key={`${group.id}-${p.slug}`}
            initial={{ opacity: 0, x: 24 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{ duration: 0.25, delay: cappedStagger(index, 0.02, 4) + cappedStagger(i) }}
            onClick={() => navigate(`/t5t/${p.slug}`)}
            className={cn(
              'w-[200px] shrink-0 cursor-pointer rounded-xl border bg-[var(--bg-2)] p-3 text-left transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-[var(--border-strong)]',
              group.tone === 'danger'
                ? 'border-[rgba(248,113,113,0.3)] motion-safe:animate-[breathe-danger_2.4s_ease-in-out_infinite]'
                : 'border-[var(--border-subtle)]',
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[13px] font-medium text-1">{p.name}</span>
            </div>
            <div className="mt-2">
              <Badge variant={`status-${p.status}`}>{STATUS_LABEL[p.status]}</Badge>
            </div>
            <div className="mt-2 truncate font-mono text-[11px] text-3" title={group.reason(p)}>
              {group.reason(p)}
            </div>
          </motion.button>
        ))}
      </div>
    </div>
  );
}

export default function AnomalyRadar({ groups }: { groups: AnomalyGroup[] }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: 0.4 }}
      className="mt-12"
    >
      <div className="hud-label" style={{ color: 'var(--danger)' }}>
        {'// ANOMALY RADAR'}
      </div>
      <div className="mt-2 flex items-baseline gap-3">
        <h2 className="font-display text-[19px] font-semibold tracking-tight text-1">异常项目</h2>
        <span className="text-[12px] text-2">五类异常自动侦测，需尽快处理</span>
      </div>
      <div className="mt-5 flex flex-col gap-6">
        {groups.map((g, i) => (
          <GroupBlock key={g.id} group={g} index={i} />
        ))}
      </div>
    </motion.section>
  );
}
