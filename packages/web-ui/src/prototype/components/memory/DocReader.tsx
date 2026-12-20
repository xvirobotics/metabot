import { useEffect, useState, type RefObject } from 'react';
import { ArrowLeft, ArrowRight, Copy, ExternalLink, Expand, Globe, Link2, Maximize2, Minimize2, Star } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '@/lib/utils';
import { formatDisplayName } from '@/lib/display-name';
import { relTime } from '@/data/mock';
import type { MemoryDoc } from '@/data/mock';
import { contentTypeLabel } from '@/data/memory';
import { api, type DocumentFull } from '../../../lib/api';
import { memoryDocumentUrl } from '../../../lib/memory-link';
import { Skeleton, useToast } from '@/components/shared';
import CollaboratorRow from './CollaboratorRow';
import HtmlSandbox, { useHtmlFullscreen } from './HtmlSandbox';
import MarkdownView from './MarkdownView';

/**
 * DocReader — Notion / Linear 风格极简阅读工作室
 * - 顶部仅一条 48px 极简工具栏（无重复面包屑、无堆砌边框按钮）
 * - 多文件静态网站：画布边到边全幅铺满，零浪费白边
 * - Markdown 文档：居中舒适阅读栏，大号完整标题不被截断
 */

function authorLabel(doc: MemoryDoc): string {
  if (doc.path.startsWith('/agents/')) return doc.author;
  if (doc.path.startsWith('/shared/')) return '共享空间';
  return formatDisplayName(doc.author, doc.author);
}

/** Remove duplicate leading `# H1` when it repeats or closely mirrors the document header title. */
function stripDuplicateLeadingH1(markdown: string, title: string): string {
  const cleaned = markdown.replace(/^\s*---[\s\S]*?---\s*\n/, '');
  const match = cleaned.match(/^\s*#\s+([^\n]+)(?:\n+|$)/);
  if (!match) return markdown;
  const norm = (s: string) => s.toLowerCase().replace(/[\s\-_·—–:：/()（）【】[\].,，。|]+/g, '');
  const h1 = norm(match[1]);
  const docTitle = norm(title);
  if (!h1 || !docTitle) return markdown;
  if (h1 === docTitle || h1.includes(docTitle) || docTitle.includes(h1)) {
    return cleaned.slice(match[0].length);
  }
  // CJK + Latin bigram overlap (works without spaces)
  const bigrams = (s: string) => {
    const out = new Set<string>();
    for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2));
    return out;
  };
  const a = bigrams(h1);
  const b = bigrams(docTitle);
  if (a.size > 0 && b.size > 0) {
    let inter = 0;
    for (const bg of a) if (b.has(bg)) inter += 1;
    if (inter / Math.min(a.size, b.size) >= 0.35) {
      return cleaned.slice(match[0].length);
    }
  }
  return markdown;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function ReaderSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[740px] px-6 py-10 sm:px-10">
      <Skeleton className="h-8 w-2/5" />
      <Skeleton className="mt-4 h-3 w-1/3" />
      <Skeleton className="mt-8 h-4 w-full" />
      <Skeleton className="mt-2.5 h-4 w-11/12" />
      <Skeleton className="mt-2.5 h-4 w-4/5" />
      <Skeleton className="mt-6 h-[180px] w-full" />
    </div>
  );
}

const GHOST_ICON_BTN =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1';

export default function DocReader({
  doc,
  siblings,
  starred,
  onToggleStar,
  readingMode = false,
  onToggleReadingMode,
  scrollContainerRef,
}: {
  doc: MemoryDoc;
  siblings: MemoryDoc[];
  starred: boolean;
  onToggleStar: (doc: MemoryDoc) => void;
  readingMode?: boolean;
  onToggleReadingMode?: () => void;
  scrollContainerRef?: RefObject<HTMLElement | null>;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const isHtmlDoc = doc.contentType === 'html';
  const { frameShellRef, fullscreen, toggleFullscreen } = useHtmlFullscreen();
  const [full, setFull] = useState<DocumentFull | null>(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    setFull(null);
    setLoadError('');
    const fetcher = isHtmlDoc ? api.getDocumentMeta : api.getDocument;
    fetcher(doc.id).then(
      (value) => active && setFull(value as DocumentFull),
      (error: unknown) => active && setLoadError(error instanceof Error ? error.message : String(error)),
    );
    return () => {
      active = false;
    };
  }, [doc.id, isHtmlDoc]);

  const isSite = Boolean(full?.site);
  const collaborators = (full?.collaborators ?? []).map((id) => ({
    id,
    type: (id.includes('@') ? 'user' : 'agent') as 'user' | 'agent',
    role: (id.includes('@') ? '只读' : 'Agent') as '只读' | 'Agent',
  }));
  const idx = siblings.findIndex((d) => d.id === doc.id);
  const prev = idx > 0 ? siblings[idx - 1] : undefined;
  const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : undefined;

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(doc.path);
    } catch {
      /* 静默 */
    }
    toast('路径已复制');
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(memoryDocumentUrl(doc.path));
    } catch {
      /* 静默 */
    }
    toast('完整链接已复制');
  };

  const pathSegments = doc.path.split('/').filter(Boolean);
  const parentSegments = pathSegments.slice(0, -1);
  const parentPath = parentSegments.length > 0 ? `/${parentSegments.join('/')}` : '/';
  const displaySegments = parentSegments.slice(-2);

  // ---- 顶部单行极简工具栏（48px，无冗余边框与重复路径） ----
  const toolbar = (
    <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-0)]/90 px-4 backdrop-blur-md sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {parentSegments.length > 0 && (
          <button
            type="button"
            onClick={() => navigate(`/memory${parentPath}`)}
            title={parentPath}
            className="hidden min-w-0 max-w-[260px] shrink items-center gap-1 truncate text-[12px] text-3 transition-colors hover:text-1 md:inline-flex"
          >
            <span className="truncate">{isHtmlDoc ? displaySegments.slice(-1).join(' / ') : displaySegments.join(' / ')}</span>
            {isHtmlDoc && <span className="shrink-0 opacity-45">/</span>}
          </button>
        )}
        {isHtmlDoc ? (
          <h2 className="min-w-0 truncate text-[14px] font-semibold tracking-[-0.01em] text-1">{doc.title}</h2>
        ) : (
          <span className="truncate text-[12px] text-3">
            <span className="mr-1.5 hidden opacity-40 md:inline">·</span>
            更新于 {relTime(doc.updatedAt)} · {authorLabel(doc)}
          </span>
        )}

        {full?.site && (
          <span className="hidden shrink-0 items-center gap-1 rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent-ink)] sm:inline-flex">
            <Globe size={11} className="text-3" />
            SITE · {full.site.file_count} 文件 · {formatBytes(full.site.total_bytes)}
          </span>
        )}
        {isHtmlDoc && !full?.site && (
          <span className="hidden shrink-0 text-[11.5px] text-3 sm:inline">
            HTML · {relTime(doc.updatedAt)}
          </span>
        )}
      </div>

      {/* 右侧轻量操作组：无边框 ghost 图标为主，主操作仅保留 1 个 */}
      <div className="flex shrink-0 items-center gap-1">
        {full?.site && (
          <a
            href={full.site.launch_url}
            target="_blank"
            rel="noopener noreferrer"
            title="在新标签页打开完整网站"
            className="mr-1 flex h-7 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)] px-2.5 text-[12px] font-medium text-1 transition-colors hover:bg-[var(--bg-2)]"
          >
            <ExternalLink size={12} className="text-2" />
            <span className="hidden sm:inline">新标签页</span>
          </a>
        )}

        {isHtmlDoc && !fullscreen && (
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label="全屏查看"
            aria-pressed="false"
            title="全屏查看"
            className={GHOST_ICON_BTN}
          >
            <Expand size={14} />
          </button>
        )}

        {onToggleReadingMode && !isHtmlDoc && (
          <button
            type="button"
            onClick={onToggleReadingMode}
            aria-label={readingMode ? '退出阅读模式' : '进入阅读模式'}
            title={readingMode ? '退出阅读模式 (Esc)' : '沉浸阅读模式'}
            className={cn(
              'hidden h-7 items-center gap-1 rounded-md px-2 text-[12px] transition-colors lg:flex',
              readingMode
                ? 'bg-accent-soft text-accent'
                : 'text-3 hover:bg-[var(--bg-2)] hover:text-1',
            )}
          >
            {readingMode ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            {readingMode && <span>退出阅读</span>}
          </button>
        )}

        <button
          type="button"
          onClick={() => onToggleStar(doc)}
          aria-label={starred ? '取消收藏' : '收藏'}
          title={starred ? '取消收藏' : '收藏'}
          className={cn(GHOST_ICON_BTN, starred && 'text-accent')}
        >
          <Star size={14} className={starred ? 'fill-accent text-accent' : ''} />
        </button>

        <button
          type="button"
          onClick={copyPath}
          title={`复制路径：${doc.path}`}
          aria-label="复制路径"
          className={GHOST_ICON_BTN}
        >
          <Copy size={13} />
        </button>

        <button
          type="button"
          onClick={copyLink}
          title="复制完整链接"
          aria-label="复制完整链接"
          className={GHOST_ICON_BTN}
        >
          <Link2 size={14} />
        </button>
      </div>
    </header>
  );

  // ---- 多文件静态网站：全幅边到边画布（零多余白边） ----
  if (isHtmlDoc && isSite) {
    return (
      <div className="flex h-full min-h-[640px] w-full flex-col">
        {toolbar}
        <div className="min-h-0 flex-1">
          <HtmlSandbox
            doc={doc}
            siteUrl={full?.site?.launch_url}
            fillViewport
            scrollContainerRef={scrollContainerRef}
            frameShellRef={frameShellRef}
            fullscreen={fullscreen}
            toggleFullscreen={toggleFullscreen}
          />
        </div>
      </div>
    );
  }

  // ---- 单文件 HTML 长报告：极小边距宽幅展示 ----
  if (isHtmlDoc) {
    return (
      <div className="flex min-h-full w-full flex-col">
        {toolbar}
        <div className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-4 sm:px-6">
          <HtmlSandbox
            doc={doc}
            scrollContainerRef={scrollContainerRef}
            frameShellRef={frameShellRef}
            fullscreen={fullscreen}
            toggleFullscreen={toggleFullscreen}
          />
        </div>
      </div>
    );
  }

  const markdownContent = full ? stripDuplicateLeadingH1(full.content, doc.title) : '';
  const tocHeadings = full
    ? markdownContent
        .split('\n')
        .map((line) => line.match(/^(#{2,3})\s+(.+)$/))
        .filter((m): m is RegExpMatchArray => Boolean(m))
        .map((m) => ({ level: m[1].length, text: m[2].replace(/[*`[\]]/g, '').trim() }))
        .slice(0, 14)
    : [];

  // ---- Markdown 文档：Notion / Medium 级居中编辑阅读体验 + 宽屏右侧 TOC ----
  return (
    <div className="min-h-full w-full">
      {toolbar}
      <div className="mx-auto flex w-full max-w-[1040px] items-start justify-center gap-10 px-6 pb-24 pt-9 sm:px-10">
        <article className="min-w-0 w-full max-w-[760px] flex-1">
          <header className="mb-8">
            <h2 className="font-display text-[26px] font-semibold leading-tight tracking-[-0.025em] text-1 sm:text-[30px]">
              {doc.title}
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-3">
              <span>{authorLabel(doc)}</span>
              <span className="opacity-40">·</span>
              <span>更新于 {relTime(doc.updatedAt)}</span>
              {collaborators.length > 0 && (
                <>
                  <span className="opacity-40">·</span>
                  <CollaboratorRow collaborators={collaborators} />
                </>
              )}
            </div>
          </header>

          {!full && !loadError ? <ReaderSkeleton /> : null}
          {loadError ? (
            <div className="rounded-lg border border-danger/30 bg-danger/5 px-4 py-3 font-mono text-[12px] text-danger">
              文档加载失败 · {loadError}
            </div>
          ) : null}
          {full ? <MarkdownView markdown={markdownContent} /> : null}

        <footer className="mt-16 border-t border-[var(--border-subtle)] pt-5">
          <div className="font-mono text-[11px] text-3">
            {doc.path} · {contentTypeLabel(doc)}
            {collaborators.length > 0 ? ` · ${collaborators.length} 位协作者` : ''}
          </div>
          {(prev || next) && (
            <div className="mt-4 flex items-center justify-between gap-4 text-[13px]">
              {prev ? (
                <button
                  type="button"
                  onClick={() => navigate(`/memory${prev.path}`)}
                  className="group flex max-w-[48%] items-center gap-2 rounded-lg px-2 py-1.5 text-left text-2 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
                >
                  <ArrowLeft size={14} className="shrink-0 text-3 transition-transform group-hover:-translate-x-0.5" />
                  <span className="truncate">{prev.title}</span>
                </button>
              ) : (
                <span />
              )}
              {next ? (
                <button
                  type="button"
                  onClick={() => navigate(`/memory${next.path}`)}
                  className="group flex max-w-[48%] items-center gap-2 rounded-lg px-2 py-1.5 text-right text-2 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
                >
                  <span className="truncate">{next.title}</span>
                  <ArrowRight size={14} className="shrink-0 text-3 transition-transform group-hover:translate-x-0.5" />
                </button>
              ) : (
                <span />
              )}
            </div>
          )}
        </footer>
        </article>

        {tocHeadings.length >= 2 && (
          <aside aria-label="文档目录" className="sticky top-20 hidden w-[224px] shrink-0 xl:block">
            <div className="text-[11.5px] font-semibold text-3">目录大纲</div>
            <ul className="mt-2.5 space-y-2 border-l border-[var(--border-subtle)] pl-3 text-[12px]">
              {tocHeadings.map((h, i) => (
                <li
                  key={`${h.text}-${i}`}
                  title={h.text}
                  className={cn('line-clamp-2 leading-snug text-3', h.level === 3 && 'pl-2.5 text-[11.5px]')}
                >
                  {h.text}
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}
