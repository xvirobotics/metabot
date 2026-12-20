import { motion } from 'framer-motion';
import { FileText, Globe, Star } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '@/lib/utils';
import { springBouncy } from '@/lib/motion';
import { useSpotlight } from '@/lib/useSpotlight';
import { relTime } from '@/data/mock';
import type { MemoryDoc } from '@/data/mock';
import Badge from './Badge';

/**
 * DocRow — 文档流行 V2（design.md §8）
 * 分隔线更隐（0.06）；hover = spotlight-lite + 轻底（0.04）+ 标题 accent + 右侧 mono 提亮；
 * 星标 toggle = scale 1→1.35→1 + 微旋 18° springBouncy（§6.5）。
 */
export default function DocRow({
  doc,
  starred,
  onToggleStar,
  compact = false,
  highlight,
  className,
}: {
  doc: MemoryDoc;
  starred?: boolean;
  onToggleStar?: (doc: MemoryDoc) => void;
  /** 紧凑版（搜索页等），行高更矮 */
  compact?: boolean;
  /** 关键词高亮 */
  highlight?: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const { ref, onPointerMove } = useSpotlight<HTMLDivElement>();
  const isStarred = starred ?? doc.starred;

  const renderTitle = () => {
    if (!highlight) return doc.title;
    const idx = doc.title.toLowerCase().indexOf(highlight.toLowerCase());
    if (idx < 0) return doc.title;
    return (
      <>
        {doc.title.slice(0, idx)}
        <mark className="rounded-[3px] bg-accent-soft px-0.5 text-accent">
          {doc.title.slice(idx, idx + highlight.length)}
        </mark>
        {doc.title.slice(idx + highlight.length)}
      </>
    );
  };

  return (
    <div
      ref={ref}
      onPointerMove={onPointerMove}
      onClick={() => navigate(`/memory${doc.path}`)}
      className={cn(
        'spotlight spotlight-lite group flex cursor-pointer items-center gap-3 border-b border-[rgba(148,163,184,0.06)] px-3 transition-colors duration-200 hover:bg-[rgba(148,163,184,0.04)]',
        compact ? 'h-11' : 'h-14',
        className,
      )}
    >
      {onToggleStar ? (
        <motion.button
          whileTap={{ scale: 1.35, rotate: 18 }}
          transition={springBouncy}
          onClick={(e) => {
            e.stopPropagation();
            onToggleStar(doc);
          }}
          aria-label={isStarred ? '取消收藏' : '收藏'}
          className={cn(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded transition-all duration-200',
            isStarred ? 'opacity-100' : 'opacity-100 md:opacity-0 md:group-hover:opacity-100',
          )}
        >
          <Star
            size={15}
            className={cn(
              'transition-colors duration-200',
              isStarred ? 'fill-accent text-accent' : 'text-3 hover:text-2',
            )}
            style={isStarred ? { filter: 'drop-shadow(0 0 4px rgba(34,211,238,0.4))' } : undefined}
          />
        </motion.button>
      ) : (
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[var(--bg-2)] text-3">
          {doc.contentType === 'html' ? <Globe size={13} className="text-[var(--accent-ink)]" /> : <FileText size={13} />}
        </span>
      )}

      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span
          className={cn(
            'truncate font-medium text-1 transition-colors group-hover:text-1',
            compact ? 'text-[13px]' : 'text-[15px]',
          )}
        >
          {renderTitle()}
        </span>
        {!compact && (
          <span className="hidden shrink-0 gap-1.5 md:flex">
            {doc.tags.slice(0, 3).map((t) => (
              <span
                key={t}
                className="rounded-full border border-[var(--border-subtle)] px-2 py-0.5 font-mono text-[11px] leading-none text-3"
              >
                {t}
              </span>
            ))}
          </span>
        )}
      </div>

      {!compact ? (
        <>
          {/* 路径可能 100+ 字符且不可断行：限宽截断，避免把整行/网格撑出视口 */}
          {/* rtl 让省略发生在路径开头，保留最有辨识度的尾部（文档名） */}
          <span
            title={doc.path}
            style={{ direction: 'rtl' }}
            className="hidden min-w-0 max-w-[240px] shrink truncate font-mono text-[12px] text-3 transition-colors group-hover:text-2 lg:inline-block xl:max-w-[320px]"
          >
            {doc.path}
          </span>
        </>
      ) : null}
      <Badge variant={doc.contentType === 'md' ? 'content-md' : 'content-html'}>
        <span className="font-mono">{doc.contentType === 'md' ? 'MD' : 'HTML'}</span>
      </Badge>
      <span className="w-[72px] shrink-0 text-right font-mono text-[12px] text-3 transition-colors group-hover:text-2">
        {relTime(doc.updatedAt)}
      </span>
    </div>
  );
}
