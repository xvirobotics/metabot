import { useEffect, useRef, useState, type RefObject } from 'react';
import { ExternalLink, Globe, Minimize2 } from 'lucide-react';
import type { MemoryDoc } from '@/data/mock';
import { cn } from '@/lib/utils';
import { api, documentContentHtmlUrl } from '../../../lib/api';
import {
  HTML_DOC_DATA_MESSAGE,
  HTML_DOC_DOWNLOAD_MESSAGE,
  HTML_DOC_REQUEST_DATA_MESSAGE,
  HTML_DOC_HEIGHT_MESSAGE,
  HTML_DOC_IFRAME_SANDBOX,
  HTML_DOC_MEDIA_VIEWPORT_MESSAGE,
} from '../../../lib/render-html';

const HTML_SITE_IFRAME_SANDBOX =
  'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-downloads';

export function useHtmlFullscreen() {
  const frameShellRef = useRef<HTMLDivElement | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    const syncFullscreen = () => setFullscreen(document.fullscreenElement === frameShellRef.current);
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  useEffect(() => {
    if (!fullscreen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && document.fullscreenElement !== frameShellRef.current) setFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [fullscreen]);

  const toggleFullscreen = async () => {
    const shell = frameShellRef.current;
    if (!shell) return;
    if (document.fullscreenElement === shell) {
      await document.exitFullscreen?.();
      setFullscreen(false);
      return;
    }
    if (fullscreen) {
      setFullscreen(false);
      return;
    }
    try {
      if (!shell.requestFullscreen) throw new Error('fullscreen_unavailable');
      await shell.requestFullscreen();
      setFullscreen(true);
    } catch {
      setFullscreen(true);
    }
  };

  return { frameShellRef, fullscreen, toggleFullscreen };
}

/**
 * HtmlSandbox — 阅读器 HTML / 多文件网站模式
 * - 多文件静态网站（fillViewport=true）：满屏无边距直出，像 Figma / Linear 预览一样铺满整个工作区。
 * - 单文件长报告（fillViewport=false）：自动按文档完整高度撑开，并监听外部滚动容器即时预热可视区视频。
 */
export default function HtmlSandbox({
  doc,
  siteUrl,
  fillViewport = false,
  scrollContainerRef,
  frameShellRef,
  fullscreen,
  toggleFullscreen,
}: {
  doc: MemoryDoc;
  siteUrl?: string;
  /** 多文件交互网站：铺满阅读区剩余宽高，不留白边 */
  fillViewport?: boolean;
  scrollContainerRef?: RefObject<HTMLElement | null>;
  frameShellRef: RefObject<HTMLDivElement | null>;
  fullscreen: boolean;
  toggleFullscreen: () => Promise<void>;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [docHeight, setDocHeight] = useState<number | null>(null);
  const [frameLoaded, setFrameLoaded] = useState(false);
  const [frameTimedOut, setFrameTimedOut] = useState(false);
  const isSite = Boolean(siteUrl);
  const srcUrl = siteUrl || documentContentHtmlUrl(doc.id);

  useEffect(() => {
    setFrameLoaded(false);
    setFrameTimedOut(false);
    const timer = window.setTimeout(() => setFrameTimedOut(true), 5000);
    return () => window.clearTimeout(timer);
  }, [srcUrl]);

  // Auto-height (for long reports) + report-data bridge
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    setDocHeight(null);
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === HTML_DOC_REQUEST_DATA_MESSAGE) {
        if (typeof data.requestId !== 'string' || data.requestId.length > 100) return;
        const requestId = data.requestId;
        void api.getDocument(`${doc.path}-report-data`).then(
          (result) => {
            iframe.contentWindow?.postMessage({ type: HTML_DOC_DATA_MESSAGE, requestId, content: result.content }, '*');
          },
          () => {
            iframe.contentWindow?.postMessage(
              { type: HTML_DOC_DATA_MESSAGE, requestId, error: '配套数据读取失败' },
              '*',
            );
          },
        );
        return;
      }
      if (data.type === HTML_DOC_DOWNLOAD_MESSAGE) {
        if (typeof data.name !== 'string' || typeof data.content !== 'string') return;
        if (data.content.length > 25 * 1024 * 1024) return;
        const name = data.name.split(/[\\/]/).pop()?.slice(0, 120) || 'download';
        const mediaType = typeof data.mediaType === 'string' ? data.mediaType : 'application/octet-stream';
        const url = URL.createObjectURL(new Blob([data.content], { type: mediaType }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = name;
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      if (data.type !== HTML_DOC_HEIGHT_MESSAGE || fillViewport) return;
      const height = Number(data.height);
      if (Number.isFinite(height) && height > 0) setDocHeight(height + 16);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [srcUrl, doc.path, fillViewport]);

  // Listen to BOTH the reader's internal scroll container and window so
  // off-screen videos warm up smoothly as the user scrolls.
  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;
    const scroller = scrollContainerRef?.current ?? null;
    let animationFrame = 0;
    const postViewport = () => {
      animationFrame = 0;
      const frameRect = iframe.getBoundingClientRect();
      const viewportTop = scroller ? scroller.getBoundingClientRect().top : 0;
      const viewportBottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
      const top = Math.max(0, viewportTop - frameRect.top);
      const bottom = Math.min(frameRect.height, viewportBottom - frameRect.top);
      if (bottom <= top) return;
      iframe.contentWindow?.postMessage({ type: HTML_DOC_MEDIA_VIEWPORT_MESSAGE, top, bottom }, '*');
    };
    const scheduleViewport = () => {
      if (!animationFrame) animationFrame = window.requestAnimationFrame(postViewport);
    };
    iframe.addEventListener('load', scheduleViewport);
    window.addEventListener('scroll', scheduleViewport, { passive: true });
    scroller?.addEventListener('scroll', scheduleViewport, { passive: true });
    window.addEventListener('resize', scheduleViewport);
    scheduleViewport();
    return () => {
      iframe.removeEventListener('load', scheduleViewport);
      window.removeEventListener('scroll', scheduleViewport);
      scroller?.removeEventListener('scroll', scheduleViewport);
      window.removeEventListener('resize', scheduleViewport);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [srcUrl, docHeight, scrollContainerRef]);

  return (
    <div
      ref={frameShellRef}
      className={cn(
        fullscreen
          ? 'fixed inset-0 z-[100] flex flex-col bg-[var(--bg-0)]'
          : fillViewport
            ? 'flex h-full min-h-[600px] w-full flex-col'
            : 'w-full',
      )}
    >
      {/* 全屏顶栏 */}
      {fullscreen && (
        <div className="flex h-11 shrink-0 items-center gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-0)] px-4">
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-1">{doc.title}</span>
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label="退出全屏"
            aria-pressed="true"
            className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] text-2 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
          >
            <Minimize2 size={13} />
            退出全屏
          </button>
        </div>
      )}

      {/* 沙箱 iframe */}
      <div
        className={cn(
          fullscreen || fillViewport
            ? 'relative min-h-0 flex-1 overflow-hidden bg-[var(--bg-1)]'
            : 'relative overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)]',
        )}
      >
        {!frameLoaded && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[var(--bg-1)] px-6 text-center">
            {frameTimedOut ? (
              <>
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-2)] text-2">
                  <Globe size={20} />
                </span>
                <div className="text-[14px] font-medium text-1">交互式页面预览加载较慢或受浏览器沙箱限制</div>
                <p className="max-w-[380px] text-[12.5px] text-3">
                  {doc.title} 包含 WebGL 或外部静态资源，建议在新标签页中以完整权限打开。
                </p>
                <a
                  href={srcUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="xvi-btn-primary mt-1 h-9 px-4 text-[13px]"
                >
                  <ExternalLink size={14} /> 在新标签页打开
                </a>
              </>
            ) : (
              <>
                <div className="skeleton h-3 w-40 rounded-full" />
                <div className="text-[12.5px] text-3">正在加载交互式页面…</div>
              </>
            )}
          </div>
        )}
        <iframe
          key={srcUrl}
          ref={iframeRef}
          title={doc.title}
          sandbox={isSite ? HTML_SITE_IFRAME_SANDBOX : HTML_DOC_IFRAME_SANDBOX}
          allow="fullscreen"
          allowFullScreen
          src={srcUrl}
          onLoad={() => setFrameLoaded(true)}
          className={cn(
            'block w-full border-0 transition-opacity duration-200',
            frameLoaded ? 'opacity-100' : 'opacity-0',
            fullscreen || fillViewport ? 'h-full min-h-[600px]' : docHeight === null ? 'h-[72vh] min-h-[540px]' : undefined,
          )}
          style={
            fullscreen || fillViewport || docHeight === null
              ? { background: 'var(--bg-0)' }
              : { background: 'var(--bg-0)', height: Math.max(docHeight, 520) }
          }
        />
      </div>
    </div>
  );
}
