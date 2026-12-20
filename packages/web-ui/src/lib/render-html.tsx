import { useEffect, useMemo, useRef, useState } from 'react';
import styles from './render-html.module.css';

interface Props {
  content: string;
  title?: string;
}

export const HTML_DOC_HEIGHT_MESSAGE = 'metabot:html-height';
export const HTML_DOC_MEDIA_VIEWPORT_MESSAGE = 'metabot:media-viewport';
export const HTML_DOC_DOWNLOAD_MESSAGE = 'metabot:download';
export const HTML_DOC_REQUEST_DATA_MESSAGE = 'metabot:request-document-data';
export const HTML_DOC_DATA_MESSAGE = 'metabot:document-data';
export const HTML_DOC_IFRAME_SANDBOX = 'allow-scripts allow-popups allow-popups-to-escape-sandbox';
export const MEMORY_ASSET_PATH_PREFIX = '/api/memory/assets/';
export const MEMORY_INLINE_ASSET_PATH_PREFIX = '/api/memory/inline-assets/';
export const MEMORY_MEDIA_OVERSCAN_PX = 600;

export function isMediaNearViewport(rect: Pick<DOMRect, 'top' | 'bottom'>, top: number, bottom: number): boolean {
  return rect.bottom >= top - MEMORY_MEDIA_OVERSCAN_PX && rect.top <= bottom + MEMORY_MEDIA_OVERSCAN_PX;
}

export function isSignedMemoryAssetSource(src: string): boolean {
  try {
    const url = new URL(src, 'https://metabot.invalid');
    const isMemoryAsset =
      url.pathname.startsWith(MEMORY_ASSET_PATH_PREFIX) || url.pathname.startsWith(MEMORY_INLINE_ASSET_PATH_PREFIX);
    return isMemoryAsset && url.searchParams.has('asset_token');
  } catch {
    return false;
  }
}

export function hasMemoryAssetReferences(content: string): boolean {
  return content.includes(MEMORY_ASSET_PATH_PREFIX) || content.includes(MEMORY_INLINE_ASSET_PATH_PREFIX);
}

interface MediaSourceElement {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

interface VideoElement extends MediaSourceElement {
  hasAttribute(name: string): boolean;
  querySelectorAll(selectors: string): Iterable<MediaSourceElement>;
}

export function deferSignedMemoryImage(image: MediaSourceElement): boolean {
  const src = image.getAttribute('src')?.trim();
  if (!src || !isSignedMemoryAssetSource(src)) return false;
  image.setAttribute('loading', 'lazy');
  image.setAttribute('decoding', 'async');
  image.setAttribute('fetchpriority', 'low');
  return true;
}

export function deferSignedMemoryVideo(video: VideoElement): boolean {
  if (video.hasAttribute('autoplay')) return false;
  const sources = [video, ...Array.from(video.querySelectorAll('source'))];
  let deferred = false;
  for (const source of sources) {
    const src = source.getAttribute('src')?.trim();
    if (!src || !isSignedMemoryAssetSource(src)) continue;
    source.setAttribute('data-metabot-src', src);
    source.removeAttribute('src');
    deferred = true;
  }
  const poster = video.getAttribute('poster')?.trim();
  if (poster && isSignedMemoryAssetSource(poster)) {
    video.setAttribute('data-metabot-poster', poster);
    video.removeAttribute('poster');
    deferred = true;
  }
  if (deferred) {
    video.setAttribute('data-metabot-lazy-media', 'true');
    video.setAttribute('preload', 'none');
  }
  return deferred;
}

export const MEMORY_MEDIA_LAZY_SCRIPT = `
  const restoreMedia = (media, preload = 'metadata') => {
    media.setAttribute('preload', preload);
    const sources = [];
    if (media.hasAttribute('data-metabot-src')) sources.push(media);
    sources.push(...media.querySelectorAll('[data-metabot-src]'));
    for (const source of sources) {
      const src = source.getAttribute('data-metabot-src');
      if (!src) continue;
      source.setAttribute('src', src);
      source.removeAttribute('data-metabot-src');
    }
    const poster = media.getAttribute('data-metabot-poster');
    if (poster) {
      media.setAttribute('poster', poster);
      media.removeAttribute('data-metabot-poster');
    }
    media.removeAttribute('data-metabot-lazy-media');
    if (typeof media.load === 'function') media.load();
  };
  const lazyMedia = new Set(document.querySelectorAll('[data-metabot-lazy-media="true"]'));
  const restoreVisibleMedia = (top, bottom) => {
    for (const media of lazyMedia) {
      const rect = media.getBoundingClientRect();
      if (rect.bottom < top - ${MEMORY_MEDIA_OVERSCAN_PX} || rect.top > bottom + ${MEMORY_MEDIA_OVERSCAN_PX}) continue;
      restoreMedia(media, 'metadata');
      lazyMedia.delete(media);
    }
  };
  let mediaViewport = null;
  window.addEventListener('message', (event) => {
    if (event.source !== parent) return;
    const data = event.data;
    if (!data || data.type !== '${HTML_DOC_MEDIA_VIEWPORT_MESSAGE}') return;
    const top = Number(data.top);
    const bottom = Number(data.bottom);
    if (!Number.isFinite(top) || !Number.isFinite(bottom)) return;
    mediaViewport = { top, bottom };
    restoreVisibleMedia(top, bottom);
  });
  window.addEventListener('scroll', () => {
    restoreVisibleMedia(window.scrollY, window.scrollY + window.innerHeight);
  }, { passive: true });
  for (const media of lazyMedia) {
    const restoreNow = () => {
      if (media.getAttribute('data-metabot-playback-warmed') === 'true') return;
      media.setAttribute('data-metabot-playback-warmed', 'true');
      if (media.hasAttribute('data-metabot-lazy-media')) {
        restoreMedia(media, 'auto');
      } else {
        media.setAttribute('preload', 'auto');
        if (typeof media.load === 'function') media.load();
      }
      lazyMedia.delete(media);
    };
    const finishPlay = () => {
      if (media.hasAttribute('data-metabot-lazy-media')) restoreMedia(media, 'auto');
      media.setAttribute('data-metabot-playback-warmed', 'true');
      lazyMedia.delete(media);
    };
    media.addEventListener('pointerenter', restoreNow, { once: true });
    media.addEventListener('focus', restoreNow, { once: true });
    media.addEventListener('pointerdown', restoreNow, { once: true });
    media.addEventListener('play', finishPlay, { once: true });
    media.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') restoreNow();
    }, { once: true });
  }
`;

/**
 * Render stored HTML inside a sandboxed iframe via srcDoc.
 * Scripts are allowed so reports can render interactive charts, but the frame
 * does not get `allow-same-origin`; stored HTML runs in an opaque origin and
 * cannot read the parent page or authenticated metabot-core cookies.
 *
 * Includes a toolbar with a fullscreen toggle. In fullscreen the iframe
 * fills the viewport (CSS `position: fixed; inset: 0`); ESC exits.
 */
export function HtmlDocFrame({ content, title }: Props) {
  return <IframeHtmlDoc content={content} title={title} />;
}

/**
 * Shared fullscreen state for both document renderers: ESC exits and body
 * scroll is locked while open so the background page doesn't shift.
 */
function useFullscreen(): [boolean, (next?: boolean) => void] {
  const [fullscreen, setFullscreen] = useState(false);
  const toggle = (next?: boolean) => setFullscreen((cur) => (typeof next === 'boolean' ? next : !cur));

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [fullscreen]);

  return [fullscreen, toggle];
}

function FullscreenButton({ fullscreen, onToggle }: { fullscreen: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={styles.btn}
      onClick={onToggle}
      title={fullscreen ? 'exit fullscreen  ( esc )' : 'fullscreen'}
      aria-label={fullscreen ? 'exit fullscreen' : 'fullscreen'}
      aria-pressed={fullscreen}
    >
      <span className={styles.icon}>{fullscreen ? '✕' : '⛶'}</span>
      <span>{fullscreen ? 'close' : 'fullscreen'}</span>
    </button>
  );
}

function IframeHtmlDoc({ content, title }: Props) {
  const ref = useRef<HTMLIFrameElement | null>(null);
  const [frameHeight, setFrameHeight] = useState<number | null>(null);
  const [fullscreen, setFullscreen] = useFullscreen();
  const frameContent = useMemo(() => prepareHtmlDocument(content), [content]);

  // Auto-height comes from a tiny injected script inside the sandbox. The frame
  // intentionally lacks allow-same-origin, so the parent must not read
  // contentDocument directly.
  useEffect(() => {
    const iframe = ref.current;
    if (!iframe) return;
    setFrameHeight(null);
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      const data = event.data;
      if (!data || typeof data !== 'object' || data.type !== HTML_DOC_HEIGHT_MESSAGE) return;
      const height = Number(data.height);
      // Grow the frame to the full document height so long HTML docs read
      // end-to-end like the markdown reader, instead of clipping at a fixed cap.
      if (Number.isFinite(height) && height > 0) setFrameHeight(height + 16);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [frameContent]);

  useEffect(() => {
    const iframe = ref.current;
    if (!iframe) return;
    let animationFrame = 0;
    const postViewport = () => {
      animationFrame = 0;
      const frameRect = iframe.getBoundingClientRect();
      const top = Math.max(0, -frameRect.top);
      const bottom = Math.min(frameRect.height, window.innerHeight - frameRect.top);
      if (bottom <= top) return;
      iframe.contentWindow?.postMessage({ type: HTML_DOC_MEDIA_VIEWPORT_MESSAGE, top, bottom }, '*');
    };
    const scheduleViewport = () => {
      if (!animationFrame) animationFrame = window.requestAnimationFrame(postViewport);
    };
    iframe.addEventListener('load', scheduleViewport);
    window.addEventListener('scroll', scheduleViewport, { passive: true });
    window.addEventListener('resize', scheduleViewport);
    scheduleViewport();
    return () => {
      iframe.removeEventListener('load', scheduleViewport);
      window.removeEventListener('scroll', scheduleViewport);
      window.removeEventListener('resize', scheduleViewport);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [frameContent, frameHeight, fullscreen]);

  return (
    <div className={`${styles.wrap}${fullscreen ? ` ${styles.fullscreen}` : ''}`}>
      <div className={styles.toolbar}>
        {fullscreen && <span className={styles.fsTitle}>{title || 'document'}</span>}
        <FullscreenButton fullscreen={fullscreen} onToggle={() => setFullscreen()} />
      </div>
      <iframe
        ref={ref}
        title="document"
        srcDoc={frameContent}
        sandbox={HTML_DOC_IFRAME_SANDBOX}
        className={styles.iframe}
        style={fullscreen || !frameHeight ? undefined : { height: frameHeight }}
      />
    </div>
  );
}

export function prepareHtmlDocument(content: string): string {
  if (typeof DOMParser === 'undefined') return content;

  const parser = new DOMParser();
  const doc = parser.parseFromString(content, 'text/html');
  const annotated = new Set<Element>();

  for (const node of Array.from(doc.querySelectorAll('video, audio'))) {
    node.setAttribute('controls', '');
    node.setAttribute('playsinline', '');
    node.setAttribute('webkit-playsinline', '');
    if (!node.getAttribute('preload')) node.setAttribute('preload', 'metadata');
  }

  for (const video of Array.from(doc.querySelectorAll('video:not([autoplay])'))) {
    deferSignedMemoryVideo(video);
  }

  for (const image of Array.from(doc.querySelectorAll('img[src]'))) {
    deferSignedMemoryImage(image);
  }

  for (const node of Array.from(doc.querySelectorAll('video[src], audio[src], source[src]'))) {
    const src = node.getAttribute('src')?.trim();
    if (!src) continue;
    const issue = mediaSourceIssue(src);
    if (!issue) continue;

    const target = node.tagName.toLowerCase() === 'source' && node.parentElement ? node.parentElement : node;
    if (annotated.has(target)) continue;
    annotated.add(target);

    const note = doc.createElement('div');
    note.setAttribute('data-metabot-media-warning', 'true');
    note.setAttribute(
      'style',
      [
        'margin:8px 0 14px',
        'padding:10px 12px',
        'border:1px solid #f59e0b',
        'border-radius:8px',
        'background:#fffbeb',
        'color:#92400e',
        'font:13px/1.45 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      ].join(';'),
    );
    note.textContent = issue;
    target.insertAdjacentElement('afterend', note);
  }

  // Stored HTML often omits a viewport meta; without it the sandboxed iframe
  // renders at desktop width and fullscreen on phones shows a zoomed-out,
  // unscrollable page. Inject a sane default so docs adapt to the device.
  if (doc.head && !doc.querySelector('meta[name="viewport"]')) {
    const vp = doc.createElement('meta');
    vp.setAttribute('name', 'viewport');
    vp.setAttribute('content', 'width=device-width, initial-scale=1');
    doc.head.insertBefore(vp, doc.head.firstChild);
  }

  if (doc.body) {
    const script = doc.createElement('script');
    script.textContent = `
(() => {
${MEMORY_MEDIA_LAZY_SCRIPT}
  const postHeight = () => {
    const body = document.body;
    const root = document.documentElement;
    const height = Math.max(
      body ? body.scrollHeight : 0,
      body ? body.offsetHeight : 0,
      root ? root.scrollHeight : 0,
      root ? root.offsetHeight : 0
    );
    parent.postMessage({ type: '${HTML_DOC_HEIGHT_MESSAGE}', height }, '*');
  };
  window.addEventListener('load', postHeight);
  window.addEventListener('resize', postHeight);
  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(postHeight);
    observer.observe(document.documentElement);
    if (document.body) observer.observe(document.body);
  }
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(postHeight).observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true
    });
  }
  window.setTimeout(postHeight, 0);
  window.setTimeout(postHeight, 250);
})();
`;
    doc.body.appendChild(script);
  }

  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}

function mediaSourceIssue(src: string): string | null {
  const normalized = src.replace(/\\/g, '/');
  if (/^(https?:|data:|blob:)/i.test(normalized)) return null;
  if (/^file:/i.test(normalized) || /^(?:\/vepfs|\/home|\/tmp|\/var|\/mnt|\/Users)\//.test(normalized)) {
    return `Media file "${src}" points to a local path. Upload the video/audio as a web-accessible asset and update the src URL.`;
  }
  if (normalized.startsWith('/')) return null;
  return `Media file "${src}" is a relative path and was not uploaded with this Meta memory document, so it may not load here.`;
}
