import { describe, it, expect, afterEach } from 'vitest';
import { call, startTestServer, type ServerKit } from './helpers.js';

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
  path: string,
  token: string | null,
  body?: Buffer,
  contentType = 'application/octet-stream',
  extraHeaders: Record<string, string> = {},
): Promise<{ status: number; text: string; contentType: string | null; headers: Headers }> {
  const headers: Record<string, string> = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = contentType;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body,
  });
  return {
    status: res.status,
    text: await res.text(),
    contentType: res.headers.get('content-type'),
    headers: res.headers,
  };
}

describe('memory assets', () => {
  it('uploads, lists, and serves an asset through document ACL', async () => {
    server = await startTestServer('memory-assets');
    const { baseUrl, adminToken } = server;
    const create = await call(baseUrl, 'POST', '/api/memory/documents', adminToken, {
      path: '/shared/media/page',
      title: 'page',
      content: '<video src="clip.mp4"></video>',
      content_type: 'text/html',
      shared: true,
    });
    expect(create.status).toBe(201);

    const upload = await raw(
      baseUrl,
      'POST',
      `/api/memory/documents/${encodeURIComponent(create.body.id)}/assets?filename=clip.mp4`,
      adminToken,
      Buffer.from('fake-video'),
      'video/mp4',
    );
    expect(upload.status).toBe(201);
    const asset = JSON.parse(upload.text);
    expect(asset.filename).toBe('clip.mp4');
    expect(asset.url).toMatch(/^\/api\/memory\/assets\//);

    const list = await call(
      baseUrl,
      'GET',
      `/api/memory/documents/${encodeURIComponent(create.body.id)}/assets`,
      adminToken,
    );
    expect(list.status).toBe(200);
    expect(list.body.assets).toHaveLength(1);

    const served = await raw(baseUrl, 'GET', asset.url, adminToken);
    expect(served.status).toBe(200);
    expect(served.contentType).toContain('video/mp4');
    expect(served.text).toBe('fake-video');

    const range = await raw(baseUrl, 'GET', asset.url, adminToken, undefined, 'application/octet-stream', {
      Range: 'bytes=2-5',
    });
    expect(range.status).toBe(206);
    expect(range.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(range.headers.get('content-length')).toBe('4');
    expect(range.text).toBe('ke-v');

    const unsatisfiable = await raw(baseUrl, 'GET', asset.url, adminToken, undefined, 'application/octet-stream', {
      Range: 'bytes=99-120',
    });
    expect(unsatisfiable.status).toBe(416);
    expect(unsatisfiable.headers.get('content-range')).toBe('bytes */10');

    const update = await call(
      baseUrl,
      'PATCH',
      `/api/memory/documents/${encodeURIComponent(create.body.id)}`,
      adminToken,
      {
        content: `<video src="${asset.url}"></video>`,
      },
    );
    expect(update.status).toBe(200);

    const doc = await call(baseUrl, 'GET', `/api/memory/documents/${encodeURIComponent(create.body.id)}`, adminToken);
    expect(doc.status).toBe(200);
    expect(doc.body.content).toContain('asset_token=');
    const signedUrl = String(doc.body.content).match(/src="([^"]+)"/)?.[1];
    expect(signedUrl).toBeTruthy();

    const signedRange = await raw(baseUrl, 'GET', signedUrl!, null, undefined, 'application/octet-stream', {
      Range: 'bytes=2-5',
    });
    expect(signedRange.status).toBe(206);
    expect(signedRange.headers.get('content-range')).toBe('bytes 2-5/10');
    expect(signedRange.text).toBe('ke-v');
  });

  it('does not allow a reader of a shared doc to upload assets', async () => {
    server = await startTestServer('memory-assets-acl');
    const { baseUrl, adminToken, handle } = server;
    const { token: memberToken } = handle.credentialsStore.issue({
      botName: 'reader',
      ownerName: 'reader',
      role: 'member',
    });
    const create = await call(baseUrl, 'POST', '/api/memory/documents', adminToken, {
      path: '/shared/media/page',
      title: 'page',
      content: '<video src="clip.mp4"></video>',
      content_type: 'text/html',
      shared: true,
    });
    expect(create.status).toBe(201);

    const read = await call(baseUrl, 'GET', `/api/memory/documents/${encodeURIComponent(create.body.id)}`, memberToken);
    expect(read.status).toBe(200);

    const upload = await raw(
      baseUrl,
      'POST',
      `/api/memory/documents/${encodeURIComponent(create.body.id)}/assets?filename=clip.mp4`,
      memberToken,
      Buffer.from('fake-video'),
      'video/mp4',
    );
    expect(upload.status).toBe(403);
  });

  it('rewrites legacy inline video into a signed lazy asset without mutating the document', async () => {
    server = await startTestServer('memory-inline-assets');
    const { baseUrl, adminToken } = server;
    const videoBytes = Buffer.from('legacy-inline-video');
    const originalContent = `<video controls src="data:video/mp4;base64,${videoBytes.toString('base64')}"></video>`;
    const create = await call(baseUrl, 'POST', '/api/memory/documents', adminToken, {
      path: '/shared/media/legacy-inline',
      title: 'legacy inline',
      content: originalContent,
      content_type: 'text/html',
      shared: true,
    });
    expect(create.status).toBe(201);

    const doc = await call(baseUrl, 'GET', `/api/memory/documents/${encodeURIComponent(create.body.id)}`, adminToken);
    expect(doc.status).toBe(200);
    expect(doc.body.content).not.toContain('data:video/mp4');
    expect(doc.body.content).toContain('/api/memory/inline-assets/');
    const signedUrl = String(doc.body.content).match(/src="([^"]+)"/)?.[1];
    expect(signedUrl).toBeTruthy();

    const served = await raw(baseUrl, 'GET', signedUrl!, null);
    expect(served.status).toBe(200);
    expect(served.contentType).toContain('video/mp4');
    expect(Buffer.from(served.text)).toEqual(videoBytes);

    const range = await raw(baseUrl, 'GET', signedUrl!, null, undefined, 'application/octet-stream', {
      Range: 'bytes=7-12',
    });
    expect(range.status).toBe(206);
    expect(range.text).toBe('inline');

    const stored = server.handle.memoryStore.database
      .prepare('SELECT content FROM documents WHERE id = ?')
      .get(create.body.id) as { content: Buffer | string };
    expect(stored.content.toString()).toBe(originalContent);
  });
});
