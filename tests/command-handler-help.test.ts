import { describe, it, expect } from 'vitest';
import { CommandHandler } from '../src/bridge/command-handler.js';
import type { IncomingMessage } from '../src/types.js';

/**
 * /help is the single user-discoverable entry point for "what can this bot
 * do?". When new top-level commands ship — including /goal and /background —
 * /help must mention them or users have no way to find them short of reading the source.
 *
 * Test guards against the recurring regression: a major feature ships but
 * is invisible because /help wasn't updated. Treat a missing entry here
 * as a release blocker, not a doc oversight.
 */

interface RecordedNotice {
  chatId: string;
  title:  string;
  content: string;
  color?: string;
}

function buildHandler() {
  const notices: RecordedNotice[] = [];
  const session = {
    sessionId: undefined,
    workingDirectory: '/tmp',
    lastUsed: Date.now(),
    cumulativeTokens: 0,
    cumulativeCostUsd: 0,
    cumulativeDurationMs: 0,
  };
  const sender = {
    sendCard:        async () => undefined,
    updateCard:      async () => true,
    sendTextNotice:  async (chatId: string, title: string, content: string, color?: string) => {
      notices.push({ chatId, title, content, color });
    },
    sendText:        async () => {},
    sendImageFile:   async () => true,
    sendLocalFile:   async () => true,
    downloadImage:   async () => true,
    downloadFile:    async () => true,
  };
  const audit = { log: () => {} } as any;
  const handler = new CommandHandler(
    {
      name: 'test-bot',
      engine: 'codex',
      codex: { model: 'gpt-6.1-sol' },
    } as any,
    { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as any,
    sender as any,
    {
      getSession: () => session,
      setSessionEngine: () => {},
      setSessionModel: (_chatId: string, model: string | undefined) => { session.model = model; },
    } as any,
    {} as any, // memoryClient — not touched
    audit,
    () => undefined, // getRunningTask
    () => {},        // stopTask
    () => 0,         // clearQueue — /help doesn't touch the queue
    async () => {},  // releaseExecutor
    () => [],        // listSessions
    async () => {},  // applyResume
  );
  return { handler, notices };
}

function helpMessage(): IncomingMessage {
  return {
    messageId:  'm1',
    chatId:     'c1',
    chatType:   'p2p',
    userId:     'u1',
    text:       '/help',
    timestamp:  Date.now(),
    isBotMentioned: true,
  } as IncomingMessage;
}

describe('CommandHandler /help', () => {
  it('returns true and sends a notice on /help', async () => {
    const { handler, notices } = buildHandler();
    const handled = await handler.handle(helpMessage());
    expect(handled).toBe(true);
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toContain('Help');
  });

  it('lists every bot-side command users can run', async () => {
    const { handler, notices } = buildHandler();
    await handler.handle(helpMessage());
    const body = notices[0].content;
    for (const cmd of ['/reset', '/new', '/stop', '/status', '/model', '/resume', '/memory', '/sync', '/help', '/?']) {
      expect(body, `help body missing ${cmd}`).toContain(cmd);
    }
  });

  it('/? is an alias for /help', async () => {
    const { handler, notices } = buildHandler();
    const handled = await handler.handle({ ...helpMessage(), text: '/?' });

    expect(handled).toBe(true);
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toContain('Help');
  });

  // Regression — /goal and /background are user-visible commands.
  it('mentions /goal and /background (regression)', async () => {
    const { handler, notices } = buildHandler();
    await handler.handle(helpMessage());
    const body = notices[0].content;
    expect(body, '/goal must appear in /help').toContain('/goal');
    expect(body, '/background must appear in /help').toContain('/background');
  });

  it('returns false for non-slash messages so they reach the agent', async () => {
    const { handler } = buildHandler();
    const handled = await handler.handle({ ...helpMessage(), text: 'hello' });
    expect(handled).toBe(false);
  });

  it('lists Codex models and engines without Claude', async () => {
    const { handler, notices } = buildHandler();
    await handler.handle({ ...helpMessage(), text: '/model list' });
    const body = notices[0].content;
    expect(body).toContain('codex');
    expect(body).toContain('kimi');
    expect(body.toLowerCase()).not.toContain('claude');
  });
});
