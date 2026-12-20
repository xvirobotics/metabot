import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AntigravityBotConfig,
  AntigravityReasoningEffort,
  BotConfigBase,
  CodexReasoningEffort,
} from '../../config.js';
import type { Logger } from '../../utils/logger.js';
import { AsyncQueue } from '../../utils/async-queue.js';
import type {
  ApiContext,
  ExecutionHandle,
  ExecutorOptions,
  SDKMessage,
} from '../types.js';
import { buildMetaBotApiPromptContext } from '../prompt-context.js';
import {
  createAntigravityTranslatorState,
  translateAntigravityEvent,
  type AntigravityStreamEvent,
} from './jsonl-translator.js';

const isWindows = process.platform === 'win32';
const DEFAULT_ANTIGRAVITY_CONTEXT_WINDOW = 512_000;
const ANTIGRAVITY_EXIT_GRACE_MS = 1000;

export function resolveAntigravityPath(explicitPath?: string): string {
  const override = explicitPath || process.env.ANTIGRAVITY_EXECUTABLE_PATH;
  if (override && existsSync(override)) return override;

  try {
    const cmd = isWindows ? 'where agy' : 'which agy';
    return execSync(cmd, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(/\r?\n/)[0];
  } catch {
    if (!isWindows) {
      const home = os.homedir();
      for (const candidate of [
        path.join(home, '.local', 'bin', 'agy'),
        path.join(home, '.antigravity', 'bin', 'agy'),
        '/usr/local/bin/agy',
        '/opt/homebrew/bin/agy',
        '/usr/bin/agy',
      ]) {
        if (existsSync(candidate)) return candidate;
      }
    }
    return 'agy';
  }
}

export function normalizeAntigravityEffort(
  effort?: AntigravityReasoningEffort | CodexReasoningEffort,
): AntigravityReasoningEffort | undefined {
  if (!effort) return undefined;
  if (effort === 'ultra') return 'max';
  return effort;
}

export function buildAntigravityEnv(
  agConfig: AntigravityBotConfig,
  baseEnv: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value !== undefined) env[key] = value;
  }
  for (const [key, value] of Object.entries(agConfig.env ?? {})) {
    if (value !== undefined) env[key] = value;
  }
  return env;
}

/**
 * Build argv for Google Antigravity CLI (`agy`) in streaming NDJSON headless mode.
 * Prompts are sent via stdin as `{"event":"user","message":{"content":"..."}}`
 * so multi-line prompts and large context blocks never hit OS ARG_MAX or quoting issues.
 */
export function buildAntigravityArgs(
  agConfig: AntigravityBotConfig,
  sessionId?: string,
  model?: string,
  effort?: AntigravityReasoningEffort | CodexReasoningEffort,
): string[] {
  const args: string[] = [
    '--input-format', 'stream-json',
    '--output-format', 'stream-json',
    '--disable-slash-commands',
  ];

  if (sessionId) {
    args.push('--conversation', sessionId);
  }
  const effectiveModel = model ?? agConfig.model;
  if (effectiveModel) {
    args.push('--model', effectiveModel);
  }
  const effectiveEffort = normalizeAntigravityEffort(effort ?? agConfig.effort);
  if (effectiveEffort) {
    args.push('--effort', effectiveEffort);
  }
  if (agConfig.agent) {
    args.push('--agent', agConfig.agent);
  }
  if (agConfig.dangerouslySkipPermissions) {
    args.push('--dangerously-skip-permissions');
  } else if (agConfig.mode) {
    args.push('--mode', agConfig.mode);
  }
  if (agConfig.sandbox) {
    args.push('--sandbox');
  }
  if (agConfig.printTimeout) {
    args.push('--print-timeout', agConfig.printTimeout);
  }
  for (const extraArg of agConfig.extraArgs ?? []) {
    args.push(extraArg);
  }
  return args;
}

export class AntigravityExecutor {
  constructor(
    private readonly config: BotConfigBase,
    private readonly logger: Logger,
  ) {}

  startExecution(options: ExecutorOptions): ExecutionHandle {
    const { prompt, cwd, sessionId, abortController, outputsDir, apiContext } = options;
    const agConfig = this.config.antigravity ?? {};
    const effectiveModel = options.model ?? agConfig.model;
    const fullPrompt = this.buildPromptWithContext(prompt, outputsDir, apiContext);
    const queue = new AsyncQueue<SDKMessage>();
    const state = createAntigravityTranslatorState({
      model: effectiveModel,
      contextWindow: agConfig.contextWindow ?? DEFAULT_ANTIGRAVITY_CONTEXT_WINDOW,
    });
    const args = buildAntigravityArgs(agConfig, sessionId, effectiveModel, options.reasoningEffort);
    const startTime = Date.now();
    let child: ChildProcess | undefined;
    let sawResult = false;
    let pendingResult: SDKMessage | undefined;
    let stderr = '';
    let stdoutBuffer = '';
    let terminalResultDelivered = false;
    let exitTimer: ReturnType<typeof setTimeout> | undefined;

    const executable = resolveAntigravityPath(agConfig.executable);
    this.logger.info(
      { cwd, hasSession: !!sessionId, outputsDir, executable, engine: 'antigravity' },
      'Starting Antigravity (agy) execution',
    );

    const finishWithError = (message: string): void => {
      if (terminalResultDelivered) return;
      sawResult = true;
      terminalResultDelivered = true;
      queue.enqueue({
        type: 'result',
        subtype: abortController.signal.aborted ? 'error_cancelled' : 'error_during_execution',
        session_id: state.sessionId ?? sessionId,
        duration_ms: Date.now() - startTime,
        result: state.lastAgentText,
        is_error: true,
        errors: [message],
      });
      queue.finish();
    };

    const deliverPendingResult = (): void => {
      if (!pendingResult || terminalResultDelivered) return;
      terminalResultDelivered = true;
      queue.enqueue(pendingResult);
      queue.finish();

      exitTimer = setTimeout(() => {
        if (!child || child.exitCode !== null || child.signalCode !== null) return;
        this.logger.warn({ pid: child.pid }, 'Antigravity emitted a terminal result but did not exit; terminating process');
        child.kill('SIGTERM');
        const killTimer = setTimeout(() => {
          if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        }, ANTIGRAVITY_EXIT_GRACE_MS);
        killTimer.unref?.();
      }, ANTIGRAVITY_EXIT_GRACE_MS);
      exitTimer.unref?.();
    };

    const emitEvent = (event: AntigravityStreamEvent): void => {
      const messages = translateAntigravityEvent(event, state);
      for (const message of messages) {
        if (message.type === 'result') {
          sawResult = true;
          pendingResult = message;
          deliverPendingResult();
        } else {
          queue.enqueue(message);
        }
      }
    };

    const processStdout = (chunk: Buffer): void => {
      stdoutBuffer += chunk.toString('utf-8');
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          emitEvent(JSON.parse(line) as AntigravityStreamEvent);
        } catch (err) {
          this.logger.warn({ err, line }, 'Failed to parse Antigravity stream-json event');
        }
      }
    };

    try {
      child = spawn(executable, args, {
        cwd,
        env: buildAntigravityEnv(agConfig),
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err: any) {
      finishWithError(err?.message || String(err));
      queue.finish();
    }

    if (child) {
      if (abortController.signal.aborted) {
        child.kill('SIGTERM');
      } else {
        abortController.signal.addEventListener('abort', () => child?.kill('SIGTERM'), { once: true });
      }

      child.stdout?.on('data', processStdout);
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf-8');
      });
      child.on('error', (err) => {
        finishWithError(err.message);
      });
      child.on('close', (code, signal) => {
        if (exitTimer) clearTimeout(exitTimer);
        if (stdoutBuffer.trim()) {
          try {
            emitEvent(JSON.parse(stdoutBuffer) as AntigravityStreamEvent);
          } catch (err) {
            this.logger.warn({ err, line: stdoutBuffer }, 'Failed to parse final Antigravity stream-json event');
          }
        }
        if (code !== 0 && !sawResult) {
          const suffix = stderr.trim() ? `: ${stderr.trim()}` : '';
          finishWithError(`Antigravity exited with ${signal ? `signal ${signal}` : `code ${code}`}${suffix}`);
        } else {
          deliverPendingResult();
        }
        if (stderr.trim()) {
          this.logger.debug({ stderr: stderr.trim() }, 'Antigravity stderr');
        }
        queue.finish();
      });

      const payload = JSON.stringify({ event: 'user', message: { content: fullPrompt } }) + '\n';
      child.stdin?.on('error', (err) => {
        this.logger.debug({ err }, 'Antigravity stdin write error');
      });
      child.stdin?.end(payload, 'utf-8');
    }

    return {
      stream: queue[Symbol.asyncIterator]() as AsyncGenerator<SDKMessage>,
      sendAnswer: (_toolUseId: string, _sid: string, _answerText: string) => {
        this.logger.warn({ engine: 'antigravity' }, 'sendAnswer called on Antigravity executor — not implemented');
      },
      resolveQuestion: (_toolUseId: string, _answers: Record<string, string>) => {
        this.logger.warn({ engine: 'antigravity' }, 'resolveQuestion called on Antigravity executor — not implemented');
      },
      finish: () => {
        if (exitTimer) clearTimeout(exitTimer);
        if (child && !child.killed) child.kill('SIGTERM');
        queue.finish();
      },
    };
  }

  async *execute(options: ExecutorOptions): AsyncGenerator<SDKMessage> {
    const handle = this.startExecution(options);
    try {
      for await (const msg of handle.stream) {
        yield msg;
      }
    } finally {
      handle.finish();
    }
  }

  private buildPromptWithContext(
    prompt: string,
    outputsDir: string | undefined,
    apiContext: ApiContext | undefined,
  ): string {
    const sections: string[] = [];

    if (outputsDir) {
      sections.push(
        `## Output Files\nWhen producing output files for the user (images, PDFs, documents, archives, code files, etc.), copy them to: ${outputsDir}\nThe bridge will automatically send files placed there to the user.`,
      );
    }

    if (apiContext) {
      sections.push(buildMetaBotApiPromptContext(apiContext));

      if (apiContext.teamContext) sections.push(apiContext.teamContext);

      if (apiContext.groupMembers && apiContext.groupMembers.length > 0) {
        const others = apiContext.groupMembers.filter((m) => m !== apiContext.botName);
        if (apiContext.groupId) {
          sections.push(
            `## Group Chat\nYou are in a group chat (group: ${apiContext.groupId}) with these bots: ${others.join(', ')}.\nTo talk to another bot, use: \`metabot talk <botName> grouptalk-${apiContext.groupId}-<botName> "message"\``,
          );
        }
      }
    }

    if (sections.length === 0) return prompt;
    return `${prompt}\n\n---\n\n${sections.join('\n\n')}`;
  }
}
