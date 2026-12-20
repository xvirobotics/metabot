import { useState } from 'react';
import { motion } from 'framer-motion';
import type { Variants } from 'framer-motion';
import { Check, Copy } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '@/lib/utils';
import { formatDisplayName } from '@/lib/display-name';
import type { Skill } from '@/data/mock';
import { Avatar, Badge, useToast, useSpotlight } from '@/components/shared';
import { springGentle } from '@/lib/motion';
import SkillIcon from './SkillIcon';
import { VIS_META } from './skill-meta';

/**
 * SkillCard — 技能卡 V2（upgrade-pages §4）
 * matte 材质 + highlight-inset + Spotlight 跟随光（§1 S3）；图标块 44px +
 * hover glow-sm；slug 保留 mono 15px/500；hover 时底边浮现真实安装命令。
 * 已发布技能左上角有 Published 微光点（grad-accent + glow-sm，静态）。
 * compact 变体用于详情页「相关技能」（描述 1 行、无 hover 安装行）。
 */
export default function SkillCard({
  skill,
  compact = false,
  variants,
  className,
}: {
  skill: Skill;
  compact?: boolean;
  variants?: Variants;
  className?: string;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const meta = VIS_META[skill.visibility];
  const installCmd = `metabot skills install ${skill.name}`;
  const { ref, onPointerMove } = useSpotlight<HTMLDivElement>();

  const open = () => navigate(`/skills/${skill.name}`);

  const copyInstall = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(installCmd);
    } catch {
      /* clipboard 不可用时静默 */
    }
    setCopied(true);
    toast('命令已复制');
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <motion.div
      ref={ref}
      onPointerMove={onPointerMove}
      layout="position"
      variants={variants}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
      whileHover={{ y: -2 }}
      transition={springGentle}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter') open();
      }}
      tabIndex={0}
      role="link"
      aria-label={`技能 ${skill.name}`}
      className={cn(
        'xvi-panel xvi-panel-interactive group relative flex cursor-pointer flex-col overflow-hidden p-4',
        'focus-visible:outline-none',
        compact ? '' : 'h-[176px]',
        className,
      )}
    >
      {/* 顶部行：图标块 + 名称 + 可见性徽标 */}
      <div className="flex items-center gap-3">
        <SkillIcon
          name={skill.name}
          visibility={skill.visibility}
          size={44}
          className="transition-shadow duration-200 group-hover:shadow-[var(--glow-sm)]"
        />
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-1">
          {skill.name}
        </span>
        <Badge variant={meta.badge}>{meta.label}</Badge>
      </div>

      {/* 描述 */}
      <p className={cn('mt-2.5 text-[13px] leading-relaxed text-2', compact ? 'line-clamp-1' : 'line-clamp-2')}>
        {skill.description
          .replace(/^(Use when|Trigger when|Invoke when)\s+(the user\s+)?/i, '')
          .replace(/^\w/, (ch) => ch.toUpperCase())}
      </p>

      <div className="flex-1" />

      {/* 底部行：版本 pill + 归属 Bot + 标签 chips */}
      <div className="flex items-center gap-2.5">
        <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-1.5 py-0.5 font-mono text-[11px] leading-none text-2 shadow-[var(--highlight-inset)]">
          v{skill.version}
        </span>
        <span className="flex min-w-0 items-center gap-1.5" title={skill.ownerBot}>
          <Avatar id={skill.ownerBot} type="agent" size={16} />
          <span className="truncate text-[12px] text-2">{formatDisplayName(skill.ownerBot, skill.ownerBot)}</span>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {skill.tags.slice(0, 2).map((t) => (
            <span
              key={t}
              className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[11px] leading-none text-3"
            >
              {t}
            </span>
          ))}
          {!compact && (
            <button
              type="button"
              onClick={copyInstall}
              title={`复制安装命令：${installCmd}`}
              aria-label={`复制 ${skill.name} 安装命令`}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-0)] px-1.5 text-[11px] text-2 transition-colors hover:border-[var(--border-strong)] hover:text-1"
            >
              {copied ? <Check size={11} className="text-ok" /> : <Copy size={11} />}
              <span>{copied ? '已复制' : '安装'}</span>
            </button>
          )}
        </span>
      </div>

      {/* hover 浮现：真实 metabot 安装命令 */}
      {!compact && (
        <div
          className={cn(
            'absolute inset-x-0 bottom-0 flex h-8 items-center gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-1)] px-4',
            'translate-y-1 opacity-0 transition-all duration-200 group-hover:translate-y-0 group-hover:opacity-100',
          )}
        >
          <span className="font-mono text-[12px] text-3">
            <span className="text-accent">$</span> {installCmd}
          </span>
          <button
            onClick={copyInstall}
            aria-label="复制安装命令"
            className="ml-auto flex h-5 w-5 items-center justify-center rounded text-3 transition-all duration-150 hover:scale-[1.15] hover:text-1"
          >
            {copied ? <Check size={12} className="text-ok" /> : <Copy size={12} />}
          </button>
        </div>
      )}
    </motion.div>
  );
}
