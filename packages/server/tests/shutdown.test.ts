import { EventEmitter } from 'node:events';
import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { installShutdownHandlers } from '../src/shutdown.js';
import { silentLogger } from './helpers.js';

class FakeProcess extends EventEmitter {
  exitCode: number | undefined;
  exit = vi.fn((_code?: number) => undefined as never);
}

type TestProcess = Pick<NodeJS.Process, 'on' | 'off' | 'exit' | 'exitCode'>;

describe('process shutdown signals', () => {
  it('coalesces repeated SIGTERM/SIGINT delivery into one close', async () => {
    let release!: () => void;
    const close = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const target = new FakeProcess();
    const controller = installShutdownHandlers(
      { close },
      silentLogger(),
      target as unknown as TestProcess,
    );

    target.emit('SIGTERM');
    target.emit('SIGINT');
    const repeated = controller.shutdown('SIGTERM');

    expect(close).toHaveBeenCalledOnce();
    release();
    await repeated;
    expect(target.exitCode).toBe(0);
    controller.dispose();
    expect(target.listenerCount('SIGTERM')).toBe(0);
    expect(target.listenerCount('SIGINT')).toBe(0);
  });

  it('uses natural exit semantics after normal cleanup', async () => {
    const target = new FakeProcess();
    const logger = silentLogger();
    const controller = installShutdownHandlers(
      { close: vi.fn().mockResolvedValue(undefined) },
      logger,
      target as unknown as TestProcess,
    );

    await controller.shutdown('SIGTERM');

    expect(target.exitCode).toBe(0);
    expect(target.exit).not.toHaveBeenCalled();
    controller.dispose();
  });

  it('sets a failing exit code when cleanup rejects', async () => {
    const target = new FakeProcess();
    const controller = installShutdownHandlers(
      { close: vi.fn().mockRejectedValue(new Error('close failed')) },
      silentLogger() as Logger,
      target as unknown as TestProcess,
    );

    await controller.shutdown('SIGINT');

    expect(target.exitCode).toBe(1);
    controller.dispose();
  });

  it('forces a failing process exit when cleanup exceeds the hard deadline', async () => {
    vi.useFakeTimers();
    const target = new FakeProcess();
    const controller = installShutdownHandlers(
      { close: vi.fn(() => new Promise<void>(() => undefined)) },
      silentLogger(),
      target as unknown as TestProcess,
      50,
    );

    void controller.shutdown('SIGTERM');
    await vi.advanceTimersByTimeAsync(50);

    expect(target.exit).toHaveBeenCalledWith(1);
    controller.dispose();
    vi.useRealTimers();
  });
});
