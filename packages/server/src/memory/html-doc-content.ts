/**
 * Server-side preparation of stored HTML documents and hosted HTML sites for
 * direct iframe / standalone serving.
 *
 * - Single-file HTML docs (`GET /api/memory/documents/:id/content.html`):
 *   injects viewport meta, smart lazy-media warming (overscan 1200px, warms
 *   visible videos with preload="auto" when near viewport), and auto-height
 *   reporting.
 * - Multi-file HTML sites (`GET /api/memory/sites/:id/t/:token/*`):
 *   injects viewport meta + lightweight auto-height reporter when embedded in
 *   an iframe (no-op when opened in its own top-level tab), leaving all site
 *   scripts, ES modules, relative assets, and videos untouched!
 */

export const HTML_DOC_MEDIA_VIEWPORT_MESSAGE = 'metabot:media-viewport';

/** Posted by the served document so the reader can grow the iframe to full height. */
export const HTML_DOC_HEIGHT_MESSAGE = 'metabot:html-height';

/** CSP sandbox flags mirroring web-ui HTML_DOC_IFRAME_SANDBOX. */
export const HTML_DOC_CONTENT_CSP = 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox';

/** CSP sandbox flags for hosted multi-file HTML sites (allows forms & downloads, still opaque origin). */
export const HTML_SITE_CONTENT_CSP =
  'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-downloads';

const MEMORY_MEDIA_OVERSCAN_PX = 1200;

/**
 * Lightweight height-reporter script injected into hosted HTML site pages.
 * Only posts when embedded inside an iframe (`window.parent !== window`).
 */
export const SITE_HEIGHT_REPORTER_SCRIPT = `
(function () {
  if (window.parent === window) return;
  var HEIGHT_MSG = '${HTML_DOC_HEIGHT_MESSAGE}';
  var lastHeight = 0;
  function postHeight() {
    var body = document.body;
    var root = document.documentElement;
    var height = Math.max(
      body ? body.scrollHeight : 0,
      body ? body.offsetHeight : 0,
      root ? root.scrollHeight : 0,
      root ? root.offsetHeight : 0
    );
    if (height > 0 && height !== lastHeight) {
      lastHeight = height;
      parent.postMessage({ type: HEIGHT_MSG, height: height }, '*');
    }
  }
  window.addEventListener('load', postHeight);
  window.addEventListener('resize', postHeight);
  if (typeof ResizeObserver !== 'undefined') {
    var ro = new ResizeObserver(postHeight);
    ro.observe(document.documentElement);
    if (document.body) ro.observe(document.body);
  }
  window.setTimeout(postHeight, 0);
  window.setTimeout(postHeight, 250);
  window.setTimeout(postHeight, 800);
})();
`;

/**
 * Self-contained lazy-media + height-reporting script for single-file HTML docs.
 */
export const MEMORY_LAZY_MEDIA_SCRIPT = `
(function () {
  var OVERSCAN = ${MEMORY_MEDIA_OVERSCAN_PX};
  var MSG = '${HTML_DOC_MEDIA_VIEWPORT_MESSAGE}';
  function isSigned(src) {
    try {
      var u = new URL(src, location.href);
      return (
        (u.pathname.indexOf('/api/memory/assets/') === 0 ||
          u.pathname.indexOf('/api/memory/inline-assets/') === 0) &&
        u.searchParams.has('asset_token')
      );
    } catch (e) {
      return false;
    }
  }
  function restoreMedia(media, preload) {
    media.setAttribute('preload', preload || 'auto');
    var sources = [];
    if (media.hasAttribute('data-metabot-src')) sources.push(media);
    var inner = media.querySelectorAll('[data-metabot-src]');
    for (var i = 0; i < inner.length; i++) sources.push(inner[i]);
    for (var j = 0; j < sources.length; j++) {
      var src = sources[j].getAttribute('data-metabot-src');
      if (!src) continue;
      sources[j].setAttribute('src', src);
      sources[j].removeAttribute('data-metabot-src');
    }
    var poster = media.getAttribute('data-metabot-poster');
    if (poster) {
      media.setAttribute('poster', poster);
      media.removeAttribute('data-metabot-poster');
    }
    media.removeAttribute('data-metabot-lazy-media');
    if (typeof media.load === 'function') media.load();
  }
  var lazyMedia = new Set();
  var videos = document.querySelectorAll('video:not([autoplay])');
  // Keep the first 2 videos above the fold immediately warm so playback is
  // instant on open; defer off-screen videos with generous 1200px overscan.
  for (var v = 0; v < videos.length; v++) {
    var video = videos[v];
    if (v < 2) {
      video.setAttribute('preload', 'auto');
      continue;
    }
    var deferred = false;
    var nodes = [video].concat(Array.prototype.slice.call(video.querySelectorAll('source')));
    for (var n = 0; n < nodes.length; n++) {
      var s = nodes[n].getAttribute('src');
      if (!s || !s.trim() || !isSigned(s)) continue;
      nodes[n].setAttribute('data-metabot-src', s);
      nodes[n].removeAttribute('src');
      deferred = true;
    }
    var poster0 = video.getAttribute('poster');
    if (poster0 && poster0.trim() && isSigned(poster0)) {
      video.setAttribute('data-metabot-poster', poster0);
      video.removeAttribute('poster');
      deferred = true;
    }
    if (deferred) {
      video.setAttribute('data-metabot-lazy-media', 'true');
      video.setAttribute('preload', 'none');
      lazyMedia.add(video);
    }
  }
  var images = document.querySelectorAll('img[src]');
  for (var im = 0; im < images.length; im++) {
    var imgSrc = images[im].getAttribute('src');
    if (!imgSrc || !imgSrc.trim() || !isSigned(imgSrc)) continue;
    images[im].setAttribute('loading', 'lazy');
    images[im].setAttribute('decoding', 'async');
  }
  function restoreVisibleMedia(top, bottom) {
    for (var media of lazyMedia) {
      var rect = media.getBoundingClientRect();
      if (rect.bottom < top - OVERSCAN || rect.top > bottom + OVERSCAN) continue;
      var inViewport = rect.bottom >= top && rect.top <= bottom;
      restoreMedia(media, inViewport ? 'auto' : 'metadata');
      lazyMedia.delete(media);
    }
  }
  window.addEventListener('message', function (event) {
    if (event.source !== parent) return;
    var data = event.data;
    if (!data || data.type !== MSG) return;
    var top = Number(data.top);
    var bottom = Number(data.bottom);
    if (!Number.isFinite(top) || !Number.isFinite(bottom)) return;
    restoreVisibleMedia(top, bottom);
  });
  window.addEventListener(
    'scroll',
    function () {
      restoreVisibleMedia(window.scrollY, window.scrollY + window.innerHeight);
    },
    { passive: true }
  );
  lazyMedia.forEach(function (media) {
    var restoreNow = function () {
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
    var finishPlay = function () {
      if (media.hasAttribute('data-metabot-lazy-media')) restoreMedia(media, 'auto');
      media.setAttribute('data-metabot-playback-warmed', 'true');
      lazyMedia.delete(media);
    };
    media.addEventListener('pointerenter', restoreNow, { once: true });
    media.addEventListener('focus', restoreNow, { once: true });
    media.addEventListener('pointerdown', restoreNow, { once: true });
    media.addEventListener('play', finishPlay, { once: true });
    media.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') restoreNow();
    }, { once: true });
  });

  // Report the full document height so the parent reader can grow the iframe
  // to fit the whole document (markdown-like reading) instead of clipping.
  var HEIGHT_MSG = '${HTML_DOC_HEIGHT_MESSAGE}';
  function postHeight() {
    var body = document.body;
    var root = document.documentElement;
    var height = Math.max(
      body ? body.scrollHeight : 0,
      body ? body.offsetHeight : 0,
      root ? root.scrollHeight : 0,
      root ? root.offsetHeight : 0
    );
    parent.postMessage({ type: HEIGHT_MSG, height: height }, '*');
  }
  window.addEventListener('load', postHeight);
  window.addEventListener('resize', postHeight);
  if (typeof ResizeObserver !== 'undefined') {
    var heightObserver = new ResizeObserver(postHeight);
    heightObserver.observe(document.documentElement);
    if (document.body) heightObserver.observe(document.body);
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

const VIEWPORT_META_RE = /<meta[^>]+name=["']viewport["']/i;
const HEAD_OPEN_RE = /<head[^>]*>/i;
const BODY_CLOSE_RE = /<\/body\s*>/gi;

function injectViewportAndScript(content: string, scriptBody: string): string {
  let html = content;

  if (!VIEWPORT_META_RE.test(html)) {
    const meta = '<meta name="viewport" content="width=device-width, initial-scale=1">';
    const headMatch = HEAD_OPEN_RE.exec(html);
    if (headMatch) {
      const at = headMatch.index + headMatch[0].length;
      html = html.slice(0, at) + meta + html.slice(at);
    } else if (/<body[\s>]/i.test(html)) {
      html = html.replace(/<body/i, `${meta}<body`);
    } else {
      html = meta + html;
    }
  }

  const script = `<script>${scriptBody}</script>`;
  BODY_CLOSE_RE.lastIndex = 0;
  let last: RegExpExecArray | null = null;
  let m: RegExpExecArray | null;
  while ((m = BODY_CLOSE_RE.exec(html)) !== null) last = m;
  if (last) {
    html = html.slice(0, last.index) + script + html.slice(last.index);
  } else {
    html += script;
  }
  return html;
}

/**
 * Prepare a stored single-file HTML document for iframe serving.
 */
export function prepareIframeHtmlDocument(content: string): string {
  return injectViewportAndScript(content, MEMORY_LAZY_MEDIA_SCRIPT);
}

/**
 * Prepare an HTML page inside a hosted multi-file static site.
 * Keeps all site JS/CSS/media untouched and only adds viewport + iframe height reporter.
 */
export function prepareSiteHtmlDocument(content: string): string {
  return injectViewportAndScript(content, SITE_HEIGHT_REPORTER_SCRIPT);
}
