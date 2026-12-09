import type { BotConfigBase } from '../../config.js';
import type { Logger } from '../../utils/logger.js';
import type { Engine } from '../types.js';
import { StreamProcessor } from '../claude/stream-processor.js';
import { AntigravityExecutor } from './executor.js';

export class AntigravityEngine implements Engine {
  readonly name = 'antigravity' as const;

  constructor(
    private config: BotConfigBase,
    private logger: Logger,
  ) {}

  createExecutor(): AntigravityExecutor {
    return new AntigravityExecutor(this.config, this.logger);
  }

  createStreamProcessor(userPrompt: string): StreamProcessor {
    return new StreamProcessor(userPrompt);
  }
}

export { AntigravityExecutor, resolveAntigravityPath } from './executor.js';
export {
  createAntigravityTranslatorState,
  translateAntigravityPrintEvent,
  normalizeAntigravityTool,
} from './jsonl-translator.js';
export type {
  AntigravityPrintEvent,
  AntigravityTranslatorState,
} from './jsonl-translator.js';
export {
  startAcpRun,
  resolveAcpModelAndEffort,
  matchPermissionOption,
} from './acp-server.js';
export type { AcpRun } from './acp-server.js';
export {
  listAntigravitySessions,
  parseAntigravityConversationsList,
} from './session-lister.js';
