import { useMemo } from 'react';
import { cn } from '@/lib/utils';

/**
 * Avatar — 蓝色系明亮头像（用户圆形 / Agent 圆角方形）
 */
const PALETTE = [
  '#1D9BF0',
  '#3B82F6',
  '#6366F1',
  '#0EA5E9',
  '#2563EB',
  '#7856FF',
  '#0284C7',
  '#4F46E5',
];

function hash(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export default function Avatar({
  id,
  type = 'user',
  size = 32,
  online,
  className,
}: {
  /** 邮箱或名称 */
  id: string;
  type?: 'user' | 'agent';
  size?: number;
  /** 在线状态点 */
  online?: boolean;
  className?: string;
}) {
  const bg = useMemo(() => PALETTE[hash(id) % PALETTE.length], [id]);
  const initial =
    type === 'agent'
      ? id.replace(/^metabot-/, '').slice(0, 1).toUpperCase() || 'A'
      : id.slice(0, 1).toUpperCase() || '?';

  return (
    <span
      className={cn(
        'relative inline-flex shrink-0',
        type === 'agent' ? 'rounded-md' : 'rounded-full',
        className,
      )}
    >
      <span
        className={cn(
          'flex shrink-0 items-center justify-center font-medium text-white select-none',
          type === 'agent' ? 'rounded-md' : 'rounded-full',
        )}
        style={{
          width: size,
          height: size,
          backgroundColor: bg,
          fontSize: Math.max(10, Math.round(size * 0.4)),
          lineHeight: 1,
        }}
        aria-label={id}
      >
        {initial}
      </span>
      {online && (
        <span
          aria-hidden
          className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-0)] bg-[var(--ok)]"
        />
      )}
    </span>
  );
}
