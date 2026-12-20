import type { Engine } from './mock';

export const ENGINE_MODELS: Record<Engine, string[]> = {
  'codex-cli': ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-sol'],
  'kimi-code': [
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

export const CHAT_ENGINES: Engine[] = ['codex-cli', 'kimi-code', 'antigravity'];

export type RunStatus = 'running' | 'completed' | 'cancelled' | 'failed';

export type RunEntry =
  | { id: string; kind: 'tool'; tool: string; args: string; state: 'running' | 'done'; result?: string }
  | { id: string; kind: 'stream'; fullText: string; shown: number; done: boolean }
  | { id: string; kind: 'ask'; question: string; options: string[]; answer?: string }
  | { id: string; kind: 'artifact'; fileId: string }
  | { id: string; kind: 'status'; text: string };

export interface Run {
  id: string;
  no: number;
  sessionId: string;
  agent: string;
  engine: Engine;
  model: string;
  status: RunStatus;
  startedAt: number;
  durationMs?: number;
  collapsed?: boolean;
  entries: RunEntry[];
}

export interface ArtifactFile {
  id: string;
  sessionId: string;
  runNo: number;
  name: string;
  size: string;
  path: string;
  createdAt: string;
}

export interface RunHistoryItem {
  no: number;
  status: RunStatus;
  duration: string;
  agent: string;
  time: string;
}
