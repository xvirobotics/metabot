import { describe, expect, it } from 'vitest';
import { createEngine } from '../src/engines/index.js';
import {
  buildAntigravityAcpArgs,
  buildAntigravityPrintArgs,
} from '../src/engines/antigravity/executor.js';
import {
  createAntigravityTranslatorState,
  normalizeAntigravityTool,
  translateAntigravityPrintEvent,
} from '../src/engines/antigravity/jsonl-translator.js';
import {
  matchPermissionOption,
  resolveAcpModelAndEffort,
  startAcpRun,
} from '../src/engines/antigravity/acp-server.js';
import { parseAntigravityConversationsList } from '../src/engines/antigravity/session-lister.js';
import type { BotConfigBase } from '../src/config.js';
import type { SDKMessage } from '../src/engines/claude/executor.js';

const silentLogger = {
  info: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
  trace: () => {},
  fatal: () => {},
  child: () => silentLogger,
} as any;

function makeBotConfig(overrides: Partial<BotConfigBase> = {}): BotConfigBase {
  return {
    name: 'agy-test',
    engine: 'antigravity',
    claude: {
      defaultWorkingDirectory: process.cwd(),
      maxTurns: undefined,
      maxBudgetUsd: undefined,
      model: undefined,
      apiKey: undefined,
      outputsBaseDir: '/tmp',
      downloadsDir: '/tmp',
      backend: 'pty',
    },
    ...overrides,
  };
}

describe('Antigravity engine factory & CLI arg builders', () => {
  it('instantiates AntigravityEngine via createEngine', () => {
    const engine = createEngine(makeBotConfig(), silentLogger);
    expect(engine.name).toBe('antigravity');
    const executor = engine.createExecutor();
    expect(typeof executor.startExecution).toBe('function');
    expect(typeof executor.canSteer).toBe('function');
    expect(typeof executor.steer).toBe('function');
    expect(typeof executor.compact).toBe('function');
  });

  it('builds ACP args respecting permissions, sandbox, agent, addDirs, and extraArgs', () => {
    expect(buildAntigravityAcpArgs({})).toEqual(['acp', '--stdio']);
    expect(
      buildAntigravityAcpArgs({
        dangerouslySkipPermissions: true,
        sandbox: true,
        agent: 'coder',
        addDirs: ['/tmp/a', '/tmp/b'],
        extraArgs: ['--disable-telemetry'],
      }),
    ).toEqual([
      'acp',
      '--stdio',
      '--dangerously-skip-permissions',
      '--sandbox',
      '--agent',
      'coder',
      '--add-dir',
      '/tmp/a',
      '--add-dir',
      '/tmp/b',
      '--disable-telemetry',
    ]);
  });

  it('builds print stream-json args with resume, model, effort, and mode', () => {
    const args = buildAntigravityPrintArgs(
      { mode: 'accept-edits', dangerouslySkipPermissions: true },
      'hello',
      'conv-123',
      'gemini-4-neon',
      'ultra',
    );
    expect(args).toEqual([
      '-p',
      'hello',
      '--output-format',
      'stream-json',
      '--resume',
      'conv-123',
      '--model',
      'gemini-4-neon',
      '--effort',
      'xhigh',
      '--mode',
      'accept-edits',
      '--dangerously-skip-permissions',
    ]);
  });
});

describe('Antigravity print stream-json translator', () => {
  it('translates init, tool lifecycle, streaming deltas, and final result', () => {
    const state = createAntigravityTranslatorState({ model: 'gemini-4-neon' });

    const initMsgs = translateAntigravityPrintEvent(
      { event: 'init', conversation_id: 'conv-abc', init: { cwd: '/tmp' } },
      state,
    );
    expect(initMsgs).toEqual([{ type: 'system', subtype: 'init', session_id: 'conv-abc' }]);

    const toolStart = translateAntigravityPrintEvent(
      {
        event: 'step_update',
        step_update: {
          conversation_id: 'conv-abc',
          step_index: 2,
          state: 'ACTIVE',
          step_type: 'tool',
          tool_name: 'run_command',
          tool_info: { name: 'run_command', parameters: { CommandLine: 'echo hi' } },
        },
      },
      state,
    );
    expect(toolStart).toHaveLength(1);
    expect(toolStart[0]).toMatchObject({
      type: 'assistant',
      session_id: 'conv-abc',
      message: {
        content: [{ type: 'tool_use', id: 'agy-step-2', name: 'Bash', input: { command: 'echo hi' } }],
      },
    });

    const toolDone = translateAntigravityPrintEvent(
      {
        event: 'step_update',
        step_update: {
          conversation_id: 'conv-abc',
          step_index: 2,
          state: 'DONE',
          step_type: 'tool',
          tool_name: 'run_command',
          tool_info: { name: 'run_command', output: 'hi\n' },
        },
      },
      state,
    );
    expect(toolDone).toEqual([
      {
        type: 'user',
        session_id: 'conv-abc',
        message: {
          content: [{ type: 'tool_result', id: 'agy-step-2', text: 'hi\n' }],
        },
      },
    ]);

    const delta = translateAntigravityPrintEvent(
      {
        event: 'step_update',
        step_update: {
          step_index: 3,
          state: 'ACTIVE',
          step_type: 'agent_response',
          text_delta: 'Done!',
        },
      },
      state,
    );
    expect(delta).toEqual([
      {
        type: 'stream_event',
        session_id: 'conv-abc',
        event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Done!' } },
      },
    ]);

    const res = translateAntigravityPrintEvent(
      {
        event: 'result',
        result: {
          conversation_id: 'conv-abc',
          status: 'SUCCESS',
          response: 'Done!',
          duration_seconds: 1.5,
          usage: { input_tokens: 1000, output_tokens: 20, cache_read_tokens: 200 },
        },
      },
      state,
    );
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({
      type: 'result',
      subtype: 'success',
      session_id: 'conv-abc',
      duration_ms: 1500,
      result: 'Done!',
      is_error: false,
    });
  });

  it('normalizes Antigravity tool names for card rendering', () => {
    expect(normalizeAntigravityTool('view_file', { AbsolutePath: '/a/b.ts' }).name).toBe('Read');
    expect(normalizeAntigravityTool('write_to_file', { TargetFile: '/a/b.ts' }).name).toBe('Write');
    expect(normalizeAntigravityTool('replace_file_content', { TargetFile: '/a/b.ts' }).name).toBe('Edit');
    expect(normalizeAntigravityTool('grep_search', { Query: 'foo' }).name).toBe('Grep');
    expect(normalizeAntigravityTool('find_by_name', { Pattern: '*.ts' }).name).toBe('Glob');
    expect(normalizeAntigravityTool('custom_mcp_tool', { x: 1 })).toEqual({ name: 'custom_mcp_tool', input: { x: 1 } });
  });
});

describe('Antigravity ACP helpers & session lister', () => {
  it('splits combined model+effort IDs for ACP configOptions', () => {
    const configOptions = [
      { id: 'model', options: [{ value: 'gemini-4-neon' }, { value: 'claude-opus-5-5' }] },
      { id: 'thought_level', options: [{ value: 'low' }, { value: 'medium' }, { value: 'high' }, { value: 'xhigh' }] },
    ];
    expect(resolveAcpModelAndEffort('gemini-4-neon-high', undefined, configOptions)).toEqual({
      modelValue: 'gemini-4-neon',
      thoughtLevel: 'high',
    });
    expect(resolveAcpModelAndEffort('gemini-4-neon-high', 'low', configOptions)).toEqual({
      modelValue: 'gemini-4-neon',
      thoughtLevel: 'low',
    });
    expect(resolveAcpModelAndEffort('claude-opus-5-5', 'ultra', configOptions)).toEqual({
      modelValue: 'claude-opus-5-5',
      thoughtLevel: 'xhigh',
    });
  });

  it('matches permission options by exact name, optionId, and natural language allow/deny', () => {
    const opts = [
      { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
      { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
    ];
    expect(matchPermissionOption(opts, 'Allow')?.optionId).toBe('allow');
    expect(matchPermissionOption(opts, '允许')?.optionId).toBe('allow');
    expect(matchPermissionOption(opts, '拒绝')?.optionId).toBe('deny');
    expect(matchPermissionOption(opts, 'no')?.optionId).toBe('deny');
  });

  it('parses agy conversations list output', () => {
    const sample = [
      'Saved conversations: 2 (total 1.0 MB)',
      '',
      'ID                                    SIZE      MODIFIED          STATUS  TITLE',
      '232bfae5-ca56-4f52-b5b8-ae9db80dfeac  512.0 KB  2026-12-09 20:21  idle    Reply with PONG',
      'aab63a6a-076a-43d6-ae71-12a418106893  1.5 MB    2026-12-09 17:15  idle    Fix auth bug',
    ].join('\n');
    const list = parseAntigravityConversationsList(sample, {
      currentSessionId: '232bfae5-ca56-4f52-b5b8-ae9db80dfeac',
    });
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      sessionId: '232bfae5-ca56-4f52-b5b8-ae9db80dfeac',
      name: 'Reply with PONG',
      isCurrent: true,
    });
    expect(list[1]).toMatchObject({
      sessionId: 'aab63a6a-076a-43d6-ae71-12a418106893',
      name: 'Fix auth bug',
      isCurrent: false,
    });
  });
});

describe('Antigravity ACP interactive approval & mid-turn steer (mock stdio server)', () => {
  it('handles session/request_permission via AskUserQuestion and mid-turn steer via superseding session/prompt', async () => {
    // Inline Node mock ACP server script
    const mockServerScript = `
      const readline = require('readline');
      const rl = readline.createInterface({ input: process.stdin });
      const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
      let firstPromptId = null;
      let steeredPromptId = null;
      let steeredText = '';
      rl.on('line', (line) => {
        if (!line.trim()) return;
        const msg = JSON.parse(line);
        if (msg.method === 'initialize') {
          send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
        } else if (msg.method === 'session/new') {
          send({
            jsonrpc: '2.0',
            id: msg.id,
            result: {
              sessionId: 'sess-mock-1',
              models: { currentModelId: 'gemini-4-neon-high' },
              configOptions: [
                { id: 'model', options: [{ value: 'gemini-4-neon' }] },
                { id: 'thought_level', options: [{ value: 'low' }, { value: 'high' }] },
              ],
            },
          });
        } else if (msg.method === 'session/set_config_option') {
          send({ jsonrpc: '2.0', id: msg.id, result: { configOptions: [] } });
        } else if (msg.method === 'session/prompt') {
          if (firstPromptId === null) {
            firstPromptId = msg.id;
            send({
              jsonrpc: '2.0',
              method: 'session/update',
              params: {
                sessionId: 'sess-mock-1',
                update: {
                  sessionUpdate: 'tool_call',
                  toolCallId: 'call-1',
                  name: 'run_command',
                  rawInput: { CommandLine: 'echo hello' },
                  status: 'pending',
                },
              },
            });
            // Request interactive permission from client
            send({
              jsonrpc: '2.0',
              id: 'perm-1',
              method: 'session/request_permission',
              params: {
                sessionId: 'sess-mock-1',
                toolCall: {
                  toolCallId: 'call-1',
                  name: 'run_command',
                  rawInput: { CommandLine: 'echo hello' },
                },
                options: [
                  { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
                  { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
                ],
              },
            });
          } else {
            // Superseding steering prompt! Resolve firstPromptId early just like real agy acp
            steeredPromptId = msg.id;
            steeredText = msg.params.prompt[0].text;
            send({ jsonrpc: '2.0', id: firstPromptId, result: { stopReason: 'end_turn' } });
            send({
              jsonrpc: '2.0',
              method: 'session/update',
              params: {
                sessionId: 'sess-mock-1',
                update: {
                  sessionUpdate: 'agent_message_chunk',
                  content: { type: 'text', text: 'Approved & ' + steeredText },
                },
              },
            });
            send({
              jsonrpc: '2.0',
              id: steeredPromptId,
              result: {
                stopReason: 'end_turn',
                usage: { inputTokens: 100, outputTokens: 25, cachedReadTokens: 10, totalTokens: 125 },
              },
            });
          }
        } else if (msg.id === 'perm-1' && msg.result) {
          const chosen = msg.result.outcome && msg.result.outcome.optionId;
          send({
            jsonrpc: '2.0',
            method: 'session/update',
            params: {
              sessionId: 'sess-mock-1',
              update: {
                sessionUpdate: 'tool_call_update',
                toolCallId: 'call-1',
                name: 'run_command',
                status: chosen === 'allow' ? 'completed' : 'failed',
                rawOutput: { output: 'ran:' + chosen },
              },
            },
          });
        }
      });
    `;

    const abortController = new AbortController();
    const run = startAcpRun({
      command: process.execPath,
      args: ['-e', mockServerScript],
      env: process.env as Record<string, string>,
      cwd: process.cwd(),
      prompt: 'run echo hello',
      model: 'gemini-4-neon-high',
      signal: abortController.signal,
      logger: silentLogger,
    });

    const received: SDKMessage[] = [];
    let approved = false;
    let steered = false;

    for await (const msg of run.stream) {
      received.push(msg);
      if (msg.type === 'assistant' && Array.isArray(msg.message?.content)) {
        const ask = msg.message.content.find((b: any) => b.type === 'tool_use' && b.name === 'AskUserQuestion');
        if (ask && !approved) {
          approved = true;
          expect(run.canSteer()).toBe(true);
          run.resolveQuestion(ask.id, { [ask.input.questions[0].question]: 'Allow' });
        }
      }
      if (msg.type === 'user' && Array.isArray(msg.message?.content) && approved && !steered) {
        const toolDone = msg.message.content.find((b: any) => b.type === 'tool_result' && b.id === 'call-1');
        if (toolDone) {
          steered = true;
          const steerResult = await run.steer('STEERED_FINAL');
          expect(steerResult).toBe('steered');
        }
      }
    }

    expect(approved).toBe(true);
    expect(steered).toBe(true);
    const resultMsg = received.find(m => m.type === 'result');
    expect(resultMsg).toBeDefined();
    expect(resultMsg?.is_error).toBe(false);
    expect(resultMsg?.session_id).toBe('sess-mock-1');
    expect(resultMsg?.result).toBe('Approved & STEERED_FINAL');
  });
});
