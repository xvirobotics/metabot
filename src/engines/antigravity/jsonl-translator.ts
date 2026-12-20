import type { SDKMessage } from '../types.js';

export interface AntigravityTranslatorState {
  sessionId?: string;
  lastAgentText: string;
  startTime: number;
  model?: string;
  contextWindow?: number;
  startedTools: Set<string>;
}

export interface AntigravityUsage {
  input_tokens?: number;
  output_tokens?: number;
  thinking_tokens?: number;
  cache_read_tokens?: number;
  total_tokens?: number;
}

export interface AntigravitySubagentEntry {
  type_name?: string;
  role?: string;
  conversation_id?: string;
  log_uri?: string;
}

export interface AntigravityStreamEvent {
  event: string;
  conversation_id?: string;
  init?: {
    cwd?: string;
    tools?: string[];
    permission_mode?: string;
    model?: string;
    agent?: string;
  };
  step_update?: {
    conversation_id?: string;
    step_index?: number;
    state?: 'ACTIVE' | 'DONE' | string;
    step_type?: 'user_input' | 'agent_response' | 'tool' | 'checkpoint' | string;
    tool_name?: string;
    text_delta?: string;
    duration_seconds?: number;
    usage?: AntigravityUsage;
    tool_info?: {
      name?: string;
      parameters?: unknown;
      output?: unknown;
      error?: { type?: string; message?: string };
    };
    subagent_info?: {
      subagents?: AntigravitySubagentEntry[];
    };
  };
  result?: {
    conversation_id?: string;
    status?: 'SUCCESS' | 'ERROR' | 'CANCELED' | 'INTERRUPTED' | 'INVALID' | 'WAITING' | 'RUNNING' | string;
    response?: string;
    error?: string;
    duration_seconds?: number;
    num_turns?: number;
    usage?: AntigravityUsage;
  };
}

export function createAntigravityTranslatorState(options: {
  model?: string;
  contextWindow?: number;
} = {}): AntigravityTranslatorState {
  return {
    lastAgentText: '',
    startTime: Date.now(),
    model: options.model,
    contextWindow: options.contextWindow,
    startedTools: new Set(),
  };
}

export function translateAntigravityEvent(
  event: AntigravityStreamEvent,
  state: AntigravityTranslatorState,
): SDKMessage[] {
  switch (event.event) {
    case 'init': {
      if (event.conversation_id) state.sessionId = event.conversation_id;
      if (event.init?.model) state.model = event.init.model;
      return [{ type: 'system', subtype: 'init', session_id: state.sessionId }];
    }

    case 'step_update':
      return translateStepUpdate(event.step_update, state);

    case 'result':
      return [buildResultMessage(event.result, state)];

    default:
      return [];
  }
}

function translateStepUpdate(
  step: AntigravityStreamEvent['step_update'],
  state: AntigravityTranslatorState,
): SDKMessage[] {
  if (!step) return [];
  if (step.conversation_id && !state.sessionId) {
    state.sessionId = step.conversation_id;
  }

  const messages: SDKMessage[] = [];

  if (step.step_type === 'agent_response' && typeof step.text_delta === 'string' && step.text_delta.length > 0) {
    state.lastAgentText += step.text_delta;
    messages.push({
      type: 'stream_event',
      session_id: state.sessionId,
      event: {
        type: 'content_block_delta',
        delta: {
          type: 'text_delta',
          text: step.text_delta,
        },
      },
    });
  }

  if (step.step_type === 'tool') {
    const toolId = `agy-step-${step.step_index ?? 0}`;
    const toolName = step.tool_name || step.tool_info?.name || 'Tool';
    if (!state.startedTools.has(toolId)) {
      state.startedTools.add(toolId);
      messages.push({
        type: 'assistant',
        session_id: state.sessionId,
        message: {
          content: [{
            type: 'tool_use',
            id: toolId,
            name: toolName,
            input: step.tool_info?.parameters ?? {},
          }],
        },
      });
    }
    if (step.state === 'DONE') {
      const resultText = formatToolOutput(step.tool_info);
      messages.push({
        type: 'user',
        session_id: state.sessionId,
        message: {
          content: [{
            type: 'tool_result',
            id: toolId,
            text: resultText,
          }],
        },
      });
    }
  }

  const subagents = step.subagent_info?.subagents;
  if (Array.isArray(subagents) && subagents.length > 0) {
    for (let i = 0; i < subagents.length; i++) {
      const sub = subagents[i];
      const subId = `agy-subagent-${step.step_index ?? 0}-${i}`;
      if (!state.startedTools.has(subId)) {
        state.startedTools.add(subId);
        messages.push({
          type: 'assistant',
          session_id: state.sessionId,
          message: {
            content: [{
              type: 'tool_use',
              id: subId,
              name: 'Agent',
              input: {
                subagent_type: sub.type_name ?? 'subagent',
                description: sub.role ?? sub.type_name ?? 'subagent',
              },
            }],
          },
        });
      }
    }
  }

  return messages;
}

function formatToolOutput(toolInfo: NonNullable<AntigravityStreamEvent['step_update']>['tool_info']): string {
  if (!toolInfo) return '';
  if (toolInfo.error?.message) {
    return toolInfo.error.type ? `${toolInfo.error.type}: ${toolInfo.error.message}` : toolInfo.error.message;
  }
  if (typeof toolInfo.output === 'string') return toolInfo.output;
  if (toolInfo.output === undefined || toolInfo.output === null) return '';
  try {
    return JSON.stringify(toolInfo.output);
  } catch {
    return String(toolInfo.output);
  }
}

function buildResultMessage(
  result: AntigravityStreamEvent['result'],
  state: AntigravityTranslatorState,
): SDKMessage {
  const r = result ?? {};
  const sessionId = r.conversation_id || state.sessionId;
  if (sessionId) state.sessionId = sessionId;

  const isError = r.status !== 'SUCCESS';
  const responseText = (typeof r.response === 'string' && r.response.length > 0)
    ? r.response
    : state.lastAgentText;
  const durationMs = typeof r.duration_seconds === 'number'
    ? Math.round(r.duration_seconds * 1000)
    : Date.now() - state.startTime;

  const modelKey = state.model ?? 'gemini-4-neon';
  const modelUsage = {
    [modelKey]: {
      inputTokens: r.usage?.input_tokens ?? 0,
      outputTokens: r.usage?.output_tokens ?? 0,
      contextWindow: state.contextWindow ?? 512_000,
      costUSD: 0,
    },
  };

  return {
    type: 'result',
    subtype: isError ? 'error_during_execution' : 'success',
    session_id: sessionId,
    duration_ms: durationMs,
    num_turns: r.num_turns,
    result: responseText,
    is_error: isError,
    errors: isError ? [r.error || 'Antigravity execution failed'] : undefined,
    modelUsage,
  };
}
