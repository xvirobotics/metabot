import type * as http from 'node:http';
import { jsonResponse } from './helpers.js';
import type { RouteContext } from './types.js';

/**
 * Observability endpoint retained for compatibility.
 * Persistent executor pools were removed with the Claude engine.
 */
export async function handleExecutorRoutes(
  _ctx: RouteContext,
  _req: http.IncomingMessage,
  res: http.ServerResponse,
  method: string,
  url: string,
): Promise<boolean> {
  if (method !== 'GET' || !url.startsWith('/api/executors')) return false;

  jsonResponse(res, 200, {
    persistentExecutorEnabled: false,
    count: 0,
    executors: [],
  });
  return true;
}
