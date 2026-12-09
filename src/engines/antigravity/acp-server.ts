import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Logger } from '../../utils/logger.js';
import { AsyncQueue } from '../../utils/async-queue.js';
import type { ExecutionHandle, SDKMessage } from '../claude/executor.js';
import {
  buildAntigravityResultMessage,
  DEFAULT_ANTIGRAVITY_CONTEXT_WINDOW,
  normalizeAntigravityTool,
  type AntigravityUsage,
} from './jsonl-translator.js';

interface AcpPermissionOption {
  optionId: string;
  name: string;
  kind?: string;
}

interface AcpToolCall {
  toolCallId?: string;
  name?: string;
  args?: Record<string, unknown>;
  rawInput?: Record<string, unknown>;
  rawOutput?: Record<string, unknown>;
  status?: string;
  kind?: string;
  title?: string;
  content?: Array<{
    type?: string;
    content?: { type?: string; text?: string };
    text?: string;
  }>;
}

interface AcpConfigOption {
  id: string;
  category?: string;
  currentValue?: string;
  options?: Array<{ value: string; name?: string }>;
}

interface AcpSessionResult {
  sessionId?: string;
  models?: {
    currentModelId?: string;
    availableModels?: Array<{ modelId: string; name?: string }>;
  };
  modes?: {
    currentModeId?: string;
    availableModes?: Array<{ id: string; name?: string }>;
  };
  configOptions?: AcpConfigOption[];
}

interface AcpPromptResult {
  stopReason?: string;
  usage?: {
    inputTokens?: number;
    outputTokens?: number;
    cachedReadTokens?: number;
    cachedWriteTokens?: number;
    thoughtTokens?: number;
    totalTokens?: number;
  };
}

interface AcpRpcMessage {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { message?: string; code?: number };
}

export interface AcpRun extends ExecutionHandle {
  canSteer(): boolean;
  steer(text: string): Promise<'steered' | 'no-active-turn'>;
}

interface PendingPermission {
  rpcId: number | string;
  questionText: string;
  options: AcpPermissionOption[];
}

/**
 * Split a combined Antigravity model ID (e.g. `gemini-4-neon-high`, `claude-opus-5-5-medium`)
 * into base model + thought_level when ACP configOptions expose separate `model` and `thought_level`.
 */
export function resolveAcpModelAndEffort(
  requestedModel: string | undefined,
  requestedEffort: string | undefined,
  configOptions?: AcpConfigOption[],
): { modelValue?: string; thoughtLevel?: string } {
  const modelOpt = configOptions?.find(c => c.id === 'model');
  const effortOpt = configOptions?.find(c => c.id === 'thought_level');
  const validModels = new Set((modelOpt?.options ?? []).map(o => o.value));
  const validEfforts = new Set((effortOpt?.options ?? []).map(o => o.value));

  let modelValue: string | undefined;
  let thoughtLevel: string | undefined;

  if (requestedModel) {
    const trimmed = requestedModel.trim();
    if (validModels.size === 0 || validModels.has(trimmed)) {
      modelValue = trimmed;
    } else {
      // Try stripping trailing -low / -medium / -high / -xhigh / -max / -none
      const match = trimmed.match(/^(.+)-(none|low|medium|high|xhigh|max)$/i);
      if (match) {
        const [, base, suffix] = match;
        if (validModels.has(base)) {
          modelValue = base;
          if (!requestedEffort && (validEfforts.size === 0 || validEfforts.has(suffix.toLowerCase()))) {
            thoughtLevel = suffix.toLowerCase();
          }
        }
      }
      // If still unmatched, pass through verbatim and let ACP validate/handle gracefully.
      if (!modelValue) modelValue = trimmed;
    }
  }

  if (requestedEffort) {
    const normalized = requestedEffort.trim().toLowerCase();
    // Map Codex's 'ultra' to 'xhigh' if needed
    const mapped = normalized === 'ultra' ? 'xhigh' : normalized;
    if (validEfforts.size === 0 || validEfforts.has(mapped)) {
      thoughtLevel = mapped;
    }
  }

  return { modelValue, thoughtLevel };
}

/** Match a user's button click or free-text reply to one of ACP's permission options. */
export function matchPermissionOption(
  options: AcpPermissionOption[],
  rawAnswer: string,
): AcpPermissionOption | undefined {
  if (options.length === 0) return undefined;
  const answer = rawAnswer.trim().toLowerCase();
  if (!answer) return undefined;

  // 1. Exact match on optionId or name
  const exact = options.find(
    o => o.optionId.toLowerCase() === answer || o.name.toLowerCase() === answer,
  );
  if (exact) return exact;

  // 2. Prefix/contains match on name (e.g. "Allow" inside "Allow once")
  const partial = options.find(
    o => o.name.toLowerCase().includes(answer) || answer.includes(o.name.toLowerCase()),
  );
  if (partial) return partial;

  // 3. Natural language allow/deny heuristics (English + Chinese)
  const isAllow = /^(y|yes|ok|okay|allow|approve|proceed|confirm|允许|同意|批准|确认|继续|通过|好的|可以)$/i.test(answer);
  if (isAllow) {
    return options.find(o => o.kind?.startsWith('allow'))
      ?? options.find(o => /allow|approve|yes/i.test(o.optionId) || /allow|approve|yes/i.test(o.name));
  }
  const isDeny = /^(n|no|deny|reject|decline|cancel|stop|拒绝|不同意|取消|禁止|不行)$/i.test(answer);
  if (isDeny) {
    return options.find(o => o.kind?.startsWith('reject'))
      ?? options.find(o => /deny|reject|no|cancel/i.test(o.optionId) || /deny|reject|no|cancel/i.test(o.name));
  }

  return undefined;
}

function formatPermissionPrompt(toolCall: AcpToolCall | undefined): { header: string; question: string } {
  const rawName = toolCall?.name || 'Tool';
  const args = toolCall?.rawInput ?? toolCall?.args ?? {};
  const title = toolCall?.title;
  const normalized = normalizeAntigravityTool(rawName, args, title);

  let detail = '';
  if (normalized.name === 'Bash' && typeof normalized.input.command === 'string' && normalized.input.command) {
    detail = `\`${normalized.input.command}\``;
  } else if (typeof normalized.input.file_path === 'string' && normalized.input.file_path) {
    detail = `\`${normalized.input.file_path}\``;
  } else if (title) {
    detail = `\`${title}\``;
  } else {
    const keys = Object.keys(args);
    if (keys.length > 0) {
      const compact = JSON.stringify(args);
      detail = `\`${compact.length > 160 ? compact.slice(0, 157) + '...' : compact}\``;
    }
  }

  const header = `Approval: ${normalized.name}`.slice(0, 40);
  const question = detail
    ? `Allow **${normalized.name}** (${rawName})?\n${detail}`
    : `Allow **${normalized.name}** (${rawName})?`;
  return { header, question };
}

function extractToolOutputText(toolCall: AcpToolCall): string {
  if (Array.isArray(toolCall.content)) {
    const parts: string[] = [];
    for (const item of toolCall.content) {
      if (typeof item.text === 'string' && item.text) parts.push(item.text);
      else if (typeof item.content?.text === 'string' && item.content.text) parts.push(item.content.text);
    }
    if (parts.length > 0) return parts.join('\n');
  }
  if (toolCall.rawOutput) {
    if (typeof toolCall.rawOutput.output === 'string') return toolCall.rawOutput.output;
    if (typeof toolCall.rawOutput.error === 'string') return toolCall.rawOutput.error;
    try {
      return JSON.stringify(toolCall.rawOutput);
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * A private `agy acp --stdio` process per turn; persisted conversation IDs survive
 * process teardown via `session/resume`. Supports native mid-turn steering (by issuing
 * a superseding `session/prompt` on the active session) and interactive tool approval
 * (bridging `session/request_permission` to MetaBot's `AskUserQuestion` card).
 */
export function startAcpRun(input: {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
  prompt: string;
  sessionId?: string;
  model?: string;
  effort?: string;
  mode?: string;
  contextWindow?: number;
  signal: AbortSignal;
  logger: Logger;
}): AcpRun {
  const queue = new AsyncQueue<SDKMessage>();
  const startTime = Date.now();
  let child: ChildProcess | undefined;
  let sessionId: string | undefined = input.sessionId;
  let activePromptId: number | undefined;
  let activeModel: string | undefined = input.model;
  let contextWindow = input.contextWindow ?? DEFAULT_ANTIGRAVITY_CONTEXT_WINDOW;
  let usedContextTokens: number | undefined;
  let accumulatedText = '';
  let turnCount = 1;
  let done = false;
  let sequence = 0;
  let stderr = '';
  let lastUsage: AntigravityUsage | undefined;

  const startedTools = new Set<string>();
  const completedTools = new Set<string>();
  const pendingRpc = new Map<number, {
    resolve: (value: unknown) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();
  const pendingPermissions = new Map<string, PendingPermission>();

  const write = (message: unknown) => {
    if (!child?.stdin?.writable || done) {
      throw new Error('Antigravity ACP connection is closed');
    }
    child.stdin.write(JSON.stringify(message) + '\n');
  };

  const request = <T = unknown>(
    method: string,
    params: unknown,
    timeoutMs = 60_000,
  ): { id: number; promise: Promise<T> } => {
    const id = ++sequence;
    const promise = new Promise<T>((resolve, reject) => {
      const timer = timeoutMs > 0
        ? setTimeout(() => {
            pendingRpc.delete(id);
            reject(new Error(`Antigravity ACP request timed out: ${method}`));
          }, timeoutMs)
        : setTimeout(() => {}, 0);
      if (timeoutMs <= 0) clearTimeout(timer);
      pendingRpc.set(id, { resolve: value => resolve(value as T), reject, timer });
      try {
        write({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        clearTimeout(timer);
        pendingRpc.delete(id);
        reject(err);
      }
    });
    return { id, promise };
  };

  const close = () => {
    input.signal.removeEventListener('abort', abort);
    for (const p of pendingRpc.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('Antigravity ACP connection closed'));
    }
    pendingRpc.clear();
    pendingPermissions.clear();
    if (child && child.exitCode === null && child.signalCode === null) {
      if (sessionId && child.stdin?.writable) {
        try {
          child.stdin.write(JSON.stringify({
            jsonrpc: '2.0',
            method: 'session/cancel',
            params: { sessionId },
          }) + '\n');
        } catch {
          // Ignore write errors during shutdown.
        }
      }
      child.kill('SIGTERM');
      const timer = setTimeout(() => {
        if (child && child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL');
        }
      }, 1000);
      timer.unref();
    }
  };

  const finish = (error?: string) => {
    if (done) return;
    done = true;
    activePromptId = undefined;
    queue.enqueue(buildAntigravityResultMessage({
      sessionId,
      text: accumulatedText,
      durationMs: Date.now() - startTime,
      numTurns: turnCount,
      model: activeModel,
      contextWindow,
      usage: lastUsage,
      usedContextTokens,
      isError: Boolean(error),
      errorMessage: error,
    }));
    queue.finish();
    close();
  };

  const abort = () => {
    // Reject any outstanding permission requests cleanly before tearing down.
    for (const perm of pendingPermissions.values()) {
      try {
        write({ jsonrpc: '2.0', id: perm.rpcId, result: { outcome: { outcome: 'cancelled' } } });
      } catch {
        // Ignore
      }
    }
    pendingPermissions.clear();
    finish('Task was stopped');
  };

  const respondToPermission = (toolId: string, answerText: string) => {
    const perm = pendingPermissions.get(toolId);
    if (!perm || done) return;
    const matched = matchPermissionOption(perm.options, answerText);
    const chosen = matched
      ?? perm.options.find(o => o.kind?.startsWith('reject'))
      ?? perm.options[perm.options.length - 1];
    pendingPermissions.delete(toolId);

    if (chosen) {
      write({
        jsonrpc: '2.0',
        id: perm.rpcId,
        result: { outcome: { outcome: 'selected', optionId: chosen.optionId } },
      });
    } else {
      write({
        jsonrpc: '2.0',
        id: perm.rpcId,
        result: { outcome: { outcome: 'cancelled' } },
      });
    }

    // Emit synthetic tool_result so StreamProcessor marks the AskUserQuestion as resolved.
    queue.enqueue({
      type: 'user',
      session_id: sessionId,
      message: {
        content: [{
          type: 'tool_result',
          id: toolId,
          text: chosen ? `Selected: ${chosen.name}` : 'Cancelled',
        }],
      },
    });
  };

  const handleSessionUpdate = (update: Record<string, unknown>) => {
    const kind = update.sessionUpdate;
    if (kind === 'usage_update') {
      if (typeof update.used === 'number') usedContextTokens = update.used;
      if (typeof update.size === 'number' && update.size > 0) contextWindow = update.size;
      return;
    }

    if (kind === 'agent_message_chunk') {
      const content = update.content as { type?: string; text?: string } | undefined;
      if (content?.type === 'text' && typeof content.text === 'string' && content.text.length > 0) {
        accumulatedText += content.text;
        queue.enqueue({
          type: 'stream_event',
          session_id: sessionId,
          event: {
            type: 'content_block_delta',
            delta: { type: 'text_delta', text: content.text },
          },
        });
      }
      return;
    }

    if (kind === 'agent_thought_chunk') {
      const content = update.content as { type?: string; text?: string } | undefined;
      if (typeof content?.text === 'string' && content.text.length > 0) {
        queue.enqueue({
          type: 'stream_event',
          session_id: sessionId,
          event: {
            type: 'content_block_delta',
            delta: { type: 'thinking_delta', text: content.text },
          },
        });
      }
      return;
    }

    if (kind === 'tool_call' || kind === 'tool_call_update') {
      const tc = update as unknown as AcpToolCall;
      const toolId = tc.toolCallId || `agy-tool-${startedTools.size + 1}`;
      const normalized = normalizeAntigravityTool(tc.name, tc.rawInput ?? tc.args, tc.title);

      if (!startedTools.has(toolId)) {
        startedTools.add(toolId);
        queue.enqueue({
          type: 'assistant',
          session_id: sessionId,
          message: {
            content: [{
              type: 'tool_use',
              id: toolId,
              name: normalized.name,
              input: normalized.input,
            }],
          },
        });
      }

      if (tc.status === 'completed' || tc.status === 'failed' || tc.status === 'cancelled') {
        if (!completedTools.has(toolId)) {
          completedTools.add(toolId);
          queue.enqueue({
            type: 'user',
            session_id: sessionId,
            message: {
              content: [{
                type: 'tool_result',
                id: toolId,
                text: extractToolOutputText(tc),
              }],
            },
          });
        }
      }
    }
  };

  const receive = (message: AcpRpcMessage) => {
    if (done) return;

    // 1. Response to a client->server request
    if (message.id !== undefined && !message.method) {
      const p = pendingRpc.get(Number(message.id));
      if (!p) return;
      clearTimeout(p.timer);
      pendingRpc.delete(Number(message.id));
      if (message.error) p.reject(new Error(message.error.message || 'ACP request failed'));
      else p.resolve(message.result);
      return;
    }

    const params = message.params ?? {};

    // 2. Server->client interactive request (has both id and method)
    if (message.id !== undefined && message.method) {
      if (message.method === 'session/request_permission') {
        const toolCall = params.toolCall as AcpToolCall | undefined;
        const options = Array.isArray(params.options)
          ? (params.options as AcpPermissionOption[])
          : [
              { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
              { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
            ];
        const toolId = `agy-perm-${message.id}`;
        const { header, question } = formatPermissionPrompt(toolCall);
        pendingPermissions.set(toolId, { rpcId: message.id, questionText: question, options });
        queue.enqueue({
          type: 'assistant',
          session_id: sessionId,
          message: {
            content: [{
              type: 'tool_use',
              id: toolId,
              name: 'AskUserQuestion',
              input: {
                questions: [{
                  header,
                  question,
                  options: options.map(o => ({
                    label: o.name,
                    description: o.kind ? o.kind.replace(/_/g, ' ') : o.optionId,
                  })),
                  multiSelect: false,
                }],
              },
            }],
          },
        });
      } else {
        write({
          jsonrpc: '2.0',
          id: message.id,
          error: { code: -32601, message: `Method not supported by MetaBot ACP client: ${message.method}` },
        });
      }
      return;
    }

    // 3. Server->client notification
    if (message.method === 'session/update') {
      const update = params.update as Record<string, unknown> | undefined;
      if (update) handleSessionUpdate(update);
    }
  };

  const attachPromptCompletion = (promptId: number, promise: Promise<AcpPromptResult>) => {
    void promise
      .then((res) => {
        if (res?.usage) {
          lastUsage = {
            input_tokens: res.usage.inputTokens,
            output_tokens: res.usage.outputTokens,
            cache_read_tokens: res.usage.cachedReadTokens,
            thinking_tokens: res.usage.thoughtTokens,
            total_tokens: res.usage.totalTokens,
          };
        }
        // Only finish if this is still the latest active prompt (not superseded by steer()).
        if (activePromptId !== promptId) return;
        const stopReason = res?.stopReason;
        if (stopReason === 'cancelled') {
          finish('Task was stopped');
        } else {
          finish();
        }
      })
      .catch((err) => {
        if (activePromptId !== promptId) return;
        finish(err instanceof Error ? err.message : String(err));
      });
  };

  try {
    child = spawn(input.command, input.args, {
      cwd: input.cwd,
      env: input.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const lines = createInterface({ input: child.stdout! });
    lines.on('line', (line) => {
      if (!line.trim()) return;
      try {
        receive(JSON.parse(line) as AcpRpcMessage);
      } catch (err) {
        input.logger.warn({ err, line: line.slice(0, 200) }, 'Invalid Antigravity ACP message');
      }
    });
    child.stderr?.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-4000);
    });
    child.stdin?.on('error', (err) => finish(err.message));
    child.on('error', (err) => finish(err.message));
    child.on('close', (code) => {
      lines.close();
      if (!done) {
        finish(`Antigravity ACP exited before completion (code ${code})${stderr ? ': ' + stderr : ''}`);
      }
    });
    input.signal.addEventListener('abort', abort, { once: true });

    if (input.signal.aborted) {
      abort();
    } else {
      void (async () => {
        await request('initialize', {
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
          clientInfo: { name: 'metabot', version: '1.3.4' },
        }).promise;

        let sessionRes: AcpSessionResult;
        if (input.sessionId) {
          try {
            sessionRes = await request<AcpSessionResult>('session/resume', {
              sessionId: input.sessionId,
              cwd: input.cwd,
              mcpServers: [],
            }).promise;
          } catch (resumeErr) {
            input.logger.warn(
              { err: resumeErr, sessionId: input.sessionId },
              'Antigravity ACP session/resume failed; starting a new session',
            );
            sessionRes = await request<AcpSessionResult>('session/new', {
              cwd: input.cwd,
              mcpServers: [],
            }).promise;
          }
        } else {
          sessionRes = await request<AcpSessionResult>('session/new', {
            cwd: input.cwd,
            mcpServers: [],
          }).promise;
        }

        sessionId = sessionRes.sessionId ?? input.sessionId;
        if (!activeModel && sessionRes.models?.currentModelId) {
          activeModel = sessionRes.models.currentModelId;
        }
        if (sessionId) {
          queue.enqueue({ type: 'system', subtype: 'init', session_id: sessionId });
        }

        // Apply requested model / effort / mode via session/set_config_option (best-effort)
        const { modelValue, thoughtLevel } = resolveAcpModelAndEffort(
          input.model,
          input.effort,
          sessionRes.configOptions,
        );
        if (sessionId && modelValue) {
          try {
            await request('session/set_config_option', {
              sessionId,
              configId: 'model',
              value: modelValue,
            }).promise;
          } catch (err) {
            input.logger.warn({ err, modelValue }, 'Failed to set Antigravity ACP model option');
          }
        }
        if (sessionId && thoughtLevel) {
          try {
            await request('session/set_config_option', {
              sessionId,
              configId: 'thought_level',
              value: thoughtLevel,
            }).promise;
          } catch (err) {
            input.logger.warn({ err, thoughtLevel }, 'Failed to set Antigravity ACP thought_level option');
          }
        }
        if (sessionId && input.mode && input.mode !== 'default') {
          try {
            await request('session/set_config_option', {
              sessionId,
              configId: 'mode',
              value: input.mode,
            }).promise;
          } catch (err) {
            input.logger.warn({ err, mode: input.mode }, 'Failed to set Antigravity ACP mode option');
          }
        }

        // Send initial prompt (no RPC timeout since agent turns can run for minutes)
        const promptReq = request<AcpPromptResult>(
          'session/prompt',
          { sessionId, prompt: [{ type: 'text', text: input.prompt }] },
          0,
        );
        activePromptId = promptReq.id;
        attachPromptCompletion(promptReq.id, promptReq.promise);
      })().catch((err) => finish(err instanceof Error ? err.message : String(err)));
    }
  } catch (err) {
    finish(err instanceof Error ? err.message : String(err));
  }

  return {
    stream: queue[Symbol.asyncIterator]() as AsyncGenerator<SDKMessage>,
    canSteer: () => !done && Boolean(sessionId) && activePromptId !== undefined,
    async steer(text: string): Promise<'steered' | 'no-active-turn'> {
      if (done || !sessionId || activePromptId === undefined) return 'no-active-turn';
      if (pendingPermissions.size > 0) {
        throw new Error('The active turn is waiting for a permission approval; answer the approval card first.');
      }
      turnCount += 1;
      // Issue a superseding session/prompt on the active ACP session.
      // Antigravity ACP immediately resolves the prior prompt request while keeping
      // in-flight tool calls alive and incorporating this steering prompt into the turn.
      const prevPromptId = activePromptId;
      const steerReq = request<AcpPromptResult>(
        'session/prompt',
        { sessionId, prompt: [{ type: 'text', text }] },
        0,
      );
      activePromptId = steerReq.id;
      void steerReq.promise.catch(() => {
        if (activePromptId === steerReq.id) {
          activePromptId = prevPromptId;
        }
      });
      attachPromptCompletion(steerReq.id, steerReq.promise);
      return 'steered';
    },
    sendAnswer(toolUseId: string, _sessionId: string, text: string) {
      if (pendingPermissions.has(toolUseId)) {
        respondToPermission(toolUseId, text);
      }
    },
    resolveQuestion(toolUseId: string, answers: Record<string, string>) {
      const perm = pendingPermissions.get(toolUseId);
      if (!perm) return;
      const firstAnswer = answers[perm.questionText] ?? Object.values(answers)[0] ?? '';
      respondToPermission(toolUseId, firstAnswer);
    },
    finish() {
      if (!done) {
        done = true;
        queue.finish();
      }
      close();
    },
  };
}
