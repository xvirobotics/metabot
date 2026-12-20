import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import type { Logger } from 'pino';

const requireFromModule = createRequire(import.meta.url);
const BETTER_SQLITE3_MODULE_PATH = requireFromModule.resolve('better-sqlite3');

interface AccessState {
  count: number;
  lastAccessedAt: string;
}

interface AccessRow {
  id: string;
  access_count?: number | null;
  last_accessed_at?: string | null;
}

interface TrackerOptions {
  flushDelayMs?: number;
  workerEnabled?: boolean;
}

interface WorkerMessage {
  type: 'flushed' | 'flush-complete' | 'worker-error';
  items?: Array<{ id: string; count: number }>;
  requestId?: number;
  error?: string;
}

// Access counters are product telemetry, not part of the document write
// contract. Committing one SQLite UPDATE per GET can take seconds on VePFS and
// must never sit on the HTTP thread. This worker batches those updates on its
// own better-sqlite3 connection while the main thread keeps an optimistic
// overlay so counters and search ranking remain immediately consistent.
const ACCESS_WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const Database = require(workerData.betterSqlite3ModulePath);

const db = new Database(workerData.dbPath);
db.pragma('busy_timeout = 10000');
const pending = new Map();
let timer = null;

const update = db.prepare(
  'UPDATE documents SET access_count = access_count + ?, ' +
  'last_accessed_at = CASE WHEN last_accessed_at IS NULL OR last_accessed_at < ? THEN ? ELSE last_accessed_at END ' +
  'WHERE id = ?'
);
const commit = db.transaction((items) => {
  for (const item of items) update.run(item.count, item.lastAccessedAt, item.lastAccessedAt, item.id);
});

function schedule() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, workerData.flushDelayMs);
}

function flush() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (pending.size === 0) return [];
  const items = Array.from(pending, ([id, value]) => ({ id, ...value }));
  pending.clear();
  try {
    commit(items);
    parentPort.postMessage({ type: 'flushed', items: items.map(({ id, count }) => ({ id, count })) });
    return items;
  } catch (error) {
    for (const item of items) {
      const current = pending.get(item.id);
      pending.set(item.id, {
        count: item.count + (current ? current.count : 0),
        lastAccessedAt:
          current && current.lastAccessedAt > item.lastAccessedAt ? current.lastAccessedAt : item.lastAccessedAt,
      });
    }
    schedule();
    throw error;
  }
}

parentPort.on('message', (message) => {
  if (message.type === 'record') {
    const current = pending.get(message.id);
    pending.set(message.id, {
      count: (current ? current.count : 0) + 1,
      lastAccessedAt:
        current && current.lastAccessedAt > message.accessedAt ? current.lastAccessedAt : message.accessedAt,
    });
    schedule();
    return;
  }
  if (message.type === 'flush') {
    try {
      flush();
      parentPort.postMessage({ type: 'flush-complete', requestId: message.requestId });
    } catch (error) {
      parentPort.postMessage({
        type: 'worker-error',
        requestId: message.requestId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return;
  }
  if (message.type === 'close') {
    try { flush(); } catch {}
    db.close();
    parentPort.postMessage({ type: 'flush-complete', requestId: message.requestId });
    parentPort.close();
  }
});
`;

export class MemoryAccessTracker {
  private readonly logger: Logger;
  private readonly pending = new Map<string, AccessState>();
  private readonly waiters = new Map<number, { resolve: () => void; reject: (error: Error) => void }>();
  private worker: Worker | null = null;
  private requestId = 0;

  constructor(dbPath: string, logger: Logger, options: TrackerOptions = {}) {
    this.logger = logger;
    const workerEnabled = options.workerEnabled ?? process.env.VITEST !== 'true';
    if (!workerEnabled || !dbPath || dbPath === ':memory:') return;
    this.worker = new Worker(ACCESS_WORKER_SOURCE, {
      eval: true,
      workerData: {
        dbPath,
        flushDelayMs: options.flushDelayMs ?? 5_000,
        betterSqlite3ModulePath: BETTER_SQLITE3_MODULE_PATH,
      },
    });
    this.worker.unref();
    this.worker.on('message', (message: WorkerMessage) => this.handleWorkerMessage(message));
    this.worker.on('error', (error) => {
      this.logger.warn({ err: error }, 'memory access tracker worker failed');
      this.rejectWaiters(error);
      this.worker = null;
    });
    this.worker.on('exit', (code) => {
      if (code !== 0) this.logger.warn({ code }, 'memory access tracker worker exited');
      this.worker = null;
    });
  }

  record(id: string, accessedAt: string): void {
    const current = this.pending.get(id);
    this.pending.set(id, {
      count: (current?.count ?? 0) + 1,
      lastAccessedAt:
        current && current.lastAccessedAt > accessedAt ? current.lastAccessedAt : accessedAt,
    });
    this.worker?.postMessage({ type: 'record', id, accessedAt });
  }

  apply<T extends AccessRow>(row: T): T {
    const pending = this.pending.get(row.id);
    if (!pending) return row;
    return {
      ...row,
      access_count: (row.access_count ?? 0) + pending.count,
      last_accessed_at:
        row.last_accessed_at && row.last_accessed_at > pending.lastAccessedAt
          ? row.last_accessed_at
          : pending.lastAccessedAt,
    };
  }

  async flush(): Promise<void> {
    if (!this.worker) return;
    const requestId = ++this.requestId;
    const completion = new Promise<void>((resolve, reject) => {
      this.waiters.set(requestId, { resolve, reject });
    });
    this.worker.postMessage({ type: 'flush', requestId });
    await completion;
  }

  async close(): Promise<void> {
    const worker = this.worker;
    if (!worker) return;
    const requestId = ++this.requestId;
    const completion = new Promise<void>((resolve, reject) => {
      this.waiters.set(requestId, { resolve, reject });
    });
    worker.postMessage({ type: 'close', requestId });
    try {
      await completion;
    } finally {
      await worker.terminate();
      if (this.worker === worker) this.worker = null;
    }
  }

  private handleWorkerMessage(message: WorkerMessage): void {
    if (message.type === 'flushed') {
      for (const item of message.items ?? []) {
        const current = this.pending.get(item.id);
        if (!current) continue;
        const remaining = current.count - item.count;
        if (remaining > 0) this.pending.set(item.id, { ...current, count: remaining });
        else this.pending.delete(item.id);
      }
      return;
    }
    if (message.requestId === undefined) return;
    const waiter = this.waiters.get(message.requestId);
    if (!waiter) return;
    this.waiters.delete(message.requestId);
    if (message.type === 'worker-error') waiter.reject(new Error(message.error || 'memory access tracker flush failed'));
    else waiter.resolve();
  }

  private rejectWaiters(error: Error): void {
    for (const waiter of this.waiters.values()) waiter.reject(error);
    this.waiters.clear();
  }
}
