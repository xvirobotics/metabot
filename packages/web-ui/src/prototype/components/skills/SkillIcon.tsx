import { cn } from '@/lib/utils';
import type { SkillVisibility } from '@/data/mock';
import { skillAbbrev } from './skill-meta';

/**
 * SkillIcon — 技能字母块图标（skills.md §3 / skill-detail.md §1）
 * 圆角 8px 方块 + 2 字母 mono 缩写，底色按可见性变化。
 */
const ICON_PALETTE = [
  { bg: 'rgba(29, 155, 240, 0.12)', color: '#0b72d0' },
  { bg: 'rgba(99, 102, 241, 0.12)', color: '#4f46e5' },
  { bg: 'rgba(13, 148, 136, 0.12)', color: '#0f766e' },
  { bg: 'rgba(139, 92, 246, 0.12)', color: '#6d28d9' },
  { bg: 'rgba(14, 165, 233, 0.12)', color: '#0369a1' },
  { bg: 'rgba(71, 85, 105, 0.12)', color: '#475569' },
];

function hashIndex(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % ICON_PALETTE.length;
}

export default function SkillIcon({
  name,
  visibility,
  size = 40,
  className,
}: {
  name: string;
  visibility: SkillVisibility;
  size?: number;
  className?: string;
}) {
  const palette = visibility === 'private' ? ICON_PALETTE[5] : ICON_PALETTE[hashIndex(name)];
  return (
    <div
      className={cn('flex shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)]', className)}
      style={{
        width: size,
        height: size,
        background: palette.bg,
      }}
      aria-hidden
    >
      <span
        className="font-mono font-semibold leading-none"
        style={{ color: palette.color, fontSize: size * 0.32 }}
      >
        {skillAbbrev(name)}
      </span>
    </div>
  );
}
