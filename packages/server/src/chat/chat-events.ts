import type * as http from 'node:http';
import type { ChatStore } from './chat-store.js';
import type { ChatLiveEvent } from './chat-types.js';

/**
 * SSE fan-out for the M4 web redesign chat surface (contract §C in
 * docs/metabot-core/internal/web-redesign-api-contract.md).
 *
 * `GET /api/chat/conversations/:id/stream` replaces the web UI's 1.2s
 * full-reload polling. On connect the client immediately receives a
 * `snapshot` event (latest 50 messages ascending, active runs, files) so it
 * can render without any follow-up fetch; afterwards live mutations stream
 * as `message.created` / `run.updated` / `run.event` / `file.created`.
 *
 * Connection management mirrors src/bus/event-hub.ts: one listener per open
 * connection on `ChatStore.events` (channel 'chat'), removed on close, plus a
 * 25s comment-line heartbeat so proxies (Caddy/oauth2-proxy) and browsers
 * never treat the stream as idle. In-process only — the single-process
 * deploy needs no cross-process bus.
 */
export class ChatEventHub {
  private store: ChatStore;
  private heartbeatMs: number;
  private clients = new Map<string, number>();

  constructor(store: ChatStore, options: { heartbeatMs?: number } = {}) {
    this.store = store;
    this.heartbeatMs = options.heartbeatMs ?? 25_000;
  }

  /** Open connection count for a conversation — test/diagnostic surface. */
  clientCount(conversationId: string): number {
    return this.clients.get(conversationId) ?? 0;
  }

  /**
   * Take over the response as an SSE stream. Identity/participant checks are
   * the caller's job (chat-routes.streamConversation runs them before this).
   */
  stream(req: http.IncomingMessage, res: http.ServerResponse, conversationId: string, userRef: string): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      // Disable proxy buffering (Caddy honors X-Accel-Buffering) so events
      // flush immediately instead of batching behind the reverse proxy.
      'X-Accel-Buffering': 'no',
    });

    const write = (event: string, data: unknown): void => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const listener = (event: ChatLiveEvent): void => {
      if (event.conversationId !== conversationId) return;
      switch (event.type) {
        case 'message.created':
          write('message.created', { message: event.message });
          break;
        case 'run.updated':
          write('run.updated', { run: event.run });
          break;
        case 'run.event':
          write('run.event', { runId: event.runId, event: event.event });
          break;
        case 'file.created':
          write('file.created', { file: event.file });
          break;
      }
    };
    // Subscribe BEFORE emitting the snapshot so no mutation between the
    // snapshot read and the listener attach is lost.
    this.store.events.on('chat', listener);
    this.clients.set(conversationId, this.clientCount(conversationId) + 1);

    // Snapshot: latest 50 messages (ascending), active runs only (terminal
    // runs are history — the client can page them via the polling endpoints),
    // and all file records. Reads are participant-checked again here (userRef
    // already validated by the route — cheap defense in depth).
    const messages = this.store.listMessages(conversationId, userRef, { limit: 50 });
    const runs = this.store
      .listRuns(conversationId, userRef)
      .filter((run) => run.status === 'queued' || run.status === 'running' || run.status === 'waiting_user');
    const files = this.store.listFiles(conversationId, userRef);
    write('snapshot', { messages, runs, files });

    const heartbeat = setInterval(() => {
      try {
        res.write(': hb\n\n');
      } catch {
        /* socket already gone — cleanup runs on close */
      }
    }, this.heartbeatMs);
    // Never keep the process alive for a heartbeat timer alone.
    if (typeof heartbeat.unref === 'function') heartbeat.unref();

    const cleanup = () => {
      clearInterval(heartbeat);
      this.store.events.off('chat', listener);
      this.clients.set(conversationId, this.clientCount(conversationId) - 1);
      try {
        res.end();
      } catch {
        /* already closed */
      }
    };
    req.on('close', cleanup);
    req.on('error', cleanup);
  }
}
