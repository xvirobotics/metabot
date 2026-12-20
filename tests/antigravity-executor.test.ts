import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadAppConfig } from '../src/config.js';
import {
  AntigravityEngine,
  createEngine,
} from '../src/engines/index.js';
import {
  AntigravityExecutor,
  buildAntigravityArgs,
  createAntigravityTranslatorState,
  translateAntigravityEvent,
} from '../src/engines/antigravity/index.js';

const mockLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
} as any;

const cleanupDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

afterEach(() => {
  delete process.env.BOTS_CONFIG;
  delete process.env.METABOT_ENGINE;
  while (cleanupDirs.length > 0) {
    fs.rmSync(cleanupDirs.pop()!, { recursive: true, force: true });
  }
});

describe('Antigravity CLI arg builder', () => {
  it('builds default streaming NDJSON args', () => {
    expect(buildAntigravityArgs({})).toEqual([
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--disable-slash-commands',
    ]);
  });

  it('includes conversation resume, model, effort, mode, sandbox, timeout, and extraArgs', () => {
    expect(
      buildAntigravityArgs(
        {
          model: 'gemini-4-neon-high',
          effort: 'high',
          agent: 'reviewer',
          mode: 'auto',
          sandbox: true,
          printTimeout: '10m',
          extraArgs: ['--add-dir', '/tmp/shared'],
        },
        'conv-123',
        undefined,
        'ultra',
      ),
    ).toEqual([
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--disable-slash-commands',
      '--conversation', 'conv-123',
      '--model', 'gemini-4-neon-high',
      '--effort', 'max',
      '--agent', 'reviewer',
      '--mode', 'auto',
      '--sandbox',
      '--print-timeout', '10m',
      '--add-dir', '/tmp/shared',
    ]);
  });

  it('prefers --dangerously-skip-permissions over --mode', () => {
    const args = buildAntigravityArgs({
      mode: 'auto',
      dangerouslySkipPermissions: true,
    });
    expect(args).toContain('--dangerously-skip-permissions');
    expect(args).not.toContain('--mode');
  });
});

describe('Antigravity stream-json translator', () => {
  it('translates init, streaming deltas, deduplicated tools, subagents, and SUCCESS result', () => {
    const state = createAntigravityTranslatorState({ contextWindow: 512_000 });

    const initMsgs = translateAntigravityEvent(
      {
        event: 'init',
        conversation_id: 'conv-abc',
        init: { cwd: '/repo', model: 'gemini-4-neon-high' },
      },
      state,
    );
    expect(initMsgs).toEqual([
      { type: 'system', subtype: 'init', session_id: 'conv-abc' },
    ]);

    const delta1 = translateAntigravityEvent(
      {
        event: 'step_update',
        step_update: {
          conversation_id: 'conv-abc',
          step_index: 1,
          state: 'ACTIVE',
          step_type: 'agent_response',
          text_delta: 'Hello ',
        },
      },
      state,
    );
    expect(delta1).toEqual([
      {
        type: 'stream_event',
        session_id: 'conv-abc',
        event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello ' } },
      },
    ]);

    const toolActive = translateAntigravityEvent(
      {
        event: 'step_update',
        step_update: {
          conversation_id: 'conv-abc',
          step_index: 2,
          state: 'ACTIVE',
          step_type: 'tool',
          tool_name: 'run_command',
          tool_info: { name: 'run_command', parameters: { CommandLine: 'ls' } },
        },
      },
      state,
    );
    expect(toolActive).toHaveLength(1);
    expect(toolActive[0].type).toBe('assistant');

    const toolDone = translateAntigravityEvent(
      {
        event: 'step_update',
        step_update: {
          conversation_id: 'conv-abc',
          step_index: 2,
          state: 'DONE',
          step_type: 'tool',
          tool_name: 'run_command',
          tool_info: { name: 'run_command', parameters: { CommandLine: 'ls' }, output: 'README.md\n' },
        },
      },
      state,
    );
    // tool_use must be deduplicated; only tool_result emitted
    expect(toolDone).toHaveLength(1);
    expect(toolDone[0].type).toBe('user');
    expect((toolDone[0].message?.content?.[0] as any)?.text).toBe('README.md\n');

    const subagentMsgs = translateAntigravityEvent(
      {
        event: 'step_update',
        step_update: {
          conversation_id: 'conv-abc',
          step_index: 3,
          state: 'ACTIVE',
          step_type: 'tool',
          tool_name: 'invoke_subagent',
          subagent_info: {
            subagents: [{ type_name: 'research', role: 'Codebase Researcher' }],
          },
        },
      },
      state,
    );
    expect(subagentMsgs.some((m) => m.message?.content?.[0]?.name === 'Agent')).toBe(true);

    const resultMsgs = translateAntigravityEvent(
      {
        event: 'result',
        result: {
          conversation_id: 'conv-abc',
          status: 'SUCCESS',
          response: 'Hello world',
          duration_seconds: 2.5,
          num_turns: 1,
          usage: { input_tokens: 1000, output_tokens: 200 },
        },
      },
      state,
    );
    expect(resultMsgs).toEqual([
      {
        type: 'result',
        subtype: 'success',
        session_id: 'conv-abc',
        duration_ms: 2500,
        num_turns: 1,
        result: 'Hello world',
        is_error: false,
        errors: undefined,
        modelUsage: {
          'gemini-4-neon-high': {
            inputTokens: 1000,
            outputTokens: 200,
            contextWindow: 512_000,
            costUSD: 0,
          },
        },
      },
    ]);
  });

  it('translates ERROR result payloads', () => {
    const state = createAntigravityTranslatorState({ model: 'gemini-4-carbon-high' });
    const [result] = translateAntigravityEvent(
      {
        event: 'result',
        result: {
          conversation_id: '',
          status: 'ERROR',
          error: 'authentication required',
          duration_seconds: 0.2,
          num_turns: 0,
        },
      },
      state,
    );
    expect(result.subtype).toBe('error_during_execution');
    expect(result.is_error).toBe(true);
    expect(result.errors).toEqual(['authentication required']);
  });
});

describe('AntigravityExecutor and config integration', () => {
  it('streams stdin user payload through mock agy binary and emits SDKMessages', async () => {
    const dir = makeTempDir('metabot-agy-exec-');
    const mockAgy = path.join(dir, 'mock-agy');
    fs.writeFileSync(
      mockAgy,
      `#!/usr/bin/env node
let buf = '';
process.stdin.on('data', (c) => buf += c);
process.stdin.on('end', () => {
  const msg = JSON.parse(buf.trim());
  const args = process.argv.slice(2);
  console.log(JSON.stringify({ event: 'init', conversation_id: 'conv-mock-1', init: { cwd: process.cwd(), model: 'gemini-4-neon-high' } }));
  console.log(JSON.stringify({ event: 'step_update', step_update: { conversation_id: 'conv-mock-1', step_index: 1, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'Echo: ' + msg.message.content } }));
  console.log(JSON.stringify({ event: 'result', result: { conversation_id: 'conv-mock-1', status: 'SUCCESS', response: 'Args=' + args.join(' ') + ' | ' + msg.message.content, duration_seconds: 0.1, num_turns: 1, usage: { input_tokens: 12, output_tokens: 8 } } }));
});
`,
    );
    fs.chmodSync(mockAgy, 0o755);

    const executor = new AntigravityExecutor(
      {
        name: 'agy-bot',
        engine: 'antigravity',
        antigravity: { executable: mockAgy, model: 'gemini-4-neon-high' },
        runtime: {
          defaultWorkingDirectory: dir,
          maxTurns: undefined,
          maxBudgetUsd: undefined,
          outputsBaseDir: dir,
          downloadsDir: dir,
        },
      },
      mockLogger,
    );

    const msgs = [];
    for await (const msg of executor.execute({
      prompt: 'ping',
      cwd: dir,
      sessionId: 'prev-conv',
      abortController: new AbortController(),
    })) {
      msgs.push(msg);
    }

    expect(msgs.some((m) => m.type === 'system' && m.session_id === 'conv-mock-1')).toBe(true);
    const result = msgs.find((m) => m.type === 'result');
    expect(result?.is_error).toBe(false);
    expect(result?.result).toContain('--conversation prev-conv');
    expect(result?.result).toContain('ping');
  });

  it('surfaces non-zero exit failures as error results', async () => {
    const dir = makeTempDir('metabot-agy-fail-');
    const mockAgy = path.join(dir, 'fail-agy');
    fs.writeFileSync(
      mockAgy,
      `#!/usr/bin/env node
console.error('authentication required');
process.exit(1);
`,
    );
    fs.chmodSync(mockAgy, 0o755);

    const executor = new AntigravityExecutor(
      {
        name: 'agy-bot',
        engine: 'antigravity',
        antigravity: { executable: mockAgy },
        runtime: {
          defaultWorkingDirectory: dir,
          maxTurns: undefined,
          maxBudgetUsd: undefined,
          outputsBaseDir: dir,
          downloadsDir: dir,
        },
      },
      mockLogger,
    );

    const msgs = [];
    for await (const msg of executor.execute({
      prompt: 'hi',
      cwd: dir,
      abortController: new AbortController(),
    })) {
      msgs.push(msg);
    }

    const result = msgs.find((m) => m.type === 'result');
    expect(result?.is_error).toBe(true);
    expect(result?.errors?.[0]).toContain('authentication required');
  });

  it('loads antigravity engine from bots.json and creates AntigravityEngine', () => {
    const dir = makeTempDir('metabot-agy-cfg-');
    const botsPath = path.join(dir, 'bots.json');
    fs.writeFileSync(
      botsPath,
      JSON.stringify({
        webBots: [
          {
            name: 'gemini-dev',
            engine: 'antigravity',
            defaultWorkingDirectory: dir,
            antigravity: { model: 'gemini-4-neon-high', effort: 'high' },
          },
        ],
      }),
    );
    process.env.BOTS_CONFIG = botsPath;

    const appConfig = loadAppConfig();
    expect(appConfig.webBots).toHaveLength(1);
    expect(appConfig.webBots[0].engine).toBe('antigravity');
    expect(appConfig.webBots[0].antigravity?.model).toBe('gemini-4-neon-high');

    const engine = createEngine(appConfig.webBots[0], mockLogger);
    expect(engine).toBeInstanceOf(AntigravityEngine);
    expect(engine.name).toBe('antigravity');
  });
});
