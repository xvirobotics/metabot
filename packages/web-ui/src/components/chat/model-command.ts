/* ============================================================
   model-command.ts — engine/model choice and the `/model` slash
   command:
     /model            → no-op (list)
     /model list       → no-op
     /model reset|clear|default → Codex / gpt-6.3-astra
     /model codex|kimi|antigravity (aliases: agy, gemini) → switch engine
     /model <name>     → set explicit model on current engine
   Choice persists per conversation in localStorage.
   ============================================================ */

export type ChatEngine = 'kimi' | 'codex' | 'antigravity';

export interface EngineOption {
  value: ChatEngine;
  label: string;
}

export const ENGINE_OPTIONS: EngineOption[] = [
  { value: 'codex', label: 'Codex' },
  { value: 'kimi', label: 'Kimi Code' },
  { value: 'antigravity', label: 'Antigravity' },
];

export const COMMON_MODELS: Record<ChatEngine, string[]> = {
  codex: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-sol'],
  kimi: [
    'kimi-code/k3.1-pro',
    'kimi-code/k3.1-pro-highspeed',
    'kimi-code/k3',
    'kimi-code/kimi-for-coding',
    'kimi-code/kimi-for-coding-highspeed',
  ],
  antigravity: [
    'gemini-4-neon-high',
    'gemini-4-neon-medium',
    'gemini-4-neon-xhigh',
    'gemini-4-carbon-high',
    'gemini-helium-high',
    'gemini-4-hydrogen-medium',
    'gemini-pro-orchestrator-neon',
  ],
};

export const DEFAULT_ENGINE: ChatEngine = 'codex';
export const DEFAULT_MODELS: Record<ChatEngine, string> = {
  codex: 'gpt-6.3-astra',
  kimi: 'kimi-code/k3.1-pro',
  antigravity: 'gemini-4-neon-high',
};

export type ModelCommand =
  | { kind: 'list' }
  | { kind: 'reset' }
  | { kind: 'engine'; engine: ChatEngine }
  | { kind: 'model'; model: string };

/** Returns null when `content` is not a /model command. */
export function parseModelCommand(content: string): ModelCommand | null {
  const match = content.trim().match(/^\/model(?:\s+(.+))?$/i);
  if (!match) return null;
  const arg = (match[1] || '').trim();
  if (!arg || arg === 'list') return { kind: 'list' };
  const normalized = arg.toLowerCase();
  if (normalized === 'reset' || normalized === 'clear' || normalized === 'default') {
    return { kind: 'reset' };
  }
  if (normalized === 'kimi' || normalized === 'codex' || normalized === 'antigravity') {
    return { kind: 'engine', engine: normalized };
  }
  if (normalized === 'agy' || normalized === 'gemini') {
    return { kind: 'engine', engine: 'antigravity' };
  }
  return { kind: 'model', model: arg.split(/\s+/)[0] };
}

export interface ModelChoice {
  engine: ChatEngine;
  model: string;
}

export function defaultModelChoice(engine: ChatEngine = DEFAULT_ENGINE): ModelChoice {
  return { engine, model: DEFAULT_MODELS[engine] };
}

/** Apply a parsed command to the current choice; null when not a command. */
export function applyModelCommand(current: ModelChoice, content: string): ModelChoice | null {
  const command = parseModelCommand(content);
  if (!command) return null;
  switch (command.kind) {
    case 'list':
      return current;
    case 'reset':
      return defaultModelChoice();
    case 'engine':
      return defaultModelChoice(command.engine);
    case 'model':
      return { engine: current.engine, model: command.model };
  }
}

function storageKey(conversationId: string): string {
  return `metabot-core-chat-model:${conversationId}`;
}

export function loadModelChoice(conversationId: string): ModelChoice {
  try {
    const raw = window.localStorage.getItem(storageKey(conversationId));
    if (!raw) return defaultModelChoice();
    const parsed = JSON.parse(raw) as { engine?: string; model?: string };
    const supportedEngine =
      parsed.engine === 'kimi' || parsed.engine === 'codex' || parsed.engine === 'antigravity';
    const engine: ChatEngine = supportedEngine ? (parsed.engine as ChatEngine) : DEFAULT_ENGINE;
    const storedModel = typeof parsed.model === 'string' ? parsed.model.trim() : '';
    const model = supportedEngine && COMMON_MODELS[engine].includes(storedModel) ? storedModel : DEFAULT_MODELS[engine];
    return { engine, model };
  } catch {
    return defaultModelChoice();
  }
}

export function saveModelChoice(conversationId: string, choice: ModelChoice): void {
  try {
    window.localStorage.setItem(storageKey(conversationId), JSON.stringify(choice));
  } catch {
    /* storage unavailable — session-only choice */
  }
}
