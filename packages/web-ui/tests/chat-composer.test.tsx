// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Composer } from '../src/components/chat/Composer';
import {
  applyModelCommand,
  COMMON_MODELS,
  DEFAULT_MODELS,
  ENGINE_OPTIONS,
  loadModelChoice,
  parseModelCommand,
  saveModelChoice,
} from '../src/components/chat/model-command';

afterEach(cleanup);

beforeEach(() => {
  window.localStorage.clear();
});

describe('parseModelCommand', () => {
  it('offers only the three supported engines with current defaults', () => {
    expect(ENGINE_OPTIONS).toEqual([
      { value: 'codex', label: 'Codex' },
      { value: 'kimi', label: 'Kimi Code' },
      { value: 'antigravity', label: 'Antigravity' },
    ]);
    expect(DEFAULT_MODELS).toEqual({
      codex: 'gpt-6.3-astra',
      kimi: 'kimi-code/k3.1-pro',
      antigravity: 'gemini-4-neon-high',
    });
    expect(COMMON_MODELS.codex).toEqual(['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-sol']);
    expect(COMMON_MODELS.antigravity).toEqual(expect.arrayContaining(['gemini-4-neon-high', 'gemini-4-carbon-high']));
  });

  it('parses every supported form', () => {
    expect(parseModelCommand('/model')).toEqual({ kind: 'list' });
    expect(parseModelCommand('/model list')).toEqual({ kind: 'list' });
    expect(parseModelCommand('/model reset')).toEqual({ kind: 'reset' });
    expect(parseModelCommand('/model clear')).toEqual({ kind: 'reset' });
    expect(parseModelCommand('/model default')).toEqual({ kind: 'reset' });
    expect(parseModelCommand('/model kimi')).toEqual({ kind: 'engine', engine: 'kimi' });
    expect(parseModelCommand('/model antigravity')).toEqual({ kind: 'engine', engine: 'antigravity' });
    expect(parseModelCommand('/model agy')).toEqual({ kind: 'engine', engine: 'antigravity' });
    expect(parseModelCommand('/model gemini')).toEqual({ kind: 'engine', engine: 'antigravity' });
    expect(parseModelCommand('/MODEL Claude')).toEqual({ kind: 'model', model: 'Claude' });
    expect(parseModelCommand('/model gpt-5.6-terra')).toEqual({ kind: 'model', model: 'gpt-5.6-terra' });
    expect(parseModelCommand('  /model   kimi-k2  ')).toEqual({ kind: 'model', model: 'kimi-k2' });
  });

  it('returns null for non-commands', () => {
    expect(parseModelCommand('hello /model')).toBeNull();
    expect(parseModelCommand('/modelx kimi')).toBeNull();
    expect(parseModelCommand('')).toBeNull();
  });
});

describe('applyModelCommand', () => {
  it('applies engine/model/reset transitions', () => {
    const start = { engine: 'codex' as const, model: 'gpt-5.6-sol' };
    expect(applyModelCommand(start, '/model kimi')).toEqual({ engine: 'kimi', model: 'kimi-code/k3.1-pro' });
    expect(applyModelCommand({ engine: 'kimi', model: 'kimi-code/k3' }, '/model kimi-k2')).toEqual({
      engine: 'kimi',
      model: 'kimi-k2',
    });
    expect(applyModelCommand({ engine: 'kimi', model: 'k2' }, '/model reset')).toEqual({
      engine: 'codex',
      model: 'gpt-6.3-astra',
    });
    expect(applyModelCommand(start, '/model claude')).toEqual({ engine: 'codex', model: 'claude' });
    expect(applyModelCommand(start, '/model list')).toEqual(start);
    expect(applyModelCommand(start, 'just a message')).toBeNull();
  });
});

describe('model choice persistence', () => {
  it('round-trips per conversation and falls back to codex/default', () => {
    expect(loadModelChoice('c1')).toEqual({ engine: 'codex', model: 'gpt-6.3-astra' });
    saveModelChoice('c1', { engine: 'kimi', model: 'kimi-code/k3' });
    expect(loadModelChoice('c1')).toEqual({ engine: 'kimi', model: 'kimi-code/k3' });
    expect(loadModelChoice('c2')).toEqual({ engine: 'codex', model: 'gpt-6.3-astra' });
    window.localStorage.setItem('metabot-core-chat-model:c3', '{"engine":"bogus"}');
    expect(loadModelChoice('c3')).toEqual({ engine: 'codex', model: 'gpt-6.3-astra' });
    window.localStorage.setItem('metabot-core-chat-model:c4', '{"engine":"claude","model":"claude-opus"}');
    expect(loadModelChoice('c4')).toEqual({ engine: 'codex', model: 'gpt-6.3-astra' });
    window.localStorage.setItem('metabot-core-chat-model:c5', '{"engine":"codex","model":"gpt-5-codex"}');
    expect(loadModelChoice('c5')).toEqual({ engine: 'codex', model: 'gpt-6.3-astra' });
    saveModelChoice('c6', { engine: 'codex', model: 'gpt-6.2-astra' });
    expect(loadModelChoice('c6')).toEqual({ engine: 'codex', model: 'gpt-6.2-astra' });
    saveModelChoice('c7', { engine: 'codex', model: 'gpt-6.2-sol' });
    expect(loadModelChoice('c7')).toEqual({ engine: 'codex', model: 'gpt-6.2-sol' });
    saveModelChoice('c8', { engine: 'codex', model: 'gpt-6.3-astra' });
    expect(loadModelChoice('c8')).toEqual({ engine: 'codex', model: 'gpt-6.3-astra' });
    for (const model of ['gpt-6-astra', 'gpt-6-astra-pro', 'gpt-5.6-sol']) {
      saveModelChoice('legacy', { engine: 'codex', model });
      expect(loadModelChoice('legacy')).toEqual({ engine: 'codex', model: 'gpt-6.3-astra' });
    }
    saveModelChoice('c9', { engine: 'antigravity', model: 'gemini-4-neon-high' });
    expect(loadModelChoice('c9')).toEqual({ engine: 'antigravity', model: 'gemini-4-neon-high' });
  });
});

describe('Composer', () => {
  function setup(overrides: Partial<Parameters<typeof Composer>[0]> = {}) {
    const onSend = vi.fn(async () => undefined);
    const onEngineModelChange = vi.fn();
    render(
      <Composer
        disabled={false}
        knownAgents={['helper-bot']}
        engine="codex"
        model=""
        onEngineModelChange={onEngineModelChange}
        onSend={onSend}
        {...overrides}
      />,
    );
    return { onSend, onEngineModelChange };
  }

  it('sends on Enter with parsed @mentions and clears the draft', async () => {
    const user = userEvent.setup();
    const { onSend } = setup();
    const box = screen.getByLabelText('Message');
    await user.type(box, 'hey @helper-bot look at this');
    await user.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledWith('hey @helper-bot look at this', ['helper-bot']);
    expect((box as HTMLTextAreaElement).value).toBe('');
  });

  it('inserts a newline on Shift+Enter instead of sending', async () => {
    const user = userEvent.setup();
    const { onSend } = setup();
    const box = screen.getByLabelText('Message');
    await user.type(box, 'line one');
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    await user.type(box, 'line two');
    expect(onSend).not.toHaveBeenCalled();
    expect((box as HTMLTextAreaElement).value).toBe('line one\nline two');
  });

  it('does not send empty / whitespace-only drafts', async () => {
    const user = userEvent.setup();
    const { onSend } = setup();
    await user.type(screen.getByLabelText('Message'), '   ');
    await user.keyboard('{Enter}');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('agent chip inserts an @mention into the draft', async () => {
    const user = userEvent.setup();
    setup();
    await user.click(screen.getByRole('button', { name: '@helper-bot' }));
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('@helper-bot ');
  });

  it('engine dropdown switches engine and resets the model', async () => {
    const user = userEvent.setup();
    const { onEngineModelChange } = setup();
    screen.getByRole('button', { name: /Engine/ }).focus();
    await user.keyboard('{Enter}');
    const item = await screen.findByRole('menuitem', { name: 'Kimi Code' });
    await user.click(item);
    expect(onEngineModelChange).toHaveBeenCalledWith('kimi', 'kimi-code/k3.1-pro');
  });

  it('model dropdown lists common models for the current engine', async () => {
    const user = userEvent.setup();
    const { onEngineModelChange } = setup();
    screen.getByRole('button', { name: /Model/ }).focus();
    await user.keyboard('{Enter}');
    const item = await screen.findByRole('menuitem', { name: 'gpt-6.2-astra' });
    await user.click(item);
    expect(onEngineModelChange).toHaveBeenCalledWith('codex', 'gpt-6.2-astra');
  });
});
