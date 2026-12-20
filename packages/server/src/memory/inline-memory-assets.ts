import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type Database from 'better-sqlite3';

const INLINE_MEDIA_SRC_RE = /(<(?:video|audio|source|img)\b[^>]*\bsrc\s*=\s*)(["'])(data:[^"']+)(\2[^>]*>)/gi;
const INLINE_MEDIA_POSTER_RE = /(<video\b[^>]*\bposter\s*=\s*)(["'])(data:[^"']+)(\2[^>]*>)/gi;
const INLINE_MEDIA_ATTR_RES = [INLINE_MEDIA_SRC_RE, INLINE_MEDIA_POSTER_RE] as const;
const DEFAULT_MAX_INLINE_MEDIA_BYTES = 128 * 1024 * 1024;
const SAFE_INLINE_IMAGE_TYPES = new Set(['image/avif', 'image/gif', 'image/jpeg', 'image/png', 'image/webp']);
const MEMORY_CACHE_LIMIT = 4_000;

interface ParsedInlineMedia {
  contentType: string;
  extension: string;
  payload: string;
  base64: boolean;
}

export interface InlineMemoryAsset {
  file_path: string;
  filename: string;
  content_type: string;
  byte_size: number;
  sha256?: string;
}

export function inlineDocumentVersion(updatedAt: string): string {
  return crypto.createHash('sha256').update(updatedAt).digest('hex').slice(0, 16);
}

export function inlineAssetTokenId(documentId: string, index: number, version: string): string {
  return `inline:${documentId}:${index}:${version}`;
}

export function rewriteInlineMediaDataUris(
  html: string,
  makeUrl: (input: { index: number; contentType: string; extension: string }) => string,
): { content: string; count: number } {
  let index = 0;
  let content = html;
  for (const attrRe of INLINE_MEDIA_ATTR_RES) {
    attrRe.lastIndex = 0;
    content = content.replace(attrRe, (full, prefix: string, quote: string, dataUri: string, suffix: string) => {
      const parsed = parseInlineMediaDataUri(dataUri);
      if (!parsed) return full;
      const current = index;
      index += 1;
      return `${prefix}${quote}${makeUrl({ index: current, contentType: parsed.contentType, extension: parsed.extension })}${suffix}`;
    });
    attrRe.lastIndex = 0;
  }
  return { content, count: index };
}

export class InlineMemoryAssetCache {
  private readonly db: Database.Database;
  private readonly dir: string;
  private readonly maxBytes: number;
  private readonly memCache = new Map<string, InlineMemoryAsset>();

  constructor(db: Database.Database, dataDir: string, maxBytes = DEFAULT_MAX_INLINE_MEDIA_BYTES) {
    this.db = db;
    this.dir = path.join(dataDir, 'memory-inline-cache');
    this.maxBytes = maxBytes;
    fs.mkdirSync(this.dir, { recursive: true });
  }

  private remember(cacheKey: string, asset: InlineMemoryAsset): InlineMemoryAsset {
    if (this.memCache.size >= MEMORY_CACHE_LIMIT) {
      const oldest = this.memCache.keys().next().value;
      if (oldest) this.memCache.delete(oldest);
    }
    this.memCache.set(cacheKey, asset);
    return asset;
  }

  resolve(documentId: string, index: number, version: string): InlineMemoryAsset | null {
    if (!Number.isSafeInteger(index) || index < 0) return null;
    const cacheKey = crypto.createHash('sha256').update(`${documentId}\0${version}\0${index}`).digest('hex');

    // Fast path 1: hot in-memory lookup (0.01ms, skips SQLite + regex completely!).
    const hot = this.memCache.get(cacheKey);
    if (hot) return hot;

    const filePath = path.join(this.dir, cacheKey);
    const metaPath = `${filePath}.meta.json`;

    // Fast path 2: warm disk cache + sidecar metadata (0.2ms, skips SQLite + regex!).
    try {
      const stat = fs.statSync(filePath);
      if (stat.isFile() && stat.size > 0) {
        const rawMeta = fs.readFileSync(metaPath, 'utf8');
        const meta = JSON.parse(rawMeta) as { filename?: string; content_type?: string };
        if (meta.filename && meta.content_type) {
          return this.remember(cacheKey, {
            file_path: filePath,
            filename: meta.filename,
            content_type: meta.content_type,
            byte_size: stat.size,
            sha256: cacheKey,
          });
        }
      }
    } catch {
      // Cache miss or legacy cache entry without .meta.json — populate below.
    }

    const row = this.db
      .prepare('SELECT content, content_type, updated_at FROM documents WHERE id = ?')
      .get(documentId) as { content: Buffer | string; content_type: string; updated_at: string } | undefined;
    if (!row || row.content_type !== 'text/html' || inlineDocumentVersion(row.updated_at) !== version) return null;

    const parsed = findInlineMediaDataUri(row.content.toString(), index);
    if (!parsed) return null;
    const filename = `inline-media-${index + 1}.${parsed.extension}`;

    const writeMeta = () => {
      try {
        fs.writeFileSync(metaPath, JSON.stringify({ filename, content_type: parsed.contentType }), { mode: 0o600 });
      } catch {
        /* best-effort sidecar */
      }
    };

    try {
      const stat = fs.statSync(filePath);
      if (stat.isFile() && stat.size > 0) {
        writeMeta();
        return this.remember(cacheKey, {
          file_path: filePath,
          filename,
          content_type: parsed.contentType,
          byte_size: stat.size,
          sha256: cacheKey,
        });
      }
    } catch {
      // Decode and populate the cache below.
    }

    const data = decodeInlineMedia(parsed);
    if (!data || data.length === 0 || data.length > this.maxBytes) return null;
    const tmp = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(tmp, data, { flag: 'wx', mode: 0o600 });
      fs.renameSync(tmp, filePath);
    } catch (error) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        // Best-effort cleanup only.
      }
      try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile() || stat.size <= 0) return null;
      } catch {
        throw error;
      }
    }
    writeMeta();
    return this.remember(cacheKey, {
      file_path: filePath,
      filename,
      content_type: parsed.contentType,
      byte_size: data.length,
      sha256: cacheKey,
    });
  }
}

function findInlineMediaDataUri(html: string, targetIndex: number): ParsedInlineMedia | null {
  let validIndex = 0;
  for (const attrRe of INLINE_MEDIA_ATTR_RES) {
    attrRe.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = attrRe.exec(html)) !== null) {
      const parsed = parseInlineMediaDataUri(match[3] || '');
      if (!parsed) continue;
      if (validIndex === targetIndex) {
        attrRe.lastIndex = 0;
        return parsed;
      }
      validIndex += 1;
    }
    attrRe.lastIndex = 0;
  }
  return null;
}

function parseInlineMediaDataUri(dataUri: string): ParsedInlineMedia | null {
  const match = dataUri.match(/^data:([^;,]+)((?:;[^,]*)*?),(.*)$/is);
  if (!match) return null;
  const contentType = match[1]!.trim().toLowerCase();
  if (!/^(?:video|audio)\//.test(contentType) && !SAFE_INLINE_IMAGE_TYPES.has(contentType)) return null;
  return {
    contentType,
    extension: extensionForContentType(contentType),
    payload: match[3] || '',
    base64: /(?:^|;)base64(?:;|$)/i.test(match[2] || ''),
  };
}

function decodeInlineMedia(parsed: ParsedInlineMedia): Buffer | null {
  try {
    return parsed.base64
      ? Buffer.from(parsed.payload.replace(/\s+/g, ''), 'base64')
      : Buffer.from(decodeURIComponent(parsed.payload), 'utf8');
  } catch {
    return null;
  }
}

function extensionForContentType(contentType: string): string {
  switch (contentType) {
    case 'video/mp4':
      return 'mp4';
    case 'video/webm':
      return 'webm';
    case 'video/quicktime':
      return 'mov';
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/mp4':
      return 'm4a';
    case 'audio/wav':
    case 'audio/x-wav':
      return 'wav';
    case 'audio/ogg':
      return 'ogg';
    case 'image/avif':
      return 'avif';
    case 'image/gif':
      return 'gif';
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    default:
      return 'bin';
  }
}
