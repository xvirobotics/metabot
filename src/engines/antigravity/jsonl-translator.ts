import type { SDKMessage } from '../claude/executor.js';

export const DEFAULT_ANTIGRAVITY_CONTEXT_WINDOW = 1_048_576;

export interface AntigravityUsage {
  input_tokens?: number;
  output_tokens?: number;
  thinking_tokens?: number;
  cache_read_tokens?: number;
  total_tokens?: number;
}

export interface AntigravityToolInfo {
  name?: string;
  parameters?: Record<string, unknown>;
  output?: string;
  error?: string;
}

export interface AntigravityStepUpdate {
  conversation_id?: string;
  step_index?: number;
  state?: string;
  step_type?: string;
  text_delta?: string;
  thinking_delta?: string;
  tool_name?: string;
  tool_info?: AntigravityToolInfo;
  duration_seconds?: number;
  usage?: AntigravityUsage;
}

export interface AntigravityResultPayload {
  conversation_id?: string;
  status?: string;
  response?: string;
  error?: string;
  duration_seconds?: number;
  num_turns?: number;
  usage?: AntigravityUsage;
}

export interface AntigravityPrintEvent {
  event: string;
  conversation_id?: string;
  init?: {
    cwd?: string;
    tools?: string[];
    permission_mode?: string;
  };
  step_update?: AntigravityStepUpdate;
  result?: AntigravityResultPayload;
  error?: { message?: string } | string;
}

export interface AntigravityTranslatorState {
  sessionId?: string;
  lastAgentText: string;
  startTime: number;
  model?: string;
  contextWindow: number;
  lastUsage?: AntigravityUsage;
  startedTools: Set<string>;
  completedTools: Set<string>;
}

export function createAntigravityTranslatorState(options: {
  model?: string;
  contextWindow?: number;
} = {}): AntigravityTranslatorState {
  return {
    lastAgentText: '',
    startTime: Date.now(),
    model: options.model,
    contextWindow: options.contextWindow ?? DEFAULT_ANTIGRAVITY_CONTEXT_WINDOW,
    startedTools: new Set<string>(),
    completedTools: new Set<string>(),
  };
}

/**
 * Normalize Antigravity tool names & arguments into the canonical tool names
 * that MetaBot's StreamProcessor and Feishu cards format richly (Bash/Read/Write/Edit/Grep/Glob).
 * Unknown tools are passed through as-is.
 */
export function normalizeAntigravityTool(
  rawName: string | undefined,
  rawArgs: Record<string, unknown> | undefined,
  title?: string,
): { name: string; input: Record<string, unknown> } {
  const args = rawArgs ?? {};
  const name = rawName || 'tool';
  switch (name) {
    case 'run_command':
    case 'execute_command':
      return {
        name: 'Bash',
        input: {
          command:
            (typeof args.CommandLine === 'string' && args.CommandLine)
            || (typeof args.command === 'string' && args.command)
            || title
            || '',
          ...args,
        },
      };
    case 'view_file':
    case 'read_file':
      return {
        name: 'Read',
        input: {
          file_path:
            (typeof args.AbsolutePath === 'string' && args.AbsolutePath)
            || (typeof args.Path === 'string' && args.Path)
            || (typeof args.file_path === 'string' && args.file_path)
            || title
            || '',
          ...args,
        },
      };
    case 'write_to_file':
    case 'write_file':
      return {
        name: 'Write',
        input: {
          file_path:
            (typeof args.TargetFile === 'string' && args.TargetFile)
            || (typeof args.Path === 'string' && args.Path)
            || (typeof args.file_path === 'string' && args.file_path)
            || title
            || '',
          ...args,
        },
      };
    case 'replace_file_content':
    case 'multi_replace_file_content':
    case 'edit_file':
      return {
        name: 'Edit',
        input: {
          file_path:
            (typeof args.TargetFile === 'string' && args.TargetFile)
            || (typeof args.Path === 'string' && args.Path)
            || (typeof args.file_path === 'string' && args.file_path)
            || title
            || '',
          ...args,
        },
      };
    case 'grep_search':
      return {
        name: 'Grep',
        input: {
          pattern:
            (typeof args.Query === 'string' && args.Query)
            || (typeof args.pattern === 'string' && args.pattern)
            || title
            || '',
          ...args,
        },
      };
    case 'find_by_name':
      return {
        name: 'Glob',
        input: {
          pattern:
            (typeof args.Pattern === 'string' && args.Pattern)
            || (typeof args.pattern === 'string' && args.pattern)
            || title
            || '',
          ...args,
        },
      };
    case 'search_web':
      return {
        name: 'WebSearch',
        input: {
          query:
            (typeof args.query === 'string' && args.query)
            || (typeof args.Query === 'string' && args.Query)
            || title
            || '',
          ...args,
        },
      };
    default:
      return { name, input: args };
  }
}

export function translateAntigravityPrintEvent(
  event: AntigravityPrintEvent,
  state: AntigravityTranslatorState,
): SDKMessage[] {
  const convId = event.conversation_id
    || event.step_update?.conversation_id
    || event.result?.conversation_id;
  if (convId && !state.sessionId) {
    state.sessionId = convId;
  }

  switch (event.event) {
    case 'init': {
      const sid = convId ?? state.sessionId;
      if (!sid) return [];
      state.sessionId = sid;
      return [{ type: 'system', subtype: 'init', session_id: sid }];
    }

    case 'step_update': {
      const step = event.step_update;
      if (!step) return [];
      if (step.usage) {
        state.lastUsage = step.usage;
      }

      if (step.step_type === 'agent_response') {
        const messages: SDKMessage[] = [];
        if (typeof step.thinking_delta === 'string' && step.thinking_delta.length > 0) {
          messages.push({
            type: 'stream_event',
            session_id: state.sessionId,
            event: {
              type: 'content_block_delta',
              delta: { type: 'thinking_delta', text: step.thinking_delta },
            },
          });
        }
        if (typeof step.text_delta === 'string' && step.text_delta.length > 0) {
          state.lastAgentText += step.text_delta;
          messages.push({
            type: 'stream_event',
            session_id: state.sessionId,
            event: {
              type: 'content_block_delta',
              delta: { type: 'text_delta', text: step.text_delta },
            },
          });
        }
        return messages;
      }

      if (step.step_type === 'tool') {
        const toolId = `agy-step-${step.step_index ?? 0}`;
        const rawName = step.tool_name || step.tool_info?.name || 'tool';
        const rawArgs = step.tool_info?.parameters;
        const normalized = normalizeAntigravityTool(rawName, rawArgs);
        const messages: SDKMessage[] = [];

        if (!state.startedTools.has(toolId)) {
          state.startedTools.add(toolId);
          messages.push({
            type: 'assistant',
            session_id: state.sessionId,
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

        if (step.state === 'DONE' || step.state === 'ERROR' || step.state === 'FAILED') {
          if (!state.completedTools.has(toolId)) {
            state.completedTools.add(toolId);
            const isError = step.state === 'ERROR' || step.state === 'FAILED' || Boolean(step.tool_info?.error);
            const content = step.tool_info?.error || step.tool_info?.output || '';
            messages.push({
              type: 'user',
              session_id: state.sessionId,
              message: {
                content: [{
                  type: 'tool_result',
                  id: toolId,
                  text: isError && content ? `Error: ${content}` : content,
                }],
              },
            });
          }
        }
        return messages;
      }

      return [];
    }

    case 'result': {
      const payload = event.result;
      const usage = payload?.usage ?? state.lastUsage;
      const isError = payload?.status !== undefined && payload.status !== 'SUCCESS';
      const finalResponse = typeof payload?.response === 'string' && payload.response.length > 0
        ? payload.response
        : state.lastAgentText;
      const messages: SDKMessage[] = [];

      // If response text wasn't streamed via deltas, emit it as a final assistant message.
      if (!state.lastAgentText && finalResponse && !isError) {
        state.lastAgentText = finalResponse;
        messages.push({
          type: 'assistant',
          session_id: state.sessionId,
          message: {
            content: [{ type: 'text', text: finalResponse }],
          },
        });
      }

      messages.push(buildAntigravityResultMessage({
        sessionId: state.sessionId,
        text: finalResponse,
        durationMs: typeof payload?.duration_seconds === 'number'
          ? Math.round(payload.duration_seconds * 1000)
          : Date.now() - state.startTime,
        numTurns: payload?.num_turns ?? 1,
        model: state.model,
        contextWindow: state.contextWindow,
        usage,
        isError,
        errorMessage: isError ? (payload?.error || `Antigravity exited with status ${payload?.status}`) : undefined,
      }));
      return messages;
    }

    case 'error': {
      const errMsg = typeof event.error === 'string'
        ? event.error
        : event.error?.message || 'Antigravity execution error';
      return [buildAntigravityResultMessage({
        sessionId: state.sessionId,
        text: state.lastAgentText,
        durationMs: Date.now() - state.startTime,
        numTurns: 1,
        model: state.model,
        contextWindow: state.contextWindow,
        usage: state.lastUsage,
        isError: true,
        errorMessage: errMsg,
      })];
    }

    default:
      return [];
  }
}

export function buildAntigravityResultMessage(params: {
  sessionId?: string;
  text: string;
  durationMs: number;
  numTurns?: number;
  model?: string;
  contextWindow?: number;
  usage?: AntigravityUsage;
  usedContextTokens?: number;
  isError: boolean;
  errorMessage?: string;
}): SDKMessage {
  const inputTokens = params.usedContextTokens ?? params.usage?.input_tokens ?? 0;
  const outputTokens = params.usage?.output_tokens ?? 0;
  const cacheRead = params.usage?.cache_read_tokens ?? 0;
  const modelKey = params.model || 'antigravity';
  const contextWindow = params.contextWindow ?? DEFAULT_ANTIGRAVITY_CONTEXT_WINDOW;
  const hasUsage = Boolean(params.usage || params.usedContextTokens !== undefined);

  return {
    type: 'result',
    subtype: params.isError ? 'error_during_execution' : 'success',
    session_id: params.sessionId,
    duration_ms: params.durationMs,
    num_turns: params.numTurns ?? 1,
    total_cost_usd: 0,
    result: params.text,
    is_error: params.isError,
    ...(params.isError && params.errorMessage ? { errors: [params.errorMessage] } : {}),
    ...(hasUsage
      ? {
          usage: {
            input_tokens: inputTokens,
            output_tokens: outputTokens,
            cache_read_input_tokens: cacheRead,
            cache_creation_input_tokens: 0,
          },
          modelUsage: {
            [modelKey]: {
              inputTokens,
              outputTokens,
              costUSD: 0,
              contextWindow,
            },
          },
        }
      : {}),
  };
}
