/* ============================================================
   memory-api.ts — write-path additions for the memory workspace.

   lib/api.ts is owned by the platform layer and stays untouched; new
   write endpoints the web UI consumes land here until the API client
   is consolidated. Request semantics (Bearer token auth, clearing the
   local token on 401, ApiError shape) intentionally mirror lib/api.ts.
   ============================================================ */

import { api, ApiError } from './api';
import { clearApiToken, getApiToken } from './auth';

// Same per-segment encoding contract as lib/api.ts (see its long comment):
// paths keep literal `/` separators, and RFC-3986 pchar sub-delims stay
// literal so proxies never double-escape `%XX` into `%25XX`. Duplicated
// here only because lib/api.ts keeps it private.
function encodePathSegment(seg: string): string {
  return encodeURIComponent(seg)
    .replace(/%40/g, '@')
    .replace(/%3A/g, ':')
    .replace(/%24/g, '$')
    .replace(/%26/g, '&')
    .replace(/%2B/g, '+')
    .replace(/%2C/g, ',')
    .replace(/%3B/g, ';')
    .replace(/%3D/g, '=')
    .replace(/%21/g, '!')
    .replace(/%27/g, "'")
    .replace(/%28/g, '(')
    .replace(/%29/g, ')')
    .replace(/%2A/g, '*');
}

function encodeIdOrPath(idOrPath: string): string {
  if (idOrPath.includes('/')) {
    return idOrPath.split('/').map(encodePathSegment).join('/');
  }
  return encodePathSegment(idOrPath);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getApiToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (token && !headers.Authorization) headers.Authorization = `Bearer ${token}`;
  if (init?.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';

  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const text = await res.text();
  let body: unknown = undefined;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  if (!res.ok) {
    if (res.status === 401) {
      // Clear stored Bearer token and prompt Personal Edition sign-in.
      clearApiToken(true);
      throw new ApiError(401, 'unauthenticated');
    }
    const code =
      body && typeof body === 'object' && 'error' in body
        ? String((body as { error: unknown }).error)
        : res.statusText || 'request_failed';
    throw new ApiError(res.status, code);
  }
  return body as T;
}

/** Drop the cached folder tree so the next render refetches after a write. */
export function invalidateFolderTree(): void {
  api.folderTree.invalidate();
}

/**
 * DELETE /api/memory/documents/:idOrPath → { ok: true }.
 * The server ACL-checks ownership; members can only delete inside their own
 * namespace. Errors surface as ApiError (403 forbidden / 404 not_found) and
 * are expected to be turned into an error toast by the caller.
 */
export async function deleteDocument(idOrPath: string): Promise<{ ok: true }> {
  const result = await request<{ ok: true }>(`/api/memory/documents/${encodeIdOrPath(idOrPath)}`, {
    method: 'DELETE',
  });
  invalidateFolderTree();
  return result;
}
