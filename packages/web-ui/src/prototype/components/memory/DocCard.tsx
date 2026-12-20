import { FileText, Globe, Star, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { relTime } from '@/data/mock';
import type { MemoryDoc } from '@/data/mock';
import { fileName } from '@/data/memory';

/**
 * DocCard — Notion / Linear 风格极简文档条目
 * 去掉每行的分割线和硬边框徽章，用干净的文档图标 + 柔和高亮圆角底表达层级与选中态。
 */
export default function DocCard({
  doc,
  starred,
  selected = false,
  showFullPath = false,
  onSelect,
  onToggleStar,
  onUnstar,
  className,
}: {
  doc: MemoryDoc;
  starred?: boolean;
  selected?: boolean;
  /** 收藏视图：副行显示完整 mono 路径 */
  showFullPath?: boolean;
  onSelect?: (doc: MemoryDoc) => void;
  onToggleStar?: (doc: MemoryDoc) => void;
  /** 收藏视图取消收藏（×） */
  onUnstar?: (doc: MemoryDoc) => void;
  className?: string;
}) {
  const isStarred = starred ?? doc.starred;
  const isHtml = doc.contentType === 'html';

  return (
    <div
      onClick={() => onSelect?.(doc)}
      className={cn(
        'group relative mx-1.5 my-0.5 flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 transition-colors duration-150',
        selected ? 'bg-accent-soft text-1' : 'text-2 hover:bg-[var(--bg-2)] hover:text-1',
        className,
      )}
    >
      <span
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded',
          selected ? 'text-accent' : isHtml ? 'text-accent/75' : 'text-3 group-hover:text-2',
        )}
      >
        {isHtml ? <Globe size={13} /> : <FileText size={13} />}
      </span>

      <div className="min-w-0 flex-1">
        <div
          className={cn(
            'line-clamp-2 text-[13px] leading-snug',
            selected ? 'font-medium text-1' : 'font-normal text-1',
          )}
        >
          {doc.title}
        </div>
        {showFullPath && (
          <div className="mt-0.5 truncate font-mono text-[11px] text-3">{doc.path}</div>
        )}
        {!showFullPath && fileName(doc.path) !== doc.title && (
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-3">
            <span className="min-w-0 flex-1 truncate font-mono text-[11px] opacity-80">
              {fileName(doc.path)}
            </span>
            <span className="shrink-0 text-[11px] opacity-75">{relTime(doc.updatedAt)}</span>
          </div>
        )}
      </div>

      {!showFullPath && fileName(doc.path) === doc.title && (
        <span className="shrink-0 text-[11px] text-3 opacity-75">{relTime(doc.updatedAt)}</span>
      )}

      {onUnstar ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onUnstar(doc);
          }}
          aria-label="取消收藏"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-3)] hover:text-danger"
        >
          <X size={12} />
        </button>
      ) : (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleStar?.(doc);
          }}
          aria-label={isStarred ? '取消收藏' : '收藏'}
          className={cn(
            'flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-opacity duration-150 hover:bg-[var(--bg-3)]',
            isStarred ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
          )}
        >
          <Star size={12} className={isStarred ? 'fill-accent text-accent' : 'text-3 hover:text-2'} />
        </button>
      )}
    </div>
  );
}
