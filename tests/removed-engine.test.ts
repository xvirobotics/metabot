import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadAppConfig } from '../src/config.js';
import { SessionManager } from '../src/engines/session-manager.js';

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
  delete process.env.METABOT_DEFAULT_WORKING_DIRECTORY;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.SESSION_STORE_DIR;
  while (cleanupDirs.length > 0) {
    fs.rmSync(cleanupDirs.pop()!, { recursive: true, force: true });
  }
});

describe('removed claude engine guards', () => {
  it('rejects bots.json entries specifying removed engine "claude"', () => {
    const dir = makeTempDir('metabot-config-claude-');
    const botsPath = path.join(dir, 'bots.json');
    fs.writeFileSync(
      botsPath,
      JSON.stringify({
        webBots: [
          {
            name: 'legacy-claude-bot',
            engine: 'claude',
            defaultWorkingDirectory: dir,
          },
        ],
      }),
    );
    process.env.BOTS_CONFIG = botsPath;

    expect(() => loadAppConfig()).toThrow(/removed engine "claude"/i);
  });

  it('rejects METABOT_ENGINE=claude in single-bot mode', () => {
    const dir = makeTempDir('metabot-env-claude-');
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    process.env.METABOT_DEFAULT_WORKING_DIRECTORY = dir;
    process.env.METABOT_ENGINE = 'claude';

    expect(() => loadAppConfig()).toThrow(/METABOT_ENGINE="claude" is no longer supported/i);
  });

  it('sanitizes persisted sessions with legacy claude engine metadata on load', () => {
    const dir = makeTempDir('metabot-session-legacy-');
    process.env.SESSION_STORE_DIR = dir;
    const persistPath = path.join(dir, 'sessions-legacy-bot.json');
    fs.writeFileSync(
      persistPath,
      JSON.stringify({
        'chat-legacy': {
          sessionId: 'old-claude-session',
          sessionIdEngine: 'claude',
          workingDirectory: dir,
          lastUsed: Date.now(),
          model: 'claude-opus-4-8',
          modelEngine: 'claude',
          engine: 'claude',
        },
        'chat-codex': {
          sessionId: 'codex-session-1',
          sessionIdEngine: 'codex',
          workingDirectory: dir,
          lastUsed: Date.now(),
          model: 'gpt-6.1-sol',
          modelEngine: 'codex',
          engine: 'codex',
        },
      }),
    );

    const manager = new SessionManager(dir, mockLogger, 'legacy-bot');
    try {
      const legacy = manager.getSession('chat-legacy');
      expect(legacy.engine).toBeUndefined();
      expect(legacy.sessionId).toBeUndefined();
      expect(legacy.sessionIdEngine).toBeUndefined();
      expect(legacy.model).toBeUndefined();
      expect(legacy.modelEngine).toBeUndefined();

      const codex = manager.getSession('chat-codex');
      expect(codex.engine).toBe('codex');
      expect(codex.sessionId).toBe('codex-session-1');
      expect(codex.model).toBe('gpt-6.1-sol');
    } finally {
      manager.destroy();
    }
  });
});
