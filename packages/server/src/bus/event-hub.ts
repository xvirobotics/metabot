import type * as http from 'node:http';
import * as crypto from 'node:crypto';
import type { BusEvent } from './bus-types.js';

type Predicate = (event: BusEvent) => boolean;

interface Subscriber {
  id: string;
  res: http.ServerResponse;
  predicate: Predicate;
  cleanup: () => void;
}

const SSE_HEARTBEAT_INTERVAL_MS = 15_000;

export class BusEventHub {
  private subscribers = new Map<string, Subscriber>();
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private closed = false;

  constructor(private readonly heartbeatIntervalMs = SSE_HEARTBEAT_INTERVAL_MS) {}

  publish(event: Omit<BusEvent, 'id' | 'createdAt'> & { id?: string; createdAt?: string }): BusEvent {
    const full: BusEvent = {
      id: event.id || crypto.randomUUID(),
      createdAt: event.createdAt || new Date().toISOString(),
      ...event,
    };
    for (const sub of this.subscribers.values()) {
      if (!sub.predicate(full)) continue;
      writeSse(sub.res, full);
    }
    return full;
  }

  subscribe(req: http.IncomingMessage, res: http.ServerResponse, predicate: Predicate): void {
    if (this.closed) {
      res.writeHead(503, {
        'Content-Type': 'application/json; charset=utf-8',
        Connection: 'close',
      });
      res.end(JSON.stringify({ error: 'server_shutting_down' }));
      return;
    }

    const id = crypto.randomUUID();
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    });
    res.write(`event: ready\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      this.subscribers.delete(id);
      req.off('close', cleanup);
      req.off('error', cleanup);
      res.off('close', cleanup);
      res.off('error', cleanup);
      if (this.subscribers.size === 0) this.stopHeartbeat();
      try {
        if (!res.writableEnded && !res.destroyed) res.end();
      } catch {
        /* already closed */
      }
    };
    this.subscribers.set(id, { id, res, predicate, cleanup });
    this.startHeartbeat();
    req.once('close', cleanup);
    req.once('error', cleanup);
    res.once('close', cleanup);
    res.once('error', cleanup);
  }

  /**
   * End every Agent/Room SSE response and release the shared heartbeat timer.
   * Idempotent so repeated SIGTERM/SIGINT delivery cannot double-end sockets.
   */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopHeartbeat();
    for (const sub of [...this.subscribers.values()]) sub.cleanup();
    this.subscribers.clear();
  }

  private startHeartbeat(): void {
    if (this.heartbeatTimer || this.subscribers.size === 0) return;
    this.heartbeatTimer = setInterval(() => {
      for (const sub of this.subscribers.values()) {
        if (sub.res.writableEnded || sub.res.destroyed) {
          sub.cleanup();
          continue;
        }
        try {
          sub.res.write(': heartbeat\n\n');
        } catch {
          sub.cleanup();
        }
      }
    }, this.heartbeatIntervalMs);
    this.heartbeatTimer.unref?.();
  }

  private stopHeartbeat(): void {
    if (!this.heartbeatTimer) return;
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
  }
}

function writeSse(res: http.ServerResponse, event: BusEvent): void {
  res.write(`id: ${event.id}\n`);
  res.write(`event: ${event.type}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}
