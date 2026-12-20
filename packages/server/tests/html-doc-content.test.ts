import { describe, expect, it } from 'vitest';
import {
  HTML_DOC_CONTENT_CSP,
  HTML_DOC_HEIGHT_MESSAGE,
  HTML_DOC_MEDIA_VIEWPORT_MESSAGE,
  prepareIframeHtmlDocument,
} from '../src/memory/html-doc-content.js';
import { call, rawRequest, startTestServer, type ServerKit } from './helpers.js';

const VIEWPORT_META = '<meta name="viewport" content="width=device-width, initial-scale=1">';

describe('prepareIframeHtmlDocument', () => {
  it('injects a viewport meta into <head> when missing', () => {
    const out = prepareIframeHtmlDocument('<!doctype html><html><head><title>t</title></head><body>hi</body></html>');
    expect(out).toContain(VIEWPORT_META);
    expect(out.indexOf(VIEWPORT_META)).toBeLessThan(out.indexOf('<title>'));
  });

  it('keeps an existing viewport meta untouched', () => {
    const html = '<html><head><meta name="viewport" content="width=999"></head><body>x</body></html>';
    const out = prepareIframeHtmlDocument(html);
    expect(out.match(/name="viewport"/g)).toHaveLength(1);
    expect(out).toContain('width=999');
    expect(out).not.toContain('initial-scale=1');
  });

  it('appends the lazy-media script before </body>', () => {
    const out = prepareIframeHtmlDocument('<html><body><p>a</p></body></html>');
    const scriptAt = out.indexOf('data-metabot-lazy-media');
    expect(scriptAt).toBeGreaterThan(-1);
    expect(scriptAt).toBeLessThan(out.lastIndexOf('</body>'));
    expect(out).toContain(HTML_DOC_MEDIA_VIEWPORT_MESSAGE);
  });

  it('injects the document-height reporter for reader auto-resize', () => {
    const out = prepareIframeHtmlDocument('<html><body><p>a</p></body></html>');
    expect(out).toContain(HTML_DOC_HEIGHT_MESSAGE);
    expect(out).toContain('postMessage');
  });

  it('appends the script at the end when no </body> exists', () => {
    const out = prepareIframeHtmlDocument('<p>fragment</p>');
    expect(out.trimEnd().endsWith('</script>')).toBe(true);
  });
});

describe('GET /api/memory/documents/:id/content.html', () => {
  const HTML = '<!doctype html><html><head><title>report</title></head><body><h1>report</h1></body></html>';

  async function setup(): Promise<{ kit: ServerKit; docId: string }> {
    const kit = await startTestServer('html-doc-content');
    const created = await call(kit.baseUrl, 'POST', '/api/memory/documents', kit.adminToken, {
      title: '报告',
      content: HTML,
      content_type: 'text/html',
      path: '/reports/demo',
    });
    expect(created.status).toBe(201);
    return { kit, docId: created.body.id as string };
  }

  it('serves prepared HTML with sandbox CSP and an ETag', async () => {
    const { kit, docId } = await setup();
    try {
      const res = await rawRequest(kit.port, 'GET', `/api/memory/documents/${docId}/content.html`, {
        Authorization: `Bearer ${kit.adminToken}`,
      });
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.headers['content-security-policy']).toBe(HTML_DOC_CONTENT_CSP);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['cache-control']).toContain('private');
      const etag = res.headers['etag'];
      expect(etag).toMatch(/^W\/"/);
      expect(res.body).toContain('<h1>report</h1>');
      expect(res.body).toContain('name="viewport"');
      expect(res.body).toContain('data-metabot-lazy-media');

      const cached = await rawRequest(kit.port, 'GET', `/api/memory/documents/${docId}/content.html`, {
        Authorization: `Bearer ${kit.adminToken}`,
        'If-None-Match': String(etag),
      });
      expect(cached.status).toBe(304);
      expect(cached.body).toBe('');
    } finally {
      await kit.cleanup();
    }
  });

  it('rejects non-HTML documents and unknown docs', async () => {
    const { kit } = await setup();
    try {
      const md = await call(kit.baseUrl, 'POST', '/api/memory/documents', kit.adminToken, {
        title: 'notes',
        content: '# hello',
        path: '/notes/demo',
      });
      expect(md.status).toBe(201);
      expect((await call(kit.baseUrl, 'GET', `/api/memory/documents/${md.body.id}/content.html`, kit.adminToken)).status).toBe(404);
      expect(
        (await call(kit.baseUrl, 'GET', '/api/memory/documents/does-not-exist/content.html', kit.adminToken)).status,
      ).toBe(404);
    } finally {
      await kit.cleanup();
    }
  });

  it('supports plain-path lookup with per-segment encoding', async () => {
    const { kit } = await setup();
    try {
      const res = await rawRequest(kit.port, 'GET', '/api/memory/documents//reports/demo/content.html', {
        Authorization: `Bearer ${kit.adminToken}`,
      });
      expect(res.status).toBe(200);
      expect(res.body).toContain('<h1>report</h1>');
    } finally {
      await kit.cleanup();
    }
  });
});

describe('GET /api/memory/documents/:id?content=0', () => {
  it('omits the content payload but keeps metadata and collaborators', async () => {
    const kit = await startTestServer('html-doc-meta');
    try {
      const created = await call(kit.baseUrl, 'POST', '/api/memory/documents', kit.adminToken, {
        title: '报告',
        content: '<html><body>heavy</body></html>',
        content_type: 'text/html',
        path: '/reports/meta-demo',
      });
      expect(created.status).toBe(201);

      const meta = await call(kit.baseUrl, 'GET', `/api/memory/documents/${created.body.id}?content=0`, kit.adminToken);
      expect(meta.status).toBe(200);
      expect(meta.body.title).toBe('报告');
      expect('content' in meta.body).toBe(false);
      expect(meta.body.collaborators).toEqual([]);

      const full = await call(kit.baseUrl, 'GET', `/api/memory/documents/${created.body.id}`, kit.adminToken);
      expect(full.status).toBe(200);
      expect(full.body.content).toContain('heavy');
    } finally {
      await kit.cleanup();
    }
  });
});
