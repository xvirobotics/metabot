import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type Database from 'better-sqlite3';
import type { Credential } from '../auth/credentials.js';
import type { MemoryStore } from './memory-store.js';
import { ensureMp4Faststart } from './mp4-faststart.js';

export interface MemoryAsset {
  id: string;
  document_id: string;
  filename: string;
  content_type: string;
  byte_size: number;
  sha256: string;
  created_by: string;
  created_at: string;
}

export interface MemoryAssetWithPath extends MemoryAsset {
  file_path: string;
}

function nowISO(): string {
  return new Date().toISOString();
}

function cleanFilename(raw: string): string {
  const base = path.basename(raw.replace(/\\/g, '/')).trim();
  return base.replace(/[^A-Za-z0-9._ -]+/g, '_') || 'asset.bin';
}

export class MemoryAssetStore {
  private db: Database.Database;
  private dir: string;

  constructor(db: Database.Database, dataDir: string) {
    this.db = db;
    this.dir = path.join(dataDir, 'memory-assets');
    fs.mkdirSync(this.dir, { recursive: true });
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS memory_assets (
        id           TEXT PRIMARY KEY,
        document_id  TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        filename     TEXT NOT NULL,
        content_type TEXT NOT NULL,
        byte_size    INTEGER NOT NULL,
        sha256       TEXT NOT NULL,
        created_by   TEXT NOT NULL,
        created_at   TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS memory_assets_document_idx ON memory_assets(document_id, created_at);
    `);
  }

  createForDocument(input: {
    documentId: string;
    filename: string;
    contentType?: string;
    data: Buffer;
  }, cred: Credential): MemoryAsset {
    const id = crypto.randomUUID();
    const filename = cleanFilename(input.filename);
    const contentType = input.contentType?.trim() || 'application/octet-stream';
    const sha256 = crypto.createHash('sha256').update(input.data).digest('hex');
    const filePath = this.filePath(id);
    fs.writeFileSync(filePath, input.data, { flag: 'wx' });
    const now = nowISO();
    try {
      this.db.prepare(
        'INSERT INTO memory_assets (id, document_id, filename, content_type, byte_size, sha256, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(id, input.documentId, filename, contentType, input.data.length, sha256, cred.botName, now);
    } catch (err) {
      try { fs.unlinkSync(filePath); } catch { /* ignore cleanup failure */ }
      throw err;
    }
    if (contentType === 'video/mp4') {
      void ensureMp4Faststart(filePath);
    }
    return {
      id,
      document_id: input.documentId,
      filename,
      content_type: contentType,
      byte_size: input.data.length,
      sha256,
      created_by: cred.botName,
      created_at: now,
    };
  }

  listForDocument(documentId: string): MemoryAsset[] {
    return this.db.prepare(
      'SELECT id, document_id, filename, content_type, byte_size, sha256, created_by, created_at FROM memory_assets WHERE document_id = ? ORDER BY created_at ASC',
    ).all(documentId) as MemoryAsset[];
  }

  getReadableAsset(id: string, memory: MemoryStore, cred: Credential): MemoryAssetWithPath | null {
    const row = this.db.prepare(
      'SELECT id, document_id, filename, content_type, byte_size, sha256, created_by, created_at FROM memory_assets WHERE id = ?',
    ).get(id) as MemoryAsset | undefined;
    if (!row) return null;
    const doc = memory.getDocument(row.document_id, cred);
    if (!doc) return null;
    const filePath = this.filePath(row.id);
    if (!fs.existsSync(filePath)) return null;
    return { ...row, file_path: filePath };
  }

  getAssetById(id: string): MemoryAssetWithPath | null {
    const row = this.db.prepare(
      'SELECT id, document_id, filename, content_type, byte_size, sha256, created_by, created_at FROM memory_assets WHERE id = ?',
    ).get(id) as MemoryAsset | undefined;
    if (!row) return null;
    const filePath = this.filePath(row.id);
    if (!fs.existsSync(filePath)) return null;
    return { ...row, file_path: filePath };
  }

  private filePath(id: string): string {
    return path.join(this.dir, id);
  }
}
