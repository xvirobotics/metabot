import type { BotConfigBase } from '../config.js';
import type { Logger } from '../utils/logger.js';
import type { Engine, EngineName } from './types.js';
import { KimiEngine } from './kimi/index.js';
import { CodexEngine } from './codex/index.js';
import { AntigravityEngine } from './antigravity/index.js';

/**
 * Create an Engine for the given bot config.
 *
 * Engine selection:
 *   1. `config.engine` field (explicit)
 *   2. `METABOT_ENGINE` env var (global default)
 *   3. `'codex'` (fallback)
 */
export function createEngine(
  config: BotConfigBase,
  logger: Logger,
  override?: EngineName,
): Engine {
  const name = override ?? resolveEngineName(config);
  switch (name) {
    case 'kimi':
      return new KimiEngine(config, logger);
    case 'codex':
      return new CodexEngine(config, logger);
    case 'antigravity':
      return new AntigravityEngine(config, logger);
    default: {
      const _exhaustive: never = name;
      throw new Error(`Unknown engine: ${_exhaustive}`);
    }
  }
}

/** Resolve the default engine for a bot config (no session override). */
export function resolveEngineName(config: BotConfigBase): EngineName {
  const explicit = config.engine;
  if (explicit === 'kimi' || explicit === 'codex' || explicit === 'antigravity') return explicit;
  const envDefault = process.env.METABOT_ENGINE;
  if (envDefault === 'kimi' || envDefault === 'codex' || envDefault === 'antigravity') return envDefault;
  return 'codex';
}

export type {
  Engine,
  EngineName,
  Executor,
  SDKMessage,
  ExecutionHandle,
  ExecutorOptions,
  ApiContext,
  TeamEvent,
  SessionSummary,
} from './types.js';
export { KimiEngine } from './kimi/index.js';
export { CodexEngine } from './codex/index.js';
export { AntigravityEngine } from './antigravity/index.js';

// Re-export shared types and classes used by the bridge and web/api layers.
export { StreamProcessor, extractImagePaths } from './stream-processor.js';
export type { DetectedTool } from './stream-processor.js';
export { SessionManager, DEFAULT_CODEX_GOAL_MAX_ITERATIONS } from './session-manager.js';
export type { UserSession } from './session-manager.js';
