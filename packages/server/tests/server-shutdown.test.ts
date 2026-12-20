import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startServer, type ServerHandle } from '../src/server.js';
import { call, makeTmpDir, rawRequest, silentLogger } from './helpers.js';

interface RunningServer {
  handle: ServerHandle;
  dir: string;
  port: number;
  token: string;
}

const running: RunningServer[] = [];

afterEach(async () => {
  for (const item of running.splice(0)) {
    try {
      await item.handle.close();
    } catch {
      /* assertion reports the original failure */
    }
    try {
      fs.rmSync(item.dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

async function start(shutdownTimeoutMs = 500): Promise<RunningServer> {
  const dir = makeTmpDir('server-shutdown');
  const handle = startServer({
    port: 0,
    host: '127.0.0.1',
    dataDir: dir,
    uiAllowedEmails: ['@xvirobotics.com'],
    shutdownTimeoutMs,
    logger: silentLogger(),
  });
  await new Promise<void>((resolve) => {
    if (handle.server.listening) resolve();
    else handle.server.once('listening', resolve);
  });
  const address = handle.server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const token = fs.readFileSync(path.join(dir, 'admin-bootstrap-token.txt'), 'utf8').trim();
  const item = { handle, dir, port, token };
  running.push(item);
  return item;
}

async function openSse(
  port: number,
  pathname: string,
  headers: Record<string, string>,
): Promise<ReadableStreamDefaultReader<Uint8Array>> {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    headers: { Accept: 'text/event-stream', ...headers },
  });
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  const first = await reader.read();
  expect(new TextDecoder().decode(first.value)).toContain('event: ready');
  return reader;
}

async function expectStreamClosed(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  const result = await Promise.race([
    reader.read(),
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('SSE did not close')), 1_000)),
  ]);
  expect(result.done).toBe(true);
}

describe('server graceful shutdown', () => {
  it('stops accepting and closes multiple Agent/Room SSE subscriptions before HTTP shutdown', async () => {
    const item = await start();
    const registered = await call(`http://127.0.0.1:${item.port}`, 'POST', '/api/agents', item.token, {
      botName: 'shutdown-agent',
      url: 'http://127.0.0.1:9100',
    });
    expect(registered.status).toBe(201);
    const roomResponse = await rawRequest(
      item.port,
      'POST',
      '/api/chat/conversations',
      { 'X-Forwarded-Email': 'shutdown@xvirobotics.com', 'Content-Type': 'application/json' },
      JSON.stringify({ kind: 'group', title: 'shutdown room' }),
    );
    expect(roomResponse.status).toBe(201);
    const roomId = (JSON.parse(roomResponse.body) as { id: string }).id;

    const agentOne = await openSse(item.port, '/api/bus/agents/shutdown-agent/events', {
      Authorization: `Bearer ${item.token}`,
    });
    const agentTwo = await openSse(item.port, '/api/bus/agents/shutdown-agent/events', {
      Authorization: `Bearer ${item.token}`,
    });
    const room = await openSse(item.port, `/api/bus/rooms/${encodeURIComponent(roomId)}/events`, {
      'X-Forwarded-Email': 'shutdown@xvirobotics.com',
    });

    const startedAt = performance.now();
    const firstClose = item.handle.close();
    const repeatedClose = item.handle.close();
    expect(repeatedClose).toBe(firstClose);
    await firstClose;

    expect(performance.now() - startedAt).toBeLessThan(500);
    expect(item.handle.server.listening).toBe(false);
    await Promise.all([expectStreamClosed(agentOne), expectStreamClosed(agentTwo), expectStreamClosed(room)]);
    await expect(fetch(`http://127.0.0.1:${item.port}/health`)).rejects.toThrow();
  });

  it('force-closes a stuck request after the configured grace timeout', async () => {
    const item = await start(50);
    const forceClose = vi.spyOn(item.handle.server, 'closeAllConnections');
    const requestSeen = new Promise<void>((resolve) => item.handle.server.once('request', () => resolve()));
    const socket = net.createConnection({ host: '127.0.0.1', port: item.port });
    const socketClosed = new Promise<void>((resolve) => socket.once('close', () => resolve()));
    await new Promise<void>((resolve) => socket.once('connect', resolve));
    socket.write(
      [
        'POST /api/agents HTTP/1.1',
        'Host: 127.0.0.1',
        `Authorization: Bearer ${item.token}`,
        'Content-Type: application/json',
        'Content-Length: 100000',
        '',
        '{',
      ].join('\r\n'),
    );
    await requestSeen;

    const startedAt = performance.now();
    await item.handle.close();

    expect(performance.now() - startedAt).toBeLessThan(1_000);
    expect(forceClose).toHaveBeenCalledOnce();
    expect(item.handle.server.listening).toBe(false);
    await Promise.race([
      socketClosed,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('socket did not close')), 500)),
    ]);
    expect(socket.destroyed).toBe(true);
  });
});
