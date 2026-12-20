import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryAccessTracker } from '../src/memory/memory-access-tracker.js';
import { silentLogger } from './helpers.js';

const cleanup: string[] = [];

afterEach(() => {
  for (const dir of cleanup.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('MemoryAccessTracker', () => {
  it('keeps counters immediately visible while persisting them off the main thread', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'metabot-access-tracker-'));
    cleanup.push(dir);
    const dbPath = path.join(dir, 'central.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.exec(`
      CREATE TABLE documents (
        id TEXT PRIMARY KEY,
        access_count INTEGER NOT NULL DEFAULT 0,
        last_accessed_at TEXT
      );
      INSERT INTO documents (id) VALUES ('doc-1');
    `);
    const tracker = new MemoryAccessTracker(dbPath, silentLogger(), {
      workerEnabled: true,
      flushDelayMs: 60_000,
    });

    tracker.record('doc-1', '2026-08-05T07:00:00.000Z');
    tracker.record('doc-1', '2026-08-05T07:00:01.000Z');
    expect(tracker.apply({ id: 'doc-1', access_count: 0, last_accessed_at: null })).toMatchObject({
      access_count: 2,
      last_accessed_at: '2026-08-05T07:00:01.000Z',
    });

    await tracker.flush();
    expect(db.prepare('SELECT access_count, last_accessed_at FROM documents WHERE id = ?').get('doc-1')).toEqual({
      access_count: 2,
      last_accessed_at: '2026-08-05T07:00:01.000Z',
    });
    await tracker.close();
    db.close();
  });

  it('resolves the worker dependency independently of the process working directory', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'metabot-access-worker-cwd-'));
    cleanup.push(dir);
    const dbPath = path.join(dir, 'central.db');
    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.exec(`
      CREATE TABLE documents (
        id TEXT PRIMARY KEY,
        access_count INTEGER NOT NULL DEFAULT 0,
        last_accessed_at TEXT
      );
      INSERT INTO documents (id) VALUES ('doc-cwd');
    `);
    const originalCwd = process.cwd();
    process.chdir(dir);
    try {
      const tracker = new MemoryAccessTracker(dbPath, silentLogger(), {
        workerEnabled: true,
        flushDelayMs: 60_000,
      });
      tracker.record('doc-cwd', '2026-08-05T07:30:00.000Z');
      await tracker.flush();
      await tracker.close();
    } finally {
      process.chdir(originalCwd);
    }
    expect(db.prepare('SELECT access_count FROM documents WHERE id = ?').pluck().get('doc-cwd')).toBe(1);
    db.close();
  });
});
