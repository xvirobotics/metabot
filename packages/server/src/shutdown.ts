import type { Logger } from 'pino';
import type { ServerHandle } from './server.js';

type ShutdownSignal = 'SIGINT' | 'SIGTERM';
type SignalProcess = Pick<NodeJS.Process, 'on' | 'off' | 'exit' | 'exitCode'>;

const DEFAULT_HARD_SHUTDOWN_TIMEOUT_MS = 10_000;

export interface ShutdownController {
  shutdown(signal: ShutdownSignal): Promise<void>;
  dispose(): void;
}

/** Install idempotent process signal handlers without forcing process.exit(). */
export function installShutdownHandlers(
  handle: Pick<ServerHandle, 'close'>,
  logger: Logger,
  targetProcess: SignalProcess = process,
  hardTimeoutMs = DEFAULT_HARD_SHUTDOWN_TIMEOUT_MS,
): ShutdownController {
  let shutdownPromise: Promise<void> | undefined;

  const shutdown = (signal: ShutdownSignal): Promise<void> => {
    if (shutdownPromise) {
      logger.info({ signal }, 'shutdown already in progress');
      return shutdownPromise;
    }

    logger.info({ signal }, 'shutting down');
    const hardTimeout = setTimeout(() => {
      logger.error({ signal, hardTimeoutMs }, 'shutdown deadline exceeded; forcing process exit');
      targetProcess.exit(1);
    }, hardTimeoutMs);
    shutdownPromise = handle
      .close()
      .then(
        () => {
          targetProcess.exitCode = 0;
        },
        (err: unknown) => {
          logger.error({ err }, 'shutdown error');
          targetProcess.exitCode = 1;
        },
      )
      .finally(() => clearTimeout(hardTimeout));
    return shutdownPromise;
  };

  const onSigint = () => void shutdown('SIGINT');
  const onSigterm = () => void shutdown('SIGTERM');
  targetProcess.on('SIGINT', onSigint);
  targetProcess.on('SIGTERM', onSigterm);

  return {
    shutdown,
    dispose() {
      targetProcess.off('SIGINT', onSigint);
      targetProcess.off('SIGTERM', onSigterm);
    },
  };
}
