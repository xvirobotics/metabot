import type { BotConfigBase, CodexReasoningEffort } from '../config.js';
import type { Logger } from '../utils/logger.js';
import type { CodexExecutor } from './codex/executor.js';
import type { ApiContext } from './prompt-context.js';
import type { StreamProcessor } from './stream-processor.js';

export type { ApiContext } from './prompt-context.js';

export type EngineName = 'kimi' | 'codex' | 'antigravity';

export interface SessionSummary {
  sessionId: string;
  name?: string;
  /** First real user prompt, whitespace-collapsed + truncated. */
  preview: string;
  /** Last-modified time of the session transcript (ms since epoch). */
  lastActive: number;
  sizeBytes: number;
  /** True when this is the chat's currently-pinned session. */
  isCurrent: boolean;
}

/**
 * Events surfaced by agent team coordination hooks. Used to drive the
 * Feishu / Web team panel without requiring the user to switch panes.
 */
export type TeamEvent =
  | {
      kind: 'task_created';
      taskId: string;
      subject: string;
      description?: string;
      teammate?: string;
      teamName?: string;
    }
  | {
      kind: 'task_completed';
      taskId: string;
      subject: string;
      teammate?: string;
      teamName?: string;
    }
  | {
      kind: 'teammate_idle';
      teammate: string;
      teamName: string;
    };

export interface ExecutorOptions {
  prompt: string;
  cwd: string;
  sessionId?: string;
  abortController: AbortController;
  outputsDir?: string;
  apiContext?: ApiContext;
  /** Override maxTurns for this execution. */
  maxTurns?: number;
  /** Override model for this execution (e.g. faster model for voice calls). */
  model?: string;
  /** Per-turn Codex reasoning effort override. Ignored by non-Codex executors. */
  reasoningEffort?: CodexReasoningEffort;
  serviceTier?: 'fast' | 'flex' | 'default';
  /** Override allowed tools for this execution (empty array = no tools). */
  allowedTools?: string[];
  /** Called whenever a team coordination event is emitted. */
  onTeamEvent?: (event: TeamEvent) => void;
}

export type SDKMessage = {
  type: string;
  subtype?: string;
  uuid?: string;
  session_id?: string;
  message?: {
    content?: Array<{
      type: string;
      text?: string;
      name?: string;
      id?: string;
      input?: unknown;
    }>;
  };
  // Result fields
  duration_ms?: number;
  duration_api_ms?: number;
  total_cost_usd?: number;
  result?: string;
  is_error?: boolean;
  num_turns?: number;
  errors?: string[];
  // Model usage from result message (per-model breakdown)
  modelUsage?: Record<string, { inputTokens: number; outputTokens: number; contextWindow: number; costUSD: number }>;
  // Stream event fields
  event?: {
    type: string;
    index?: number;
    delta?: {
      type: string;
      text?: string;
    };
    content_block?: {
      type: string;
      text?: string;
      name?: string;
      id?: string;
    };
  };
  parent_tool_use_id?: string | null;
};

export interface ExecutionHandle {
  stream: AsyncGenerator<SDKMessage>;
  sendAnswer(toolUseId: string, sessionId: string, answerText: string): void;
  /**
   * Resolve a pending AskUserQuestion interaction with the user's answers.
   */
  resolveQuestion(toolUseId: string, answers: Record<string, string>): void;
  finish(): void;
}

/**
 * An Engine is a programmable agent backend (Codex CLI, Kimi Code, Gemini Antigravity).
 * It produces an Executor that the bridge drives for a single chat session.
 */
export interface Engine {
  readonly name: EngineName;
  /** Returns the executor used to run queries for this engine. */
  createExecutor(): Executor;
  /** Returns the StreamProcessor used to process engine messages into CardState. */
  createStreamProcessor(userPrompt: string): StreamProcessorLike;
}

/**
 * Executor abstraction. Engines support the multi-turn `startExecution` path
 * (streaming + sendAnswer + resolveQuestion + finish) and the one-shot
 * `execute` path used by voice mode.
 */
export interface Executor {
  startExecution(options: ExecutorOptions): ExecutionHandle;
  execute(options: ExecutorOptions): AsyncGenerator<SDKMessage>;
  /** Optional manual compaction of an idle persisted session. */
  compact?(options: ExecutorOptions): ExecutionHandle;
  /** Optional native mid-turn steering keyed by the bridge chat id. */
  canSteer?(chatId: string): boolean;
  steer?(chatId: string, prompt: string): Promise<'steered' | 'no-active-turn'>;
}

export type StreamProcessorLike = StreamProcessor;

export type { CodexExecutor };

/** Context passed to engine factory. */
export interface EngineContext {
  config: BotConfigBase;
  logger: Logger;
}
