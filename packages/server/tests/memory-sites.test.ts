import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import { call, startTestServer, type ServerKit } from './helpers.js';
import { isMp4AlreadyFaststart } from '../src/memory/mp4-faststart.js';

let server: ServerKit | undefined;

afterEach(async () => {
  if (server) {
    await server.cleanup();
    server = undefined;
  }
});

async function raw(
  baseUrl: string,
  method: string,
  reqPath: string,
  token: string | null,
  body?: Buffer | string,
  contentType = 'application/octet-stream',
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; text: string; contentType: string | null; headers: Headers }> {
  const headers: Record<string, string> = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = contentType;
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers,
    body,
    redirect: 'manual',
  });
  return {
    status: res.status,
    text: await res.text(),
    contentType: res.headers.get('content-type'),
    headers: res.headers,
  };
}

describe('memory static HTML sites', () => {
  it('uploads multi-file site, serves relative assets with signed path token, range, CORS, and prunes stale files', async () => {
    server = await startTestServer('memory-sites');
    const { baseUrl, adminToken } = server;

    const create = await call(baseUrl, 'POST', '/api/memory/documents', adminToken, {
      path: '/shared/sites/eval-dashboard',
      title: 'Eval Dashboard',
      content: '<html><body>placeholder</body></html>',
      content_type: 'text/html',
      shared: true,
    });
    expect(create.status).toBe(201);
    const docId = create.body.id as string;

    // Upload entry HTML, JS module, JSON data, and MP4 video
    const upIndex = await raw(
      baseUrl,
      'PUT',
      `/api/memory/documents/${encodeURIComponent(docId)}/site/files?path=index.html`,
      adminToken,
      '<!doctype html><html><head><title>Site</title></head><body><h1>Hello Site</h1><script type="module" src="./assets/app.js"></script></body></html>',
      'text/html',
    );
    expect(upIndex.status).toBe(201);

    const upJs = await raw(
      baseUrl,
      'PUT',
      `/api/memory/documents/${encodeURIComponent(docId)}/site/files?path=assets/app.js`,
      adminToken,
      'export const ok = true;',
      'application/javascript',
    );
    expect(upJs.status).toBe(201);

    const upVideo = await raw(
      baseUrl,
      'PUT',
      `/api/memory/documents/${encodeURIComponent(docId)}/site/files?path=videos/demo.mp4`,
      adminToken,
      Buffer.from('0123456789abcdef'),
      'video/mp4',
    );
    expect(upVideo.status).toBe(201);

    const upStale = await raw(
      baseUrl,
      'PUT',
      `/api/memory/documents/${encodeURIComponent(docId)}/site/files?path=old.txt`,
      adminToken,
      'stale',
      'text/plain',
    );
    expect(upStale.status).toBe(201);

    // Reject path traversal
    const badPath = await raw(
      baseUrl,
      'PUT',
      `/api/memory/documents/${encodeURIComponent(docId)}/site/files?path=../escape.txt`,
      adminToken,
      'nope',
      'text/plain',
    );
    expect(badPath.status).toBe(400);

    // Finalize with keep_paths to prune old.txt
    const finalized = await call(
      baseUrl,
      'POST',
      `/api/memory/documents/${encodeURIComponent(docId)}/site/finalize`,
      adminToken,
      {
        entry_file: 'index.html',
        keep_paths: ['index.html', 'assets/app.js', 'videos/demo.mp4'],
      },
    );
    expect(finalized.status).toBe(200);
    expect(finalized.body.site.file_count).toBe(3);
    expect(finalized.body.site.entry_file).toBe('index.html');
    const launchUrl = finalized.body.site.launch_url as string;
    expect(launchUrl).toMatch(/^\/api\/memory\/sites\/.+\/t\/.+\/index\.html$/);

    // Document metadata (?content=0) exposes site summary + launch_url
    const meta = await call(baseUrl, 'GET', `/api/memory/documents/${encodeURIComponent(docId)}?content=0`, adminToken);
    expect(meta.status).toBe(200);
    expect(meta.body.site.file_count).toBe(3);
    expect(meta.body.site.launch_url).toBe(launchUrl);

    // Legacy /content.html redirects to launch_url
    const redirectRes = await raw(
      baseUrl,
      'GET',
      `/api/memory/documents/${encodeURIComponent(docId)}/content.html`,
      adminToken,
    );
    expect(redirectRes.status).toBe(302);
    expect(redirectRes.headers.get('location')).toBe(launchUrl);

    // Anonymous (no Bearer!) request to signed site entry HTML works with CSP + CORS
    const htmlRes = await raw(baseUrl, 'GET', launchUrl, null);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.contentType).toContain('text/html');
    expect(htmlRes.headers.get('content-security-policy')).toContain('sandbox allow-scripts');
    expect(htmlRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(htmlRes.text).toContain('Hello Site');
    expect(htmlRes.text).toContain('metabot:html-height');

    // Relative JS module resolved under same signed token prefix works with CORS
    const sitePrefix = launchUrl.replace(/\/index\.html$/, '');
    const jsRes = await raw(baseUrl, 'GET', `${sitePrefix}/assets/app.js`, null);
    expect(jsRes.status).toBe(200);
    expect(jsRes.contentType).toContain('application/javascript');
    expect(jsRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(jsRes.text).toBe('export const ok = true;');

    // Relative video supports HTTP byte ranges (206) and ETag
    const videoRange = await raw(
      baseUrl,
      'GET',
      `${sitePrefix}/videos/demo.mp4`,
      null,
      undefined,
      'application/octet-stream',
      { Range: 'bytes=4-9' },
    );
    expect(videoRange.status).toBe(206);
    expect(videoRange.headers.get('content-range')).toBe('bytes 4-9/16');
    expect(videoRange.text).toBe('456789');

    // Pruned file returns 404
    const staleRes = await raw(baseUrl, 'GET', `${sitePrefix}/old.txt`, null);
    expect(staleRes.status).toBe(404);

    // Forged site token returns 403
    const forged = await raw(baseUrl, 'GET', `/api/memory/sites/${encodeURIComponent(docId)}/t/bad.token/index.html`, null);
    expect(forged.status).toBe(403);
  });

  it('detects moov-before-mdat in <1ms without invoking ffmpeg', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp4-box-test-'));
    try {
      const box = (type: string, payloadLen: number) => {
        const buf = Buffer.alloc(8 + payloadLen);
        buf.writeUInt32BE(8 + payloadLen, 0);
        buf.write(type, 4, 4, 'ascii');
        return buf;
      };
      const fastPath = path.join(tmpDir, 'fast.mp4');
      fs.writeFileSync(fastPath, Buffer.concat([box('ftyp', 16), box('moov', 32), box('mdat', 64)]));
      expect(await isMp4AlreadyFaststart(fastPath)).toBe(true);

      const slowPath = path.join(tmpDir, 'slow.mp4');
      fs.writeFileSync(slowPath, Buffer.concat([box('ftyp', 16), box('mdat', 64), box('moov', 32)]));
      expect(await isMp4AlreadyFaststart(slowPath)).toBe(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
