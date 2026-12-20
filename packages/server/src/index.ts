import * as os from 'node:os';
import * as path from 'node:path';
import pino from 'pino';
import { startServer } from './server.js';
import { installShutdownHandlers } from './shutdown.js';

function makeLogger() {
  const level = process.env.LOG_LEVEL || 'info';
  // In production-like envs (no TTY, or LOG_FORMAT=json) emit JSON.
  if (process.env.LOG_FORMAT === 'json' || !process.stdout.isTTY) {
    return pino({ level });
  }
  return pino({
    level,
    transport: {
      target: 'pino-pretty',
      options: { colorize: true, translateTime: 'SYS:standard', ignore: 'pid,hostname' },
    },
  });
}

async function main() {
  const port = parseInt(process.env.METABOT_CORE_PORT || '9200', 10);
  const host = process.env.METABOT_CORE_HOST || '127.0.0.1';
  const dataDir =
    process.env.METABOT_CORE_DATA_DIR ||
    path.join(os.homedir(), '.metabot-core', 'data');
  const instanceName = process.env.METABOT_CORE_INSTANCE_NAME;
  const uiHost = process.env.METABOT_CORE_UI_HOST
    ? process.env.METABOT_CORE_UI_HOST.toLowerCase()
    : undefined;
  const uiAllowedEmails = (process.env.METABOT_CORE_UI_ALLOWED_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 0);
  const logger = makeLogger();

  const handle = startServer({
    port,
    host,
    dataDir,
    instanceName,
    uiHost,
    uiAllowedEmails,
    logger,
  });

  installShutdownHandlers(handle, logger);
}

main().catch((err) => {
  console.error('metabot-core server failed to start:', err);
  process.exit(1);
});
