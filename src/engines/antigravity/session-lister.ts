/**
 * Antigravity CLI session lister — read-only helper for the `/resume` command.
 *
 * Queries `agy conversations list --sort age --limit <n>` and parses the tabular output:
 *   ID                                    SIZE      MODIFIED          STATUS  TITLE
 *   232bfae5-ca56-4f52-b5b8-ae9db80dfeac  512.0 KB  2026-12-09 20:21  idle    Reply with just the word PONG
 */

import { execFileSync } from 'node:child_process';
import type { SessionSummary } from '../claude/session-lister.js';
import { resolveAntigravityPath } from './executor.js';

function parseSizeBytes(raw: string): number {
  const match = raw.trim().match(/^([\d.]+)\s*(B|KB|MB|GB)$/i);
  if (!match) return 0;
  const value = parseFloat(match[1]);
  const unit = match[2].toUpperCase();
  const mult = unit === 'GB' ? 1024 ** 3 : unit === 'MB' ? 1024 ** 2 : unit === 'KB' ? 1024 : 1;
  return Math.round(value * mult);
}

function parseModifiedMs(raw: string): number {
  // Format: YYYY-MM-DD HH:MM (local time)
  const isoLike = raw.trim().replace(' ', 'T');
  const ms = Date.parse(isoLike);
  return Number.isFinite(ms) ? ms : 0;
}

export function parseAntigravityConversationsList(
  output: string,
  opts: { currentSessionId?: string; limit?: number; previewMaxLen?: number } = {},
): SessionSummary[] {
  const { currentSessionId, limit = 10, previewMaxLen = 80 } = opts;
  const results: SessionSummary[] = [];

  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    // Match UUID at start of line
    const match = trimmed.match(
      /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+([\d.]+\s*(?:B|KB|MB|GB))\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})\s+(\S+)(?:\s+(.*))?$/i,
    );
    if (!match) continue;
    const [, id, sizeRaw, modifiedRaw, _status, titleRaw] = match;
    const title = (titleRaw || '').trim();
    const preview = title.length > previewMaxLen
      ? title.slice(0, previewMaxLen - 1) + '…'
      : title || '(no preview)';
    results.push({
      sessionId: id,
      name: title || undefined,
      preview,
      lastActive: parseModifiedMs(modifiedRaw),
      sizeBytes: parseSizeBytes(sizeRaw),
      isCurrent: id === currentSessionId,
    });
    if (results.length >= limit) break;
  }

  return results;
}

export function listAntigravitySessions(opts: {
  workingDirectory: string;
  currentSessionId?: string;
  limit?: number;
  executable?: string;
  previewMaxLen?: number;
}): SessionSummary[] {
  const { currentSessionId, limit = 10, executable, previewMaxLen = 80 } = opts;
  try {
    const bin = resolveAntigravityPath(executable);
    const out = execFileSync(bin, ['conversations', 'list', '--sort', 'age', '--limit', String(limit)], {
      encoding: 'utf-8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return parseAntigravityConversationsList(out, { currentSessionId, limit, previewMaxLen });
  } catch {
    return [];
  }
}
