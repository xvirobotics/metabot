import { EventEmitter } from 'node:events';
import type * as http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BusEventHub } from '../src/bus/event-hub.js';

class FakeResponse extends EventEmitter {
  readonly chunks: string[] = [];
  writableEnded = false;
  destroyed = false;
  writeHead = vi.fn();
  write = vi.fn((chunk: string) => {
    this.chunks.push(String(chunk));
    return true;
  });
  end = vi.fn(() => {
    this.writableEnded = true;
  });
}

function subscribe(hub: BusEventHub, predicate: Parameters<BusEventHub['subscribe']>[2]) {
  const req = new EventEmitter() as http.IncomingMessage;
  const res = new FakeResponse();
  hub.subscribe(req, res as unknown as http.ServerResponse, predicate);
  return { req, res };
}

describe('BusEventHub SSE heartbeat', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('keeps idle subscribers active without changing event routing', async () => {
    vi.useFakeTimers();
    const hub = new BusEventHub(1_000);
    const alpha = subscribe(hub, (event) => event.roomId === 'alpha');
    const beta = subscribe(hub, (event) => event.roomId === 'beta');

    expect(alpha.res.chunks.join('')).toContain('event: ready');
    expect(beta.res.chunks.join('')).toContain('event: ready');

    await vi.advanceTimersByTimeAsync(1_000);

    expect(alpha.res.chunks.at(-1)).toBe(': heartbeat\n\n');
    expect(beta.res.chunks.at(-1)).toBe(': heartbeat\n\n');

    hub.publish({ type: 'message.created', roomId: 'alpha', messageId: 'message-1' });

    expect(alpha.res.chunks.join('')).toContain('event: message.created');
    expect(beta.res.chunks.join('')).not.toContain('event: message.created');

    alpha.req.emit('close');
    beta.req.emit('close');
  });

  it('shares one timer and releases it after the final subscriber closes', async () => {
    vi.useFakeTimers();
    const hub = new BusEventHub(1_000);
    const first = subscribe(hub, () => true);
    const second = subscribe(hub, () => true);

    expect(vi.getTimerCount()).toBe(1);
    first.req.emit('close');
    expect(first.res.end).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);

    const firstWrites = first.res.write.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(first.res.write).toHaveBeenCalledTimes(firstWrites);
    expect(second.res.chunks.at(-1)).toBe(': heartbeat\n\n');

    second.res.emit('close');
    expect(second.res.end).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);

    const secondWrites = second.res.write.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(second.res.write).toHaveBeenCalledTimes(secondWrites);
  });

  it('closes every subscriber and releases the timer exactly once', async () => {
    vi.useFakeTimers();
    const hub = new BusEventHub(1_000);
    const first = subscribe(hub, () => true);
    const second = subscribe(hub, () => true);
    const third = subscribe(hub, () => true);
    const writes = [first, second, third].map(({ res }) => res.write.mock.calls.length);

    expect(vi.getTimerCount()).toBe(1);
    hub.close();
    hub.close();

    expect(first.res.end).toHaveBeenCalledOnce();
    expect(second.res.end).toHaveBeenCalledOnce();
    expect(third.res.end).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    for (const { req, res } of [first, second, third]) {
      expect(req.listenerCount('close')).toBe(0);
      expect(req.listenerCount('error')).toBe(0);
      expect(res.listenerCount('close')).toBe(0);
      expect(res.listenerCount('error')).toBe(0);
    }

    await vi.advanceTimersByTimeAsync(5_000);
    expect(first.res.write).toHaveBeenCalledTimes(writes[0]);
    expect(second.res.write).toHaveBeenCalledTimes(writes[1]);
    expect(third.res.write).toHaveBeenCalledTimes(writes[2]);
  });

  it('rejects subscriptions created after shutdown without starting resources', () => {
    vi.useFakeTimers();
    const hub = new BusEventHub(1_000);
    hub.close();

    const late = subscribe(hub, () => true);

    expect(late.res.writeHead).toHaveBeenCalledWith(503, expect.objectContaining({ Connection: 'close' }));
    expect(late.res.end).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
