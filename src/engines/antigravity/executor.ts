import { execSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AntigravityBotConfig, BotConfigBase, CodexReasoningEffort } from '../../config.js';
import type { Logger } from '../../utils/logger.js';
import { AsyncQueue } from '../../utils/async-queue.js';
import type {
  ApiContext,
  ExecutionHandle,
  ExecutorOptions,
  SDKMessage,
} from '../claude/executor.js';
import { buildMetaBotApiPromptContext } from '../prompt-context.js';
import { startAcpRun, type AcpRun } from './acp-server.js';
import {
  buildAntigravityResultMessage,
  createAntigravityTranslatorState,
  DEFAULT_ANTIGRAVITY_CONTEXT_WINDOW,
  translateAntigravityPrintEvent,
  type AntigravityPrintEvent,
} from './jsonl-translator.js';

const isWindows = process.platform === 'win32';
const AGY_EXIT_GRACE_MS = 1000;

export function resolveAntigravityPath(explicitPath?: string): string {
  const override = explicitPath || process.env.ANTIGRAVITY_EXECUTABLE_PATH || process.env.AGY_EXECUTABLE_PATH;
  if (override && existsSync(override)) return override;

  try {
    const cmd = isWindows ? 'where agy' : 'which agy';
    const found = execSync(cmd, { encoding: 'utf-8' }).trim().split(/\r?\n/)[0];
    if (found) return found;
  } catch {
    if (!isWindows) {
      const home = os.homedir();
      for (const candidate of [
        path.join(home, '.local', 'bin', 'agy'),
        '/usr/local/bin/agy',
        '/usr/bin/agy',
        '/opt/homebrew/bin/agy',
      ]) {
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return 'agy';
}

export function buildAntigravityEnv(config: AntigravityBotConfig): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined) env[k] = v;
  }
  if (config.env) {
    for (const [k, v] of Object.entries(config.env)) {
      if (v !== undefined) env[k] = v;
    }
  }
  return env;
}

export function buildAntigravityAcpArgs(config: AntigravityBotConfig): string[] {
  const args = ['acp', '--stdio'];
  if (config.dangerouslySkipPermissions) {
    args.push('--dangerously-skip-permissions');
  }
  if (config.sandbox) {
    args.push('--sandbox');
  }
  if (config.agent) {
    args.push('--agent', config.agent);
  }
  if (config.addDirs?.length) {
    for (const dir of config.addDirs) {
      if (dir) args.push('--add-dir', dir);
    }
  }
  if (config.extraArgs?.length) {
    args.push(...config.extraArgs);
  }
  return args;
}

export function buildAntigravityPrintArgs(
  config: AntigravityBotConfig,
  prompt: string,
  sessionId?: string,
  model?: string,
  effort?: CodexReasoningEffort | 'none',
): string[] {
  const args = ['-p', prompt, '--output-format', 'stream-json'];
  if (sessionId) {
    args.push('--resume', sessionId);
  }
  const effectiveModel = model || config.model;
  if (effectiveModel) {
    args.push('--model', effectiveModel);
  }
  const effectiveEffort = effort || config.effort;
  if (effectiveEffort) {
    args.push('--effort', effectiveEffort === 'ultra' ? 'xhigh' : effectiveEffort);
  }
  if (config.mode && config.mode !== 'default') {
    args.push('--mode', config.mode);
  }
  if (config.dangerouslySkipPermissions) {
    args.push('--dangerously-skip-permissions');
  }
  if (config.sandbox) {
    args.push('--sandbox');
  }
  if (config.agent) {
    args.push('--agent', config.agent);
  }
  if (config.addDirs?.length) {
    for (const dir of config.addDirs) {
      if (dir) args.push('--add-dir', dir);
    }
  }
  if (config.extraArgs?.length) {
    args.push(...config.extraArgs);
  }
  return args;
}

export class AntigravityExecutor {
  private readonly activeRuns = new Map<string, AcpRun>();

  constructor(
    private config: BotConfigBase,
    private logger: Logger,
  ) {}

  canSteer(chatId: string): boolean {
    return this.activeRuns.get(chatId)?.canSteer() ?? false;
  }

  async steer(chatId: string, prompt: string): Promise<'steered' | 'no-active-turn'> {
    const run = this.activeRuns.get(chatId);
    if (!run) return 'no-active-turn';
    return run.steer(prompt);
  }

  private buildPromptWithContext(
    prompt: string,
    outputsDir?: string,
    apiContext?: ApiContext,
  ): string {
    const sections: string[] = [];
    if (outputsDir) {
      sections.push(
        `[MetaBot File Delivery]\n`
        + `If you generate or prepare files for the user to download, save them in:\n`
        + `${outputsDir}\n`
        + `MetaBot automatically delivers files placed in this directory to the chat.`,
      );
    }
    if (apiContext) {
      sections.push(buildMetaBotApiPromptContext({ ...apiContext, engine: 'antigravity' }));
      if (apiContext.teamContext) sections.push(apiContext.teamContext);
      if (apiContext.groupMembers && apiContext.groupMembers.length > 0 && apiContext.groupId) {
        const others = apiContext.groupMembers.filter((m) => m !== apiContext.botName);
        sections.push(
          `## Group Chat\nYou are in a group chat (group: ${apiContext.groupId}) with these bots: ${others.join(', ')}.\nTo talk to another bot, use: \`metabot talk <botName> grouptalk-${apiContext.groupId}-<botName> "message"\``,
        );
      }
    }
    if (sections.length === 0) return prompt;
    return `${prompt}\n\n---\n\n${sections.join('\n\n')}`;
  }

  private startAcp(options: ExecutorOptions): ExecutionHandle {
    const agyConfig = this.config.antigravity ?? {};
    const model = options.model ?? agyConfig.model;
    const effort = options.reasoningEffort ?? agyConfig.effort;
    const fullPrompt = this.buildPromptWithContext(options.prompt, options.outputsDir, options.apiContext);
    const command = resolveAntigravityPath(agyConfig.executable);
    const args = buildAntigravityAcpArgs(agyConfig);
    this.logger.info(
      { cwd: options.cwd, hasSession: !!options.sessionId, executable: command, engine: 'antigravity', transport: 'acp' },
      'Starting Antigravity ACP execution',
    );

    const run = startAcpRun({
      command,
      args,
      env: buildAntigravityEnv(agyConfig),
      cwd: options.cwd,
      prompt: fullPrompt,
      sessionId: options.sessionId,
      model,
      effort,
      mode: agyConfig.mode,
      contextWindow: agyConfig.contextWindow ?? DEFAULT_ANTIGRAVITY_CONTEXT_WINDOW,
      signal: options.abortController.signal,
      logger: this.logger,
    });

    const chatId = options.apiContext?.chatId;
    if (chatId) this.activeRuns.set(chatId, run);
    const clearRun = () => {
      if (chatId && this.activeRuns.get(chatId) === run) {
        this.activeRuns.delete(chatId);
      }
    };

    const innerStream = run.stream;
    run.stream = (async function* () {
      try {
        for await (const msg of innerStream) yield msg;
      } finally {
        clearRun();
      }
    })();

    const origFinish = run.finish;
    run.finish = () => {
      clearRun();
      origFinish();
    };
    return run;
  }

  private startPrint(options: ExecutorOptions): ExecutionHandle {
    const { prompt, cwd, sessionId, abortController, outputsDir, apiContext } = options;
    const agyConfig = this.config.antigravity ?? {};
    const model = options.model ?? agyConfig.model;
    const effort = options.reasoningEffort ?? agyConfig.effort;
    const fullPrompt = this.buildPromptWithContext(prompt, outputsDir, apiContext);
    const queue = new AsyncQueue<SDKMessage>();
    const state = createAntigravityTranslatorState({
      model,
      contextWindow: agyConfig.contextWindow ?? DEFAULT_ANTIGRAVITY_CONTEXT_WINDOW,
    });
    const executable = resolveAntigravityPath(agyConfig.executable);
    const args = buildAntigravityPrintArgs(agyConfig, fullPrompt, sessionId, model, effort);
    const startTime = Date.now();
    let child: ChildProcess | undefined;
    let stderr = '';
    let stdoutBuffer = '';
    let terminalResultDelivered = false;
    let exitTimer: ReturnType<typeof setTimeout> | undefined;

    this.logger.info(
      { cwd, hasSession: !!sessionId, outputsDir, executable, engine: 'antigravity', transport: 'print' },
      'Starting Antigravity print execution',
    );

    const finishWithError = (message: string): void => {
      if (terminalResultDelivered) return;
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

    const emitEvent = (event: AntigravityPrintEvent): void => {
      const messages = translateAntigravityPrintEvent(event, state);
      for (const message of messages) {
        if (message.type === 'result') {
          if (terminalResultDelivered) continue;
          terminalResultDelivered = true;
          queue.enqueue(message);
          queue.finish();
          exitTimer = setTimeout(() => {
            if (!child || child.exitCode !== null || child.signalCode !== null) return;
            this.logger.warn({ pid: child.pid }, 'Antigravity emitted a terminal result but did not exit; terminating process');
            child.kill('SIGTERM');
            const killTimer = setTimeout(() => {
              if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
            }, AGY_EXIT_GRACE_MS);
            killTimer.unref?.();
          }, AGY_EXIT_GRACE_MS);
          exitTimer.unref?.();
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
          emitEvent(JSON.parse(line) as AntigravityPrintEvent);
        } catch (err) {
          this.logger.warn({ err, line: line.slice(0, 200) }, 'Failed to parse Antigravity stream-json event');
        }
      }
    };

    try {
      child = spawn(executable, args, {
        cwd,
        env: buildAntigravityEnv(agyConfig),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err: any) {
      finishWithError(err?.message || String(err));
    }

    if (child) {
      if (abortController.signal.aborted) {
        child.kill('SIGTERM');
      } else {
        abortController.signal.addEventListener('abort', () => child?.kill('SIGTERM'), { once: true });
      }

      child.stdout?.on('data', processStdout);
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr = (stderr + chunk.toString('utf-8')).slice(-4000);
      });
      child.on('error', (err) => {
        finishWithError(err.message);
      });
      child.on('close', (code, signal) => {
        if (exitTimer) clearTimeout(exitTimer);
        if (stdoutBuffer.trim()) {
          try {
            emitEvent(JSON.parse(stdoutBuffer) as AntigravityPrintEvent);
          } catch {
            // Ignore trailing partial line
          }
          stdoutBuffer = '';
        }
        if (!terminalResultDelivered) {
          if (abortController.signal.aborted) {
            finishWithError('Task was stopped');
          } else if (code !== 0) {
            finishWithError(`Antigravity exited with code ${code ?? signal}${stderr ? ': ' + stderr.trim() : ''}`);
          } else {
            terminalResultDelivered = true;
            queue.enqueue(buildAntigravityResultMessage({
              sessionId: state.sessionId ?? sessionId,
              text: state.lastAgentText,
              durationMs: Date.now() - startTime,
              model: state.model,
              contextWindow: state.contextWindow,
              usage: state.lastUsage,
              isError: false,
            }));
            queue.finish();
          }
        }
      });
    }

    return {
      stream: queue[Symbol.asyncIterator]() as AsyncGenerator<SDKMessage>,
      sendAnswer: () => {},
      resolveQuestion: () => {},
      finish: () => {
        if (exitTimer) clearTimeout(exitTimer);
        if (child && child.exitCode === null && child.signalCode === null) {
          child.kill('SIGTERM');
        }
        queue.finish();
      },
    };
  }

  startExecution(options: ExecutorOptions): ExecutionHandle {
    const transport = this.config.antigravity?.transport ?? 'acp';
    if (transport === 'print') {
      return this.startPrint(options);
    }
    return this.startAcp(options);
  }

  compact(options: ExecutorOptions): ExecutionHandle {
    if (!options.sessionId) {
      throw new Error('No Antigravity session to compact');
    }
    const agyConfig = this.config.antigravity ?? {};
    const executable = resolveAntigravityPath(agyConfig.executable);
    const queue = new AsyncQueue<SDKMessage>();
    const startTime = Date.now();
    let child: ChildProcess | undefined;
    let stderr = '';
    let stdout = '';
    let finished = false;

    const done = (error?: string) => {
      if (finished) return;
      finished = true;
      queue.enqueue(buildAntigravityResultMessage({
        sessionId: options.sessionId,
        text: stdout.trim(),
        durationMs: Date.now() - startTime,
        isError: Boolean(error),
        errorMessage: error,
      }));
      queue.finish();
    };

    try {
      child = spawn(executable, ['conversations', 'compact', '--yes', options.sessionId], {
        cwd: options.cwd,
        env: buildAntigravityEnv(agyConfig),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      if (options.abortController.signal.aborted) {
        child.kill('SIGTERM');
      } else {
        options.abortController.signal.addEventListener('abort', () => child?.kill('SIGTERM'), { once: true });
      }
      child.stdout?.on('data', (c: Buffer) => { stdout += c.toString('utf-8'); });
      child.stderr?.on('data', (c: Buffer) => { stderr += c.toString('utf-8'); });
      child.on('error', (err) => done(err.message));
      child.on('close', (code) => {
        if (options.abortController.signal.aborted) done('Compaction cancelled');
        else if (code !== 0) done(`agy conversations compact exited with code ${code}${stderr ? ': ' + stderr.trim() : ''}`);
        else done();
      });
    } catch (err: any) {
      done(err?.message || String(err));
    }

    return {
      stream: queue[Symbol.asyncIterator]() as AsyncGenerator<SDKMessage>,
      sendAnswer: () => {},
      resolveQuestion: () => {},
      finish: () => {
        if (child && child.exitCode === null && child.signalCode === null) {
          child.kill('SIGTERM');
        }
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
}
