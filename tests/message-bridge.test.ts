import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MessageBridge,
  isStaleSessionError,
  normalizePromptForEngine,
  extractSpontaneousSnippet,
  formatSpontaneousCardBody,
} from '../src/bridge/message-bridge.js';
import { feishuConversationId } from '../src/feishu/conversation.js';
import { getReplyMessageId } from '../src/bridge/reply-context.js';
import { CodexCommandController } from '../src/bridge/codex-command-controller.js';
import { DEFAULT_CODEX_GOAL_MAX_ITERATIONS } from '../src/engines/index.js';
import type { BotConfigBase } from '../src/config.js';
import type { CardState } from '../src/types.js';

afterEach(() => {
  vi.useRealTimers();
});

const mockLogger = {
  debug: () => {}, info: () => {}, warn: () => {}, error: () => {},
  child: () => mockLogger,
} as any;

function makeConfig(): BotConfigBase {
  return {
    name: 'test-bot',
    engine: 'codex',
    runtime: {
      defaultWorkingDirectory: '/tmp',
      maxTurns: undefined,
      maxBudgetUsd: undefined,
      outputsBaseDir: '/tmp/metabot-test-outputs',
      downloadsDir: '/tmp/metabot-test-downloads',
    },
  };
}

function makeCodexConfig(): BotConfigBase {
  return {
    ...makeConfig(),
    engine: 'codex',
    codex: {
      model: 'gpt-5.5-codex',
    },
  } as BotConfigBase;
}

function makeSender() {
  const sent: Array<{ chatId: string; state: CardState }> = [];
  const updated: Array<{ messageId: string; state: CardState }> = [];
  const sender = {
    sent,
    updated,
    async sendCard(chatId: string, state: CardState) {
      sent.push({ chatId, state });
      return `msg-${sent.length}`;
    },
    async updateCard(messageId: string, state: CardState) {
      updated.push({ messageId, state });
      return true;
    },
    async sendQuestionCard(chatId: string, state: CardState) {
      sent.push({ chatId, state });
      return `qmsg-${sent.length}`;
    },
    async updateQuestionCard(messageId: string, state: CardState) {
      updated.push({ messageId, state });
      return true;
    },
    async sendTextNotice() {},
    async sendText() {},
    async sendImageFile() { return true; },
    async sendLocalFile() { return true; },
    async downloadImage() { return false; },
    async downloadFile() { return false; },
  };
  return sender;
}

function deferFirstSendCard(sender: ReturnType<typeof makeSender>) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let markEntered!: () => void;
  const entered = new Promise<void>((resolve) => {
    markEntered = resolve;
  });
  const originalSendCard = sender.sendCard.bind(sender);
  let calls = 0;
  sender.sendCard = async (chatId: string, state: CardState) => {
    calls += 1;
    if (calls === 1) {
      markEntered();
      await gate;
    }
    return originalSendCard(chatId, state);
  };
  return { entered, release };
}

describe('isStaleSessionError', () => {
  it('matches the GitHub issue error text', () => {
    expect(
      isStaleSessionError('Error: No conversation found with session ID: d0cfbde2-1357-4da0-acd6-ee36d1da056c'),
    ).toBe(true);
  });

  it('matches other stale session variants', () => {
    expect(isStaleSessionError('invalid session provided')).toBe(true);
    expect(isStaleSessionError('Conversation not found')).toBe(true);
  });

  it('matches Codex stale thread resume errors', () => {
    expect(
      isStaleSessionError('Error: Codex exited with code 1: Error: thread/resume: thread/resume failed: no rollout found for thread id ea0dd6d2-7418-4545-8427-63cc8aed81f2'),
    ).toBe(true);
  });

  it('matches conversation corruption errors (duplicate tool_result)', () => {
    expect(
      isStaleSessionError('API Error: 400 {"type":"error","error":{"type":"invalid_request_error","message":"messages.148.content.1: each tool_use must have a single result. Found multiple `tool_result` blocks with id: toolu_01TPsHXcmpuz5cAY97fM5vXv"}}'),
    ).toBe(true);
    expect(
      isStaleSessionError('each tool_use must have a single result'),
    ).toBe(true);
    expect(
      isStaleSessionError('Found multiple tool_result blocks with id: toolu_abc'),
    ).toBe(true);
  });

  it('does not match unrelated errors', () => {
    expect(isStaleSessionError('Task timed out (24 hour limit)')).toBe(false);
    expect(isStaleSessionError('permission denied')).toBe(false);
    expect(isStaleSessionError(undefined)).toBe(false);
  });
});

describe('normalizePromptForEngine', () => {
  it('converts slash skill invocations to Codex explicit skill syntax', () => {
    expect(normalizePromptForEngine('/metaskill ios app', 'codex')).toBe('$metaskill ios app');
    expect(normalizePromptForEngine('/skill-name', 'codex')).toBe('$skill-name');
  });

  it('leaves Codex bridge-managed slash commands untouched', () => {
    expect(normalizePromptForEngine('/goal ship it', 'codex')).toBe('/goal ship it');
    expect(normalizePromptForEngine('/background run tests', 'codex')).toBe('/background run tests');
    expect(normalizePromptForEngine('/bg run tests', 'codex')).toBe('/bg run tests');
  });

  it('leaves non-Codex and non-skill prompts unchanged', () => {
    expect(normalizePromptForEngine('/metaskill ios app', 'kimi')).toBe('/metaskill ios app');
    expect(normalizePromptForEngine('hello /metaskill', 'codex')).toBe('hello /metaskill');
    expect(normalizePromptForEngine('/bad/path', 'codex')).toBe('/bad/path');
  });
});

describe('MessageBridge bridge controls', () => {
  it('handles Codex /goal in the bridge instead of sending it to Codex', async () => {
    const sender = makeSender() as any;
    const notices: Array<{ title: string; content: string; color?: string }> = [];
    sender.sendTextNotice = async (_chatId: string, title: string, content: string, color?: string) => {
      notices.push({ title, content, color });
    };
    const bridge = new MessageBridge(makeCodexConfig(), mockLogger, sender as any);

    await bridge.handleMessage({
      messageId: 'm1',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: '/goal ship Codex support',
    });

    expect(notices.at(-1)?.title).toContain('Goal Set');
    expect(notices.at(-1)?.content).toContain('ship Codex support');
    expect(bridge.getSessionManager().getSession('chat-1').activeGoal).toBe('ship Codex support');
  });

  it('starts the first Codex goal turn after setting a goal', async () => {
    vi.useFakeTimers();
    const sender = makeSender() as any;
    const notices: Array<{ title: string; content: string; color?: string }> = [];
    sender.sendTextNotice = async (_chatId: string, title: string, content: string, color?: string) => {
      notices.push({ title, content, color });
    };
    const session: any = {
      sessionId: undefined,
      workingDirectory: '/tmp',
      lastUsed: Date.now(),
      cumulativeTokens: 0,
      cumulativeCostUsd: 0,
      cumulativeDurationMs: 0,
    };
    const executeQuery = vi.fn(async () => {});
    const controller = new CodexCommandController({
      config: makeCodexConfig(),
      logger: mockLogger,
      sender,
      sessionManager: {
        getSession: () => session,
        setGoal: (_chatId: string, condition: string | undefined) => {
          session.activeGoal = condition;
          session.goalIterations = condition ? 0 : undefined;
          session.goalMaxIterations = condition ? DEFAULT_CODEX_GOAL_MAX_ITERATIONS : undefined;
        },
      } as any,
      outputsManager: {} as any,
      outputHandler: {} as any,
      audit: {} as any,
      runOneTurn: vi.fn() as any,
      executeQuery,
      hasRunningTask: () => false,
      hasQueuedMessages: () => false,
    });

    const handled = await controller.tryHandleBridgeCommand({
      messageId: 'm1',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: '/goal ship Codex support',
    });
    await vi.advanceTimersByTimeAsync(100);

    expect(handled).toBe(true);
    expect(notices.at(-1)?.content).toContain(`reaches ${DEFAULT_CODEX_GOAL_MAX_ITERATIONS} iterations`);
    expect(executeQuery).toHaveBeenCalledOnce();
    expect(executeQuery.mock.calls[0][0]).toMatchObject({
      chatId: 'chat-1',
      text: 'Start working toward the active goal: ship Codex support',
    });
  });

  it('handles Codex /background list without starting a model turn', async () => {
    const sender = makeSender() as any;
    const notices: Array<{ title: string; content: string; color?: string }> = [];
    sender.sendTextNotice = async (_chatId: string, title: string, content: string, color?: string) => {
      notices.push({ title, content, color });
    };
    const bridge = new MessageBridge(makeCodexConfig(), mockLogger, sender as any);

    await bridge.handleMessage({
      messageId: 'm1',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: '/background list',
    });

    expect(notices.at(-1)?.title).toContain('Background');
    expect(notices.at(-1)?.content).toContain('No Codex background tasks');
    expect(sender.sent).toHaveLength(0);
  });

  it('stops and clears Codex background tasks and their sessions on /reset', async () => {
    const sender = makeSender();
    const bridge = new MessageBridge(makeConfig(), mockLogger, sender as any) as any;
    const finish = vi.fn();
    const abortController = new AbortController();
    const task = {
      id: 'bg-reset',
      chatId: 'chat-1',
      internalChatId: 'chat-1::codex-bg::bg-reset',
      prompt: 'old background work',
      status: 'running',
      startedAt: Date.now(),
      updatedAt: Date.now(),
      abortController,
      executionHandle: { finish },
    };
    bridge.codexCommands.backgroundTasks.set(task.id, task);
    bridge.sessionManager.setSessionId(task.internalChatId, 'old-bg-session', 'codex');

    await bridge.handleMessage({
      messageId: 'reset-1',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: '/reset',
    });

    expect(finish).toHaveBeenCalledOnce();
    expect(abortController.signal.aborted).toBe(true);
    expect(bridge.codexCommands.backgroundTasks.size).toBe(0);
    expect(bridge.sessionManager.getSession(task.internalChatId).sessionId).toBeUndefined();

    const notices: Array<{ title: string; content: string }> = [];
    sender.sendTextNotice = async (_chatId: string, title: string, content: string) => {
      notices.push({ title, content });
    };
    await bridge.handleMessage({
      messageId: 'bg-list-after-reset',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: '/background list',
    });
    expect(notices.at(-1)?.content).toContain('No Codex background tasks');
    bridge.destroy();
  });

  it('treats a bare reset message as /reset instead of queueing it', async () => {
    const sender = makeSender();
    const bridge = new MessageBridge(makeConfig(), mockLogger, sender as any) as any;
    const handledTexts: string[] = [];
    bridge.commandHandler = {
      handle: async (msg: { text: string }) => {
        handledTexts.push(msg.text);
        return true;
      },
    };
    const finish = vi.fn();
    bridge.codexCommands.backgroundTasks.set('bg-bare-reset', {
      id: 'bg-bare-reset',
      chatId: 'chat-1',
      internalChatId: 'chat-1::codex-bg::bg-bare-reset',
      prompt: 'old background work',
      status: 'running',
      startedAt: Date.now(),
      updatedAt: Date.now(),
      abortController: new AbortController(),
      executionHandle: { finish },
    });

    await bridge.handleMessage({
      messageId: 'm1',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: 'reset',
    });

    expect(handledTexts).toEqual(['/reset']);
    expect(finish).toHaveBeenCalledOnce();
    expect(bridge.codexCommands.backgroundTasks.size).toBe(0);
  });

  it.each(['group', 'p2p'])('queues a follow-up in a %s thread while the first task is still starting', async (chatType) => {
    const storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-session-'));
    const prevStoreDir = process.env.SESSION_STORE_DIR;
    process.env.SESSION_STORE_DIR = storeDir;
    let releaseInitialCard!: () => void;
    const initialCardGate = new Promise<void>((resolve) => {
      releaseInitialCard = resolve;
    });
    let releaseFirstStream!: () => void;
    const firstStreamGate = new Promise<void>((resolve) => {
      releaseFirstStream = resolve;
    });

    const sender = makeSender();
    const originalSendCard = sender.sendCard.bind(sender);
    let sendCardCalls = 0;
    const replyTargets: Array<string | undefined> = [];
    sender.sendCard = async (chatId: string, state: CardState) => {
      sendCardCalls += 1;
      if (sendCardCalls === 1) await initialCardGate;
      replyTargets.push(getReplyMessageId(chatId));
      return originalSendCard(chatId, state);
    };
    const notices: Array<{ title: string; content: string }> = [];
    sender.sendTextNotice = async (_chatId: string, title: string, content: string) => {
      notices.push({ title, content });
    };

    const bridge = new MessageBridge(makeConfig(), mockLogger, sender as any) as any;
    let turnCount = 0;
    bridge.runOneTurn = vi.fn(async () => {
      turnCount += 1;
      const currentTurn = turnCount;
      return {
        stream: (async function* () {
          if (currentTurn === 1) await firstStreamGate;
          yield {
            type: 'result',
            subtype: 'success',
            result: currentTurn === 1 ? 'first done' : 'second done',
          };
        })(),
        finish: vi.fn(),
        resolveQuestion: vi.fn(),
      };
    });

    const first = bridge.handleMessage({
      messageId: 'm1',
      chatId: 'chat-1',
      chatType,
      threadId: 'thread-first',
      userId: 'u1',
      text: 'first',
    });

    await bridge.handleMessage({
      messageId: 'm2',
      chatId: 'chat-1',
      chatType,
      threadId: 'thread-second',
      userId: 'u1',
      text: 'second',
    });

    expect(bridge.runOneTurn).not.toHaveBeenCalled();
    expect(bridge.messageQueues.get('chat-1')).toMatchObject([{ text: 'second' }]);
    expect(notices.at(-1)?.title).toBe('📋 Queued');

    releaseInitialCard();
    await vi.waitFor(() => expect(bridge.runOneTurn).toHaveBeenCalledTimes(1));
    expect(bridge.messageQueues.get('chat-1')).toMatchObject([{ text: 'second' }]);

    releaseFirstStream();
    await first;
    await vi.waitFor(() => expect(bridge.runOneTurn).toHaveBeenCalledTimes(2));

    expect(bridge.runOneTurn.mock.calls.map((call: any[]) => call[2].prompt)).toEqual(['first', 'second']);
    expect(bridge.messageQueues.has('chat-1')).toBe(false);
    expect(replyTargets).toEqual(['m1', 'm2']);
    bridge.destroy();
    if (prevStoreDir === undefined) delete process.env.SESSION_STORE_DIR;
    else process.env.SESSION_STORE_DIR = prevStoreDir;
    fs.rmSync(storeDir, { recursive: true, force: true });
  });

  it('cancels a deferred task start when /stop arrives before engine execution', async () => {
    const sender = makeSender();
    const notices: Array<{ title: string; content: string }> = [];
    sender.sendTextNotice = async (_chatId: string, title: string, content: string) => {
      notices.push({ title, content });
    };
    const { entered, release } = deferFirstSendCard(sender);
    const bridge = new MessageBridge(makeConfig(), mockLogger, sender as any) as any;
    bridge.runOneTurn = vi.fn();

    const first = bridge.handleMessage({
      messageId: 'm1',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: 'first',
    });
    await entered;

    await bridge.handleMessage({
      messageId: 'm-status',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: '/status',
    });
    expect(notices.at(-1)?.content).toContain('**Running:** Yes');

    await bridge.handleMessage({
      messageId: 'm-stop',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: '/stop',
    });
    release();
    await first;

    expect(notices.at(-1)?.title).toContain('Stopped');
    expect(bridge.runOneTurn).not.toHaveBeenCalled();
    expect(sender.updated.at(-1)?.state).toMatchObject({
      status: 'error',
      errorMessage: 'Task was cancelled',
    });
    expect(bridge.isBusy('chat-1')).toBe(false);
    bridge.destroy();
  });

  it('cancels a deferred task start when /reset arrives before engine execution', async () => {
    const sender = makeSender();
    const notices: Array<{ title: string; content: string }> = [];
    sender.sendTextNotice = async (_chatId: string, title: string, content: string) => {
      notices.push({ title, content });
    };
    const { entered, release } = deferFirstSendCard(sender);
    const bridge = new MessageBridge(makeConfig(), mockLogger, sender as any) as any;
    bridge.runOneTurn = vi.fn();

    const first = bridge.handleMessage({
      messageId: 'm1',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: 'first',
    });
    await entered;

    await bridge.handleMessage({
      messageId: 'm-reset',
      chatId: 'chat-1',
      chatType: 'private',
      userId: 'u1',
      text: '/reset',
    });
    release();
    await first;

    expect(notices.at(-1)?.title).toContain('Session Reset');
    expect(bridge.runOneTurn).not.toHaveBeenCalled();
    expect(sender.updated.at(-1)?.state).toMatchObject({
      status: 'error',
      errorMessage: 'Task was cancelled',
    });
    expect(bridge.getSessionManager().getSession('chat-1').sessionId).toBeUndefined();
    expect(bridge.isBusy('chat-1')).toBe(false);
    bridge.destroy();
  });

  it('does not let an old API task cleanup delete a newer task owner', async () => {
    const sender = makeSender();
    const bridge = new MessageBridge(makeConfig(), mockLogger, sender as any) as any;
    const releases: Array<() => void> = [];
    bridge.runOneTurn = vi.fn(async () => {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      releases.push(release);
      return {
        stream: (async function* () {
          await gate;
          yield { type: 'result', subtype: 'success', result: 'done' };
        })(),
        finish: vi.fn(),
        resolveQuestion: vi.fn(),
      };
    });

    const first = bridge.executeApiTask({ prompt: 'first', chatId: 'chat-1' });
    await vi.waitFor(() => expect(bridge.runOneTurn).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(bridge.runningTasks.has('chat-1')).toBe(true));
    expect(bridge.stopChatTask('chat-1')).toBe(true);

    const second = bridge.executeApiTask({ prompt: 'second', chatId: 'chat-1' });
    await vi.waitFor(() => expect(bridge.runOneTurn).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(bridge.runningTasks.has('chat-1')).toBe(true));

    releases[0]();
    await first;
    expect(bridge.isBusy('chat-1')).toBe(true);

    releases[1]();
    await second;
    expect(bridge.isBusy('chat-1')).toBe(false);
    bridge.destroy();
  });
});

describe('MessageBridge chatId cleanup (memory leak guard)', () => {
  it('suppresses transport cards for virtual API rooms even when sendCards is requested', async () => {
    const sender = makeSender();
    const bridge = new MessageBridge(makeCodexConfig(), mockLogger, sender as any) as any;
    bridge.runOneTurn = vi.fn(async () => ({
      stream: (async function* () { yield { type: 'result', subtype: 'success', result: 'done', is_error: false }; })(),
      finish() {}, sendAnswer() {}, resolveQuestion() {},
    }));
    try {
      const result = await bridge.executeApiTask({ prompt: 'virtual task', chatId: 'team:public:worker', sendCards: true });
      expect(result.success).toBe(true);
      expect(sender.sent).toHaveLength(0);
    } finally {
      bridge.destroy();
    }
  });

  it('requires explicit user authorization before invoking /auto', async () => {
    const previous = process.env.METABOT_AUTO_ALLOWED_USER_IDS;
    const sender = makeSender();
    sender.sendTextNotice = vi.fn(async () => {});
    const bridge = new MessageBridge(makeConfig(), mockLogger, sender as any) as any;
    const activate = vi.spyOn(bridge.shadowMode, 'command').mockResolvedValue(undefined);
    try {
      delete process.env.METABOT_AUTO_ALLOWED_USER_IDS;
      await bridge.handleMessage({ chatId: 'oc_auto', userId: 'unapproved', text: '/auto work', messageId: 'm-auto' });
      expect(activate).not.toHaveBeenCalled();
      expect(sender.sendTextNotice).toHaveBeenCalledWith('oc_auto', 'Shadow Mode unavailable', expect.stringContaining('METABOT_AUTO_ALLOWED_USER_IDS'), 'orange');
    } finally {
      if (previous === undefined) delete process.env.METABOT_AUTO_ALLOWED_USER_IDS;
      else process.env.METABOT_AUTO_ALLOWED_USER_IDS = previous;
      bridge.destroy();
    }
  });

  it('never claims a notification was steered when its turn ended during submission', async () => {
    const bridge = new MessageBridge(makeCodexConfig(), mockLogger, makeSender() as any) as any;
    bridge.isChatBusy = vi.fn(() => true);
    const steer = vi.fn(async () => 'no-active-turn');
    bridge.executorForEngine = vi.fn(() => ({ canSteer: () => true, steer }));
    expect(await bridge.steerAgentNotification('oc_notice', 'notice')).toBe(false);
    expect(steer).toHaveBeenCalledWith('oc_notice', 'notice');
    bridge.destroy();
  });

  it('destroy() clears message queues', () => {
    const sender = makeSender();
    const bridge = new MessageBridge(makeConfig(), mockLogger, sender as any) as any;
    bridge.messageQueues.set('chat-1', []);
    bridge.destroy();
    expect(bridge.messageQueues.size).toBe(0);
  });
});

/**
 * Spontaneous-card helpers — extracted so the snippet generator and card
 * title are unit-testable without booting a real MessageBridge.
 *
 * The history these tests guard against: an earlier version included a
 * `msg.type === 'result'` branch in the snippet generator, which produced
 * a `🤖 ...` snippet on top of the assistant text snippet for the same
 * underlying agent reply — flooding the card with duplicates. And the
 * card title used to say "Background activity from your agent team /
 * long-running task", which made users think the agent was *still*
 * running when in fact the card is emitted at the END of a quiet burst.
 */
describe('extractSpontaneousSnippet', () => {
  it('returns assistant text as snippet', () => {
    const msg = {
      type: 'assistant',
      message: { content: [{ type: 'text', text: '  Weather is sunny  ' }] },
    };
    expect(extractSpontaneousSnippet(msg)).toBe('Weather is sunny');
  });

  // Tool-use blocks used to render as `🔧 <ToolName>` lines in the
  // spontaneous card. That's the exact intermediate noise we hid from the
  // main card in PR #268 — surfacing it between turns would just put it
  // right back. extractSpontaneousSnippet now drops tool_use blocks
  // entirely; only text snippets (the agent's actual conclusion) survive.
  it('returns null for tool_use-only assistant messages (intermediate noise dropped)', () => {
    const msg = {
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Bash' }] },
    };
    expect(extractSpontaneousSnippet(msg)).toBeNull();
  });

  it('returns text and ignores adjacent tool_use blocks', () => {
    const msg = {
      type: 'assistant',
      message: { content: [
        { type: 'text', text: 'hello' },
        { type: 'tool_use', name: 'Bash' },
      ] },
    };
    expect(extractSpontaneousSnippet(msg)).toBe('hello');
  });

  it('returns null when only tool_use blocks are present (text-less burst)', () => {
    const msg = {
      type: 'assistant',
      message: { content: [
        { type: 'tool_use', name: 'Read' },
        { type: 'tool_use', name: 'Bash' },
      ] },
    };
    expect(extractSpontaneousSnippet(msg)).toBeNull();
  });

  it('truncates very long text at the snippet cap with an ellipsis marker', () => {
    // The cap is 4000 (raised from 400, which cut off ordinary multi-paragraph
    // replies mid-sentence — see "经常显示不全" bug). Snippets above the cap
    // are still tagged with an ellipsis so the reader knows truncation happened.
    const long = 'x'.repeat(8000);
    const out = extractSpontaneousSnippet({
      type: 'assistant',
      message: { content: [{ type: 'text', text: long }] },
    });
    expect(out).toHaveLength(4001); // 4000 + the trailing ellipsis char
    expect(out!.endsWith('…')).toBe(true);
  });

  it('does not touch text shorter than the snippet cap (no ellipsis appended)', () => {
    const ordinary = 'A two-paragraph reply.\n\nWith another paragraph that is well under 4 KB.';
    const out = extractSpontaneousSnippet({
      type: 'assistant',
      message: { content: [{ type: 'text', text: ordinary }] },
    });
    expect(out).toBe(ordinary);
    expect(out!.endsWith('…')).toBe(false);
  });

  // Regression for Bug B (duplicate snippets): result-type messages MUST be
  // ignored. SDK's `result.result` is a verbatim echo of the last assistant
  // text block — including it produced two snippets for the same content.
  it('returns null for result-type messages (regression: no duplicate result snippet)', () => {
    expect(extractSpontaneousSnippet({ type: 'result', result: 'Weather is sunny' })).toBeNull();
    expect(extractSpontaneousSnippet({ type: 'result', result: 'anything' })).toBeNull();
  });

  it('returns null for user/system/other message types', () => {
    expect(extractSpontaneousSnippet({ type: 'user', message: { content: [] } })).toBeNull();
    expect(extractSpontaneousSnippet({ type: 'system' })).toBeNull();
    expect(extractSpontaneousSnippet(null)).toBeNull();
    expect(extractSpontaneousSnippet({})).toBeNull();
  });

  it('returns null for assistant messages with no usable text content', () => {
    const msg = {
      type: 'assistant',
      message: { content: [{ type: 'thinking', text: 'silent' }, { type: 'image' }] },
    };
    expect(extractSpontaneousSnippet(msg)).toBeNull();
  });

  it('skips empty text blocks', () => {
    const msg = {
      type: 'assistant',
      message: { content: [{ type: 'text', text: '   ' }] },
    };
    expect(extractSpontaneousSnippet(msg)).toBeNull();
  });
});

describe('formatSpontaneousCardBody', () => {
  // The card body renders ALL snippets (chronological), separated by a
  // horizontal rule. Earlier behavior was "show only the latest + a
  // (N coalesced) footer" — that turned out to drop most of the useful
  // content (the "经常显示不全" bug) because teammate pings, /loop
  // iterations, and cron tasks each emit their own snippet and the user
  // needs to see all of them. Total length is capped at
  // SPONTANEOUS_BODY_MAX_CHARS; overflow drops the oldest snippets and
  // prepends a one-line summary of how many were omitted.
  //
  // The body never carries a header caption when nothing was dropped —
  // the card itself is sent with the `agent_activity` status, which
  // renders a blue "Agent activity" title at the top. Don't re-add a
  // body header without confirming the card-status signal is no longer
  // sufficient.
  it('renders the single snippet verbatim with no header caption', () => {
    const body = formatSpontaneousCardBody(['Weather is sunny']);
    expect(body).toBe('Weather is sunny');
  });

  it('renders ALL snippets chronologically with a horizontal-rule separator', () => {
    const body = formatSpontaneousCardBody([
      'Looking at the PR comments…',
      'Found 3 things to address.',
      'Pushed commit abc1234 to the branch.',
    ]);
    // All three must appear, in order.
    const idxA = body.indexOf('Looking at the PR comments');
    const idxB = body.indexOf('Found 3 things to address');
    const idxC = body.indexOf('Pushed commit abc1234');
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThan(idxA);
    expect(idxC).toBeGreaterThan(idxB);
    // Snippets are separated by `---` rules (two between three snippets).
    expect((body.match(/^---$/gm) ?? []).length).toBe(2);
    // No body-level "between turns" / "long-running" caption, and no
    // "N events coalesced; showing latest" footer (that's the old behavior).
    expect(body).not.toMatch(/coalesced/i);
    expect(body).not.toMatch(/between turns/i);
    expect(body).not.toMatch(/long-running/i);
    expect(body).not.toMatch(/showing latest/i);
  });

  it('drops the oldest snippets and prepends an "omitted" notice when total exceeds the body budget', () => {
    // Each snippet ~3500 chars; 5 of them = ~17500 chars total → over the
    // 12000 budget. We should keep the most recent N that fit, drop the rest.
    const big = (label: string) => label + ' ' + 'x'.repeat(3500);
    const snippets = ['old1', 'old2', 'old3', 'old4', 'newest'].map(big);
    const body = formatSpontaneousCardBody(snippets);
    // newest MUST be present (most relevant).
    expect(body).toContain('newest');
    // At least the oldest one MUST be omitted, with an "omitted" notice.
    expect(body).toMatch(/^_\(\d+ earlier events? omitted; \d+ shown\)_/);
    expect(body).not.toContain('old1');
  });

  it('returns an empty string when the snippets array is empty', () => {
    expect(formatSpontaneousCardBody([])).toBe('');
  });
});

/**
 * Burst-source classifier — distinguishes SDK-initiated continuation turns
 * (the agent waking up to summarise a `run_in_background` Bash return) from
 * everything else that arrives between user turns (teammate pings, /goal
 * Stop-hook user messages, system status events).
 *
 * The classification matters for UX:
 *   - continuation → render as a fresh streaming card (looks like a user
 *     turn) so the user reads the burst as "the agent continued its work"
 *   - spontaneous  → coalesce into the "Agent activity between turns" card
 *     so multiple ambient pings don't spam the chat
 *
 * The signal we key on is the SDK's `origin.kind === 'task-notification'`
 * field on the FIRST message of a between-turn burst. Don't relax the
 * classifier to also fire on assistant text alone — both buckets see
 * assistant messages after the burst opens; only the OPENING message
 * carries the origin marker.
 */
describe('Feishu topic session isolation', () => {
  it.each(['group', 'p2p'])('isolates %s sessions, concurrent tasks, reset and initial context', async (chatType) => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'topic-session-'));
    vi.stubEnv('SESSION_STORE_DIR', directory);
    const sender = makeSender();
    const origin = vi.fn(async (id: string) => id === a ? 'User: root question\nAssistant: root answer' : undefined);
    const bridge = new MessageBridge({ ...makeConfig(), name: `isolation-${chatType}` }, mockLogger, { ...sender, getThreadContext: origin }) as any;
    const incoming = (root: string | undefined, text: string, userId = 'u1') => {
      const msg = { chatId: `chat-isolation-${chatType}`, messageId: 'incoming-' + text, chatType, userId, text, rootMessageId: root };
      return { ...msg, chatId: feishuConversationId(msg) };
    };
    const a = incoming('root-a', 'first').chatId;
    const b = incoming('root-b', 'first').chatId;
    const main = incoming(undefined, 'first').chatId;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    bridge.runOneTurn = vi.fn(async (id: string, _engine: string, opts: { prompt: string }) => ({
      stream: (async function* () {
        if (id === a && opts.prompt.endsWith('first')) await gate;
        yield { type: 'result', subtype: 'success', session_id: `session-${id}`, result: 'done' };
      })(),
      finish: vi.fn(), resolveQuestion: vi.fn(),
    }));
    try {
      const first = bridge.handleMessage(incoming('root-a', 'first'));
      await vi.waitFor(() => expect(bridge.runOneTurn).toHaveBeenCalledTimes(1));
      await bridge.handleMessage(incoming('root-a', 'follow-up', 'u2'));
      expect(bridge.messageQueues.get(a)).toHaveLength(1);
      await bridge.handleMessage(incoming('root-b', 'other-topic'));
      await bridge.handleMessage(incoming(undefined, 'main-chat'));
      expect(bridge.runOneTurn.mock.calls.map((call: unknown[]) => call[0])).toEqual([a, b, main]);
      await bridge.handleMessage(incoming('root-b', '/stop'));
      expect(bridge.isChatBusy(a)).toBe(true);
      expect(bridge.messageQueues.get(a)).toHaveLength(1);
      release();
      await first;
      await vi.waitFor(() => expect(bridge.runOneTurn).toHaveBeenCalledTimes(4));
      await vi.waitFor(() => expect(bridge.isChatBusy(a)).toBe(false));
      const prompts = bridge.runOneTurn.mock.calls.map((call: any[]) => call[2].prompt);
      expect(prompts[0]).toContain('root answer');
      expect(prompts.slice(1).join('\n')).not.toContain('root answer');
      expect(bridge.getSessionManager().getSession(a).sessionId).toBe(`session-${a}`);
      expect(bridge.getSessionManager().getSession(b).sessionId).toBe(`session-${b}`);
      expect(bridge.getSessionManager().getSession(main).sessionId).toBe(`session-${main}`);
      await bridge.handleMessage(incoming('root-a', '/reset'));
      expect(bridge.getSessionManager().getSession(a).sessionId).toBeUndefined();
      expect(bridge.getSessionManager().getSession(b).sessionId).toBe(`session-${b}`);
      expect(bridge.getSessionManager().getSession(main).sessionId).toBe(`session-${main}`);
      await bridge.handleMessage(incoming('root-a', 'after-reset'));
      expect(bridge.runOneTurn.mock.calls.at(-1)[2].prompt).not.toContain('root answer');
      expect(origin.mock.calls.filter(([id]) => id === a)).toHaveLength(1);
    } finally { release(); bridge.destroy(); vi.unstubAllEnvs(); fs.rmSync(directory, { recursive: true, force: true }); }
  });
});

describe('Codex mid-turn steering commands', () => {
  function controls() {
    const sender = makeSender();
    const notice = vi.spyOn(sender, 'sendTextNotice');
    const config = { ...makeCodexConfig(), codex: { transport: 'app-server' as const } };
    const bridge = new MessageBridge(config, mockLogger, sender as any) as any;
    const start = vi.spyOn(bridge, 'startQuery').mockResolvedValue(undefined);
    const executor = {
      canSteer: vi.fn(() => true),
      steer: vi.fn(async () => 'steered'),

    };
    vi.spyOn(bridge, 'executorForEngine').mockReturnValue(executor);
    const message = (text: string) => ({ text, chatId: 'controls-chat', chatType: 'private', messageId: 'control-msg', userId: 'u' });
    return { bridge, start, notice, executor, message };
  }

  it('routes append and steer directly to the active executor without starting or queueing a turn', async () => {
    const ctx = controls();
    vi.spyOn(ctx.bridge, 'isChatBusy').mockReturnValue(true);
    await ctx.bridge.handleMessage(ctx.message('/append change direction'));
    await ctx.bridge.handleMessage(ctx.message('/steer another detail'));
    expect(ctx.executor.steer.mock.calls).toEqual([['controls-chat', 'change direction'], ['controls-chat', 'another detail']]);
    expect(ctx.start).not.toHaveBeenCalled();
    expect(ctx.bridge.messageQueues.size).toBe(0);
    expect(ctx.notice).toHaveBeenLastCalledWith('controls-chat', '已提交插话', expect.any(String), 'green');
  });

  it('does not turn an idle append into a new task', async () => {
    const ctx = controls();
    await ctx.bridge.handleMessage(ctx.message('/append detail'));
    expect(ctx.executor.steer).not.toHaveBeenCalled();
    expect(ctx.start).not.toHaveBeenCalled();
    expect(ctx.notice).toHaveBeenLastCalledWith('controls-chat', '当前没有可插话的任务', expect.any(String), 'orange');
  });

  it('keeps ordinary messages queued while a task is running', async () => {
    const ctx = controls();
    vi.spyOn(ctx.bridge, 'isChatBusy').mockReturnValue(true);
    await ctx.bridge.handleMessage(ctx.message('ordinary follow-up'));
    expect(ctx.executor.steer).not.toHaveBeenCalled();
    expect(ctx.bridge.messageQueues.get('controls-chat')).toHaveLength(1);
    expect(ctx.start).not.toHaveBeenCalled();
  });
});

describe('Codex manual compaction commands', () => {
  function controls() {
    const sender = makeSender();
    const notice = vi.spyOn(sender, 'sendTextNotice');
    const config = makeCodexConfig();
    const bridge = new MessageBridge(config, mockLogger, sender as any) as any;
    const start = vi.spyOn(bridge, 'startQuery').mockResolvedValue(undefined);
    const executor = {
      canSteer: vi.fn(() => true),
      steer: vi.fn(async () => 'steered'),
      compact: vi.fn(() => ({
        stream: (async function* () { yield { type: 'result', is_error: false }; })(),
        finish: vi.fn(),
      })),
    };
    vi.spyOn(bridge, 'executorForEngine').mockReturnValue(executor);
    const message = (text: string) => ({ text, chatId: 'controls-chat', chatType: 'private', messageId: 'control-msg', userId: 'u' });
    return { bridge, start, notice, executor, message };
  }

  it('refuses compaction while a task runs', async () => {
    const ctx = controls();
    ctx.bridge.sessionManager.setSessionId('controls-chat', 'existing-session', 'codex');
    vi.spyOn(ctx.bridge, 'isChatBusy').mockReturnValue(true);
    await ctx.bridge.handleMessage(ctx.message('/compact'));
    expect(ctx.executor.compact).not.toHaveBeenCalled();
    expect(ctx.notice).toHaveBeenLastCalledWith('controls-chat', '任务正在运行', expect.any(String), 'orange');
  });

  it('compacts the existing session without changing its goal or starting a query', async () => {
    const ctx = controls();
    ctx.bridge.sessionManager.setSessionId('controls-chat', 'existing-session', 'codex');
    ctx.bridge.sessionManager.setGoal('controls-chat', 'keep this goal');
    await ctx.bridge.handleMessage(ctx.message('/compact'));
    expect(ctx.executor.compact).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'existing-session', prompt: '' }));
    expect(ctx.bridge.sessionManager.getSession('controls-chat')).toMatchObject({ sessionId: 'existing-session', activeGoal: 'keep this goal' });
    expect(ctx.bridge.isChatBusy('controls-chat')).toBe(false);
    expect(ctx.start).not.toHaveBeenCalled();
    expect(ctx.notice).toHaveBeenLastCalledWith('controls-chat', '上下文压缩完成', expect.any(String), 'green');
  });

  it('reports failed compaction without resetting the original session', async () => {
    const ctx = controls();
    ctx.bridge.sessionManager.setSessionId('controls-chat', 'existing-session', 'codex');
    ctx.executor.compact.mockReturnValue({
      stream: (async function* () { yield { type: 'result', is_error: true, errors: ['test failure'] }; })(),
      finish: vi.fn(),
    });
    await ctx.bridge.handleMessage(ctx.message('/compact'));
    expect(ctx.bridge.sessionManager.getSession('controls-chat').sessionId).toBe('existing-session');
    expect(ctx.notice).toHaveBeenLastCalledWith('controls-chat', '压缩失败', 'test failure', 'red');
    expect(ctx.bridge.isChatBusy('controls-chat')).toBe(false);
  });

  it('queues ordinary messages during compaction and starts them only after completion', async () => {
    const ctx = controls();
    ctx.bridge.sessionManager.setSessionId('controls-chat', 'existing-session', 'codex');
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    ctx.executor.compact.mockImplementation(() => ({
      stream: (async function* () { await gate; yield { type: 'result', is_error: false }; })(),
      finish: vi.fn(),
    }));
    const compaction = ctx.bridge.handleMessage(ctx.message('/compact'));
    await vi.waitFor(() => expect(ctx.executor.compact).toHaveBeenCalled());
    const signal = (ctx.executor.compact.mock.calls[0] as any)[0].abortController.signal;
    await ctx.bridge.handleMessage(ctx.message('queued follow-up'));
    expect(ctx.bridge.messageQueues.get('controls-chat')).toHaveLength(1);
    expect(signal.aborted).toBe(false);
    expect(ctx.start).not.toHaveBeenCalled();
    release();
    await compaction;
    expect(ctx.start).toHaveBeenCalledWith(expect.objectContaining({ text: 'queued follow-up' }));
    expect(ctx.bridge.messageQueues.has('controls-chat')).toBe(false);
  });

  it.each(['/stop', '/reset'])('%s cancels compaction and clears queued messages', async (command) => {
    const ctx = controls();
    ctx.bridge.sessionManager.setSessionId('controls-chat', 'existing-session', 'codex');
    let signal: AbortSignal;
    ctx.executor.compact.mockImplementation((options: any) => {
      signal = options.abortController.signal;
      const gate = new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
      return {
        stream: (async function* () { await gate; yield { type: 'result', is_error: true }; })(),
        finish: vi.fn(),
      };
    });
    const compaction = ctx.bridge.handleMessage(ctx.message('/compact'));
    await vi.waitFor(() => expect(ctx.executor.compact).toHaveBeenCalled());
    await ctx.bridge.handleMessage(ctx.message('queued follow-up'));
    await ctx.bridge.handleMessage(ctx.message(command));
    await compaction;
    expect(signal!.aborted).toBe(true);
    expect(ctx.start).not.toHaveBeenCalled();
    expect(ctx.bridge.messageQueues.has('controls-chat')).toBe(false);
    expect(ctx.bridge.sessionManager.getSession('controls-chat').sessionId).toBe(command === '/reset' ? undefined : 'existing-session');
  });
});
