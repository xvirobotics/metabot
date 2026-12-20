import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as http from 'node:http';
import type Database from 'better-sqlite3';
import { ensureMp4Faststart } from './mp4-faststart.js';

export interface MemorySite {
  document_id: string;
  entry_file: string;
  file_count: number;
  total_bytes: number;
  site_version: string;
  updated_at: string;
}

export interface MemorySiteFile {
  document_id: string;
  rel_path: string;
  content_type: string;
  byte_size: number;
  sha256: string;
  updated_at: string;
}

export const DEFAULT_MAX_SITE_FILE_BYTES = 1024 * 1024 * 1024; // 1 GB per file
export const DEFAULT_MAX_SITE_TOTAL_BYTES = 4 * 1024 * 1024 * 1024; // 4 GB per site

export const SITE_MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.obj': 'text/plain; charset=utf-8',
  '.stl': 'model/stl',
  '.urdf': 'application/xml; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.ply': 'application/octet-stream',
  '.pcd': 'application/octet-stream',
  '.csv': 'text/csv; charset=utf-8',
  '.tsv': 'text/tab-separated-values; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.gz': 'application/gzip',
  '.tgz': 'application/gzip',
};

export function mimeForSitePath(relPath: string, explicit?: string): string {
  const ext = path.extname(relPath).toLowerCase();
  if (SITE_MIME_TYPES[ext]) return SITE_MIME_TYPES[ext];
  const cleaned = explicit?.split(';')[0]?.trim().toLowerCase();
  if (cleaned && cleaned !== 'application/octet-stream') return explicit!.trim();
  return 'application/octet-stream';
}

/**
 * Normalize and validate a relative POSIX path inside a hosted site.
 * Returns null if the path is empty, absolute, contains null bytes, or attempts traversal.
 */
export function normalizeSiteRelPath(raw: string): string | null {
  if (!raw || raw.includes('\0')) return null;
  const replaced = raw.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!replaced) return null;
  const segments = replaced.split('/').filter((s) => s.length > 0);
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (seg === '.' || seg === '..' || seg.length > 255) return null;
  }
  return segments.join('/');
}

function nowISO(): string {
  return new Date().toISOString();
}

export class MemorySiteStore {
  private readonly db: Database.Database;
  private readonly rootDir: string;

  constructor(db: Database.Database, dataDir: string) {
    this.db = db;
    this.rootDir = path.join(dataDir, 'memory-sites');
    fs.mkdirSync(this.rootDir, { recursive: true });
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS memory_sites (
        document_id  TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
        entry_file   TEXT NOT NULL DEFAULT 'index.html',
        file_count   INTEGER NOT NULL DEFAULT 0,
        total_bytes  INTEGER NOT NULL DEFAULT 0,
        site_version TEXT NOT NULL,
        updated_at   TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS memory_site_files (
        document_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        rel_path     TEXT NOT NULL,
        content_type TEXT NOT NULL,
        byte_size    INTEGER NOT NULL,
        sha256       TEXT NOT NULL,
        updated_at   TEXT NOT NULL,
        PRIMARY KEY (document_id, rel_path)
      );
      CREATE INDEX IF NOT EXISTS memory_site_files_doc_idx ON memory_site_files(document_id);
    `);
  }

  private siteDir(documentId: string): string {
    // documentId is a UUID; sanitize defensively so it can never escape rootDir.
    const safeId = documentId.replace(/[^A-Za-z0-9_-]/g, '_');
    return path.join(this.rootDir, safeId);
  }

  private absFilePath(documentId: string, relPath: string): string {
    const base = path.resolve(this.siteDir(documentId));
    const resolved = path.resolve(base, relPath);
    if (resolved !== base && !resolved.startsWith(`${base}${path.sep}`)) {
      throw Object.assign(new Error('invalid_site_path'), { statusCode: 400 });
    }
    return resolved;
  }

  getSite(documentId: string): MemorySite | null {
    const row = this.db
      .prepare('SELECT document_id, entry_file, file_count, total_bytes, site_version, updated_at FROM memory_sites WHERE document_id = ?')
      .get(documentId) as MemorySite | undefined;
    return row ?? null;
  }

  listFiles(documentId: string): MemorySiteFile[] {
    return this.db
      .prepare(
        'SELECT document_id, rel_path, content_type, byte_size, sha256, updated_at FROM memory_site_files WHERE document_id = ? ORDER BY rel_path ASC',
      )
      .all(documentId) as MemorySiteFile[];
  }

  /**
   * Stream an incoming HTTP upload directly to disk while computing SHA-256.
   * Uses O(1) RAM regardless of file size (works seamlessly for 500MB+ videos).
   */
  async putStreamedFile(
    documentId: string,
    rawRelPath: string,
    req: http.IncomingMessage,
    opts?: { contentType?: string; maxFileBytes?: number; maxTotalBytes?: number },
  ): Promise<MemorySiteFile> {
    const relPath = normalizeSiteRelPath(rawRelPath);
    if (!relPath) throw Object.assign(new Error('invalid_site_path'), { statusCode: 400 });

    const maxFileBytes = opts?.maxFileBytes ?? DEFAULT_MAX_SITE_FILE_BYTES;
    const maxTotalBytes = opts?.maxTotalBytes ?? DEFAULT_MAX_SITE_TOTAL_BYTES;

    const absPath = this.absFilePath(documentId, relPath);
    const parent = path.dirname(absPath);
    await fs.promises.mkdir(parent, { recursive: true });

    const tmpPath = `${absPath}.upload.${process.pid}.${crypto.randomUUID()}.tmp`;
    const hash = crypto.createHash('sha256');
    let byteSize = 0;

    try {
      await new Promise<void>((resolve, reject) => {
        const out = fs.createWriteStream(tmpPath, { mode: 0o644 });
        let finished = false;
        const fail = (err: Error) => {
          if (finished) return;
          finished = true;
          out.destroy();
          reject(err);
        };
        req.on('data', (chunk: Buffer) => {
          if (finished) return;
          byteSize += chunk.length;
          if (byteSize > maxFileBytes) {
            fail(Object.assign(new Error('payload_too_large'), { statusCode: 413 }));
            return;
          }
          hash.update(chunk);
          if (!out.write(chunk)) {
            req.pause();
            out.once('drain', () => {
              if (!finished) req.resume();
            });
          }
        });
        req.on('end', () => {
          if (finished) return;
          out.end();
        });
        req.on('error', fail);
        out.on('error', fail);
        out.on('finish', () => {
          if (finished) return;
          finished = true;
          resolve();
        });
      });

      // Check aggregate site quota before committing.
      const existing = this.db
        .prepare('SELECT byte_size FROM memory_site_files WHERE document_id = ? AND rel_path = ?')
        .get(documentId, relPath) as { byte_size: number } | undefined;
      const currentTotal = (
        this.db
          .prepare('SELECT COALESCE(SUM(byte_size), 0) AS total FROM memory_site_files WHERE document_id = ?')
          .get(documentId) as { total: number }
      ).total;
      const projectedTotal = currentTotal - (existing?.byte_size ?? 0) + byteSize;
      if (projectedTotal > maxTotalBytes) {
        throw Object.assign(new Error('site_quota_exceeded'), { statusCode: 413 });
      }

      await fs.promises.rename(tmpPath, absPath);
      // Remove any stale faststart sibling when replacing an mp4.
      await fs.promises.unlink(`${absPath}.faststart.mp4`).catch(() => {});
    } catch (err) {
      await fs.promises.unlink(tmpPath).catch(() => {});
      throw err;
    }

    const sha256 = hash.digest('hex');
    const contentType = mimeForSitePath(relPath, opts?.contentType);
    const now = nowISO();

    this.db
      .prepare(
        `INSERT INTO memory_site_files (document_id, rel_path, content_type, byte_size, sha256, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(document_id, rel_path) DO UPDATE SET
           content_type = excluded.content_type,
           byte_size = excluded.byte_size,
           sha256 = excluded.sha256,
           updated_at = excluded.updated_at`,
      )
      .run(documentId, relPath, contentType, byteSize, sha256, now);

    // Ensure a memory_sites header row exists even before explicit finalize.
    this.recomputeSiteSummary(documentId);

    // Eagerly pre-compute faststart in background for mp4 videos so first play is instant.
    if (contentType === 'video/mp4') {
      void ensureMp4Faststart(absPath);
    }

    return {
      document_id: documentId,
      rel_path: relPath,
      content_type: contentType,
      byte_size: byteSize,
      sha256,
      updated_at: now,
    };
  }

  deleteFile(documentId: string, rawRelPath: string): boolean {
    const relPath = normalizeSiteRelPath(rawRelPath);
    if (!relPath) return false;
    const info = this.db
      .prepare('DELETE FROM memory_site_files WHERE document_id = ? AND rel_path = ?')
      .run(documentId, relPath);
    if (info.changes === 0) return false;
    try {
      const absPath = this.absFilePath(documentId, relPath);
      fs.rmSync(absPath, { force: true });
      fs.rmSync(`${absPath}.faststart.mp4`, { force: true });
    } catch {
      /* ignore */
    }
    this.recomputeSiteSummary(documentId);
    return true;
  }

  finalizeSite(
    documentId: string,
    opts?: { entryFile?: string; keepPaths?: string[] },
  ): MemorySite {
    if (Array.isArray(opts?.keepPaths)) {
      const keep = new Set<string>();
      for (const p of opts.keepPaths) {
        const norm = normalizeSiteRelPath(p);
        if (norm) keep.add(norm);
      }
      const existing = this.listFiles(documentId);
      for (const f of existing) {
        if (!keep.has(f.rel_path)) {
          this.deleteFile(documentId, f.rel_path);
        }
      }
    }
    const desiredEntry = opts?.entryFile ? normalizeSiteRelPath(opts.entryFile) : null;
    if (opts?.entryFile && !desiredEntry) {
      throw Object.assign(new Error('invalid_entry_file'), { statusCode: 400 });
    }
    return this.recomputeSiteSummary(documentId, desiredEntry ?? undefined);
  }

  private recomputeSiteSummary(documentId: string, explicitEntry?: string): MemorySite {
    const files = this.listFiles(documentId);
    const prev = this.getSite(documentId);
    let entryFile = explicitEntry || prev?.entry_file || 'index.html';
    if (!files.some((f) => f.rel_path === entryFile)) {
      const htmlFallback =
        files.find((f) => f.rel_path.toLowerCase() === 'index.html') ||
        files.find((f) => f.rel_path.toLowerCase().endsWith('.html')) ||
        files[0];
      if (htmlFallback) entryFile = htmlFallback.rel_path;
    }

    let totalBytes = 0;
    const versionHash = crypto.createHash('sha256').update(entryFile);
    for (const f of files) {
      totalBytes += f.byte_size;
      versionHash.update(`\0${f.rel_path}:${f.sha256}`);
    }
    const siteVersion = versionHash.digest('hex').slice(0, 12);
    const now = nowISO();

    this.db
      .prepare(
        `INSERT INTO memory_sites (document_id, entry_file, file_count, total_bytes, site_version, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(document_id) DO UPDATE SET
           entry_file = excluded.entry_file,
           file_count = excluded.file_count,
           total_bytes = excluded.total_bytes,
           site_version = excluded.site_version,
           updated_at = excluded.updated_at`,
      )
      .run(documentId, entryFile, files.length, totalBytes, siteVersion, now);

    return {
      document_id: documentId,
      entry_file: entryFile,
      file_count: files.length,
      total_bytes: totalBytes,
      site_version: siteVersion,
      updated_at: now,
    };
  }

  resolveFile(
    documentId: string,
    rawSubPath: string,
  ): { site: MemorySite; file: MemorySiteFile; absPath: string } | null {
    const site = this.getSite(documentId);
    if (!site || site.file_count === 0) return null;

    const trimmed = rawSubPath.replace(/^\/+/, '');
    const candidates: string[] = [];
    if (!trimmed) {
      candidates.push(site.entry_file);
    } else {
      const norm = normalizeSiteRelPath(trimmed);
      if (!norm) return null;
      candidates.push(norm);
      if (!path.extname(norm)) {
        candidates.push(`${norm}/index.html`);
      }
    }

    for (const candidate of candidates) {
      const row = this.db
        .prepare(
          'SELECT document_id, rel_path, content_type, byte_size, sha256, updated_at FROM memory_site_files WHERE document_id = ? AND rel_path = ?',
        )
        .get(documentId, candidate) as MemorySiteFile | undefined;
      if (!row) continue;
      const absPath = this.absFilePath(documentId, row.rel_path);
      if (fs.existsSync(absPath)) {
        return { site, file: row, absPath };
      }
    }
    return null;
  }

  deleteSite(documentId: string): void {
    this.db.prepare('DELETE FROM memory_site_files WHERE document_id = ?').run(documentId);
    this.db.prepare('DELETE FROM memory_sites WHERE document_id = ?').run(documentId);
    try {
      fs.rmSync(this.siteDir(documentId), { recursive: true, force: true });
    } catch {
      /* best-effort cleanup */
    }
  }
}
