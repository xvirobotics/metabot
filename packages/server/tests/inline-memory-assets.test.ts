import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import {
  InlineMemoryAssetCache,
  inlineAssetTokenId,
  inlineDocumentVersion,
  rewriteInlineMediaDataUris,
} from '../src/memory/inline-memory-assets.js';

const cleanup: string[] = [];

afterEach(() => {
  for (const dir of cleanup.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('inline memory media compatibility cache', () => {
  it('rewrites valid video/audio and safe raster image data URIs', () => {
    const video = Buffer.from('video-bytes').toString('base64');
    const audio = Buffer.from('audio-bytes').toString('base64');
    const html = [
      `<video src="data:video/mp4;base64,${video}"></video>`,
      `<audio src='data:audio/ogg;base64,${audio}'></audio>`,
      '<img src="data:image/png;base64,AAAA">',
      '<video poster="data:image/jpeg;base64,BBBB"></video>',
      '<img src="data:image/svg+xml;base64,CCCC">',
    ].join('');
    const rewritten = rewriteInlineMediaDataUris(html, ({ index, extension }) => `/inline/${index}.${extension}`);

    expect(rewritten.count).toBe(4);
    expect(rewritten.content).toContain('<video src="/inline/0.mp4">');
    expect(rewritten.content).toContain("<audio src='/inline/1.ogg'>");
    expect(rewritten.content).toContain('<img src="/inline/2.png">');
    expect(rewritten.content).toContain('<video poster="/inline/3.jpg">');
    expect(rewritten.content).toContain('data:image/svg+xml;base64,CCCC');
    expect(rewritten.content).not.toContain('data:video/mp4');
    expect(rewritten.content).not.toContain('data:audio/ogg');
  });

  it('decodes requested inline raster images through the same disk cache', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'metabot-inline-image-'));
    cleanup.push(dir);
    const db = new Database(':memory:');
    db.exec('CREATE TABLE documents (id TEXT PRIMARY KEY, content BLOB, content_type TEXT, updated_at TEXT)');
    const updatedAt = '2026-08-05T12:00:00.000Z';
    const bytes = Buffer.from('jpeg-bytes');
    db.prepare('INSERT INTO documents VALUES (?, ?, ?, ?)').run(
      'doc-image',
      `<img src="data:image/jpeg;base64,${bytes.toString('base64')}">`,
      'text/html',
      updatedAt,
    );

    const cache = new InlineMemoryAssetCache(db, dir);
    const image = cache.resolve('doc-image', 0, inlineDocumentVersion(updatedAt));

    expect(image?.content_type).toBe('image/jpeg');
    expect(image?.filename).toBe('inline-media-1.jpg');
    expect(fs.readFileSync(image!.file_path)).toEqual(bytes);
    db.close();
  });

  it('decodes a requested legacy inline video once and reuses the disk cache', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'metabot-inline-media-'));
    cleanup.push(dir);
    const db = new Database(':memory:');
    db.exec('CREATE TABLE documents (id TEXT PRIMARY KEY, content BLOB, content_type TEXT, updated_at TEXT)');
    const updatedAt = '2026-07-17T12:00:00.000Z';
    const bytes = Buffer.from('legacy-video-bytes');
    db.prepare('INSERT INTO documents VALUES (?, ?, ?, ?)').run(
      'doc-1',
      `<video src="data:video/mp4;base64,${bytes.toString('base64')}"></video>`,
      'text/html',
      updatedAt,
    );

    const cache = new InlineMemoryAssetCache(db, dir);
    const version = inlineDocumentVersion(updatedAt);
    const first = cache.resolve('doc-1', 0, version);
    const second = cache.resolve('doc-1', 0, version);

    expect(first).not.toBeNull();
    expect(first?.content_type).toBe('video/mp4');
    expect(first?.filename).toBe('inline-media-1.mp4');
    expect(fs.readFileSync(first!.file_path)).toEqual(bytes);
    expect(second?.file_path).toBe(first?.file_path);
    expect(cache.resolve('doc-1', 0, 'stale-version')).toBeNull();
    expect(inlineAssetTokenId('doc-1', 0, version)).toBe(`inline:doc-1:0:${version}`);
    db.close();
  });
});
