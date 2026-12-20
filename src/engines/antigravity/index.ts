import type { BotConfigBase } from '../../config.js';
import type { Logger } from '../../utils/logger.js';
import type { Engine } from '../types.js';
import { StreamProcessor } from '../stream-processor.js';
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

export {
  AntigravityExecutor,
  buildAntigravityArgs,
  buildAntigravityEnv,
  normalizeAntigravityEffort,
  resolveAntigravityPath,
} from './executor.js';
export {
  createAntigravityTranslatorState,
  translateAntigravityEvent,
} from './jsonl-translator.js';
export type {
  AntigravityStreamEvent,
  AntigravityTranslatorState,
  AntigravityUsage,
} from './jsonl-translator.js';
