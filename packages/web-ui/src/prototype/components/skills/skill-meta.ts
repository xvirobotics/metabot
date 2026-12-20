import type { SkillVisibility } from '@/data/mock';
import type { BadgeVariant } from '@/components/shared/Badge';

/** Skills 页共享的可见性元信息（徽标变体 / 图标块配色） */

export const VIS_META: Record<
  SkillVisibility,
  {
    label: string;
    badge: BadgeVariant;
    /** 图标块底色 */
    iconBg: string;
    /** 图标块文字色 */
    iconColor: string;
  }
> = {
  published: {
    label: '已发布',
    badge: 'vis-published',
    iconBg: 'var(--accent-soft)',
    iconColor: 'var(--accent)',
  },
  shared: {
    label: '共享',
    badge: 'vis-shared',
    iconBg: 'rgba(52,211,153,0.10)',
    iconColor: 'var(--ok)',
  },
  private: {
    label: '私有',
    badge: 'vis-private',
    iconBg: 'var(--bg-3)',
    iconColor: 'var(--text-3)',
  },
};

/** slug → 2 字母缩写，如 web-scraper → WS */
export function skillAbbrev(name: string): string {
  const parts = name.split('-').filter(Boolean);
  if (parts.length >= 2) return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}
