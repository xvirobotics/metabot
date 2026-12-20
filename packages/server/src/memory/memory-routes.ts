import type { MemoryStore, SearchMode } from './memory-store.js';
import type { MemoryAssetStore } from './memory-assets.js';
import type { AgentStore } from '../agents/agent-store.js';
import type { Credential } from '../auth/credentials.js';
import { isHiddenFromMemoryView, MEMORY_HIDDEN_PREFIXES } from './hidden-paths.js';

export interface RouteResult {
  status: number;
  body: unknown;
}

function err(status: number, error: string): RouteResult {
  return { status, body: { error } };
}

function statusFromException(e: unknown): number {
  const s = (e as { statusCode?: number }).statusCode;
  return typeof s === 'number' ? s : 400;
}

function isHiddenIdOrPath(store: MemoryStore, idOrPath: string, kind: 'folder' | 'document'): boolean {
  if (idOrPath.startsWith('/')) return isHiddenFromMemoryView(idOrPath);
  const path =
    kind === 'folder' ? (store.findFolderById(idOrPath)?.path ?? null) : store.findDocumentPathById(idOrPath);
  return path !== null && isHiddenFromMemoryView(path);
}

function pruneHiddenSubtrees<T extends { path: string; children: T[] }>(node: T): T {
  return {
    ...node,
    children: node.children.filter((c) => !isHiddenFromMemoryView(c.path)).map(pruneHiddenSubtrees),
  };
}

// ---- Folder handlers ----

export function listFolders(store: MemoryStore, query: URLSearchParams, cred: Credential): RouteResult {
  const prefix = query.get('prefix') || undefined;
  if (prefix && isHiddenFromMemoryView(prefix)) return { status: 200, body: { folders: [] } };
  const folders = store.listFolders(prefix, cred).filter((f) => !isHiddenFromMemoryView(f.path));
  return { status: 200, body: { folders } };
}

export function getFolderTree(store: MemoryStore, cred: Credential): RouteResult {
  const tree = store.getFolderTree(cred);
  return { status: 200, body: pruneHiddenSubtrees(tree) };
}

export function getFolder(store: MemoryStore, idOrPath: string, cred: Credential): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'folder')) return err(404, 'folder_not_found');
  const folder = idOrPath.startsWith('/') ? store.findFolderByPath(idOrPath) : store.findFolderById(idOrPath);
  if (!folder) return err(404, 'folder_not_found');
  if (!canReadFolder(store, folder, cred)) return err(404, 'folder_not_found');
  return { status: 200, body: folder };
}

export function createFolder(store: MemoryStore, body: Record<string, unknown>, cred: Credential): RouteResult {
  const name = body.name as string | undefined;
  const pathHint = body.path as string | undefined;
  if (!name && !pathHint) return err(400, 'name_or_path_required');
  if (pathHint && isHiddenFromMemoryView(pathHint)) return err(403, 'hidden_namespace');
  try {
    const folder = store.createFolder(
      {
        name: name ?? '',
        parent_id: (body.parent_id as string) ?? undefined,
        path: pathHint,
      },
      cred,
    );
    return { status: 201, body: folder };
  } catch (e: unknown) {
    return err(statusFromException(e), (e as Error).message || 'error');
  }
}

export function deleteFolder(store: MemoryStore, idOrPath: string, cred: Credential): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'folder')) return err(404, 'folder_not_found');
  try {
    store.deleteFolder(idOrPath, cred);
    return { status: 200, body: { ok: true } };
  } catch (e: unknown) {
    return err(statusFromException(e), (e as Error).message || 'error');
  }
}

// ---- Document handlers ----

export function listDocuments(store: MemoryStore, query: URLSearchParams, cred: Credential): RouteResult {
  const prefix = query.get('prefix') || undefined;
  if (prefix && isHiddenFromMemoryView(prefix)) return { status: 200, body: { documents: [] } };
  const folderId = query.get('folder_id') || undefined;
  if (folderId && isHiddenIdOrPath(store, folderId, 'folder')) {
    return { status: 200, body: { documents: [] } };
  }
  const docs = store
    .listDocuments(
      {
        folder_id: folderId,
        prefix,
        project: query.get('project') || undefined,
        limit: query.get('limit') ? parseInt(query.get('limit')!, 10) : undefined,
        offset: query.get('offset') ? parseInt(query.get('offset')!, 10) : undefined,
        before_updated_at: query.get('before_updated_at') || undefined,
        before_id: query.get('before_id') || undefined,
        excludePrefixes: MEMORY_HIDDEN_PREFIXES,
      },
      cred,
    )
    .filter((d) => !isHiddenFromMemoryView(d.path));
  return { status: 200, body: { documents: docs } };
}

export function listFavorites(store: MemoryStore, query: URLSearchParams, cred: Credential): RouteResult {
  const docs = store
    .listFavoriteDocuments(
      {
        limit: query.get('limit') ? parseInt(query.get('limit')!, 10) : undefined,
        offset: query.get('offset') ? parseInt(query.get('offset')!, 10) : undefined,
      },
      cred,
    )
    .filter((d) => !isHiddenFromMemoryView(d.path));
  return { status: 200, body: { documents: docs } };
}

export function getDocument(store: MemoryStore, idOrPath: string, cred: Credential): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'document')) return err(404, 'document_not_found');
  const doc = store.getDocument(idOrPath, cred);
  if (!doc) return err(404, 'document_not_found');
  return { status: 200, body: doc };
}

export function getDocumentCollaborators(store: MemoryStore, idOrPath: string, cred: Credential): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'document')) return err(404, 'document_not_found');
  if (!store.findDocumentPathById(idOrPath)) return err(404, 'document_not_found');
  if (!store.canManageDocument(idOrPath, cred)) return err(403, 'forbidden');
  return { status: 200, body: { collaborators: store.listDocumentCollaborators(idOrPath) } };
}

export function addDocumentCollaborator(
  store: MemoryStore,
  idOrPath: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'document')) return err(404, 'document_not_found');
  try {
    const user = typeof body.user === 'string' ? body.user : '';
    const agent = typeof body.agent === 'string' ? body.agent : '';
    const collaborators = store.addDocumentCollaborator(idOrPath, user || agent, cred, user ? 'user' : 'agent');
    return { status: 200, body: { collaborators } };
  } catch (e: unknown) {
    return err(statusFromException(e), (e as Error).message || 'error');
  }
}

export function removeDocumentCollaborator(
  store: MemoryStore,
  idOrPath: string,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'document')) return err(404, 'document_not_found');
  try {
    const user = typeof body.user === 'string' ? body.user : '';
    const agent = typeof body.agent === 'string' ? body.agent : '';
    const collaborators = store.removeDocumentCollaborator(idOrPath, user || agent, cred, user ? 'user' : 'agent');
    return { status: 200, body: { collaborators } };
  } catch (e: unknown) {
    return err(statusFromException(e), (e as Error).message || 'error');
  }
}

export function starDocument(store: MemoryStore, idOrPath: string, cred: Credential): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'document')) return err(404, 'document_not_found');
  const doc = store.starDocument(idOrPath, cred);
  if (!doc) return err(404, 'document_not_found');
  return { status: 200, body: doc };
}

export function unstarDocument(store: MemoryStore, idOrPath: string, cred: Credential): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'document')) return err(404, 'document_not_found');
  const doc = store.unstarDocument(idOrPath, cred);
  if (!doc) return err(404, 'document_not_found');
  return { status: 200, body: doc };
}

export function uploadDocumentAsset(
  store: MemoryStore,
  assets: MemoryAssetStore,
  idOrPath: string,
  opts: { filename?: string; contentType?: string; data: Buffer },
  cred: Credential,
): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'document')) return err(404, 'document_not_found');
  const doc = store.getDocument(idOrPath, cred);
  if (!doc) return err(404, 'document_not_found');
  if (!store.canEditDocument(doc.id, cred)) return err(403, 'forbidden');
  const filename = opts.filename?.trim();
  if (!filename) return err(400, 'filename_required');
  if (opts.data.length === 0) return err(400, 'empty_asset');
  try {
    const asset = assets.createForDocument(
      {
        documentId: doc.id,
        filename,
        contentType: opts.contentType,
        data: opts.data,
      },
      cred,
    );
    return {
      status: 201,
      body: {
        ...asset,
        url: `/api/memory/assets/${encodeURIComponent(asset.id)}/${encodeURIComponent(asset.filename)}`,
      },
    };
  } catch (e: unknown) {
    return err(statusFromException(e), (e as Error).message || 'error');
  }
}

export function listDocumentAssets(
  store: MemoryStore,
  assets: MemoryAssetStore,
  idOrPath: string,
  cred: Credential,
): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'document')) return err(404, 'document_not_found');
  const doc = store.getDocument(idOrPath, cred);
  if (!doc) return err(404, 'document_not_found');
  return {
    status: 200,
    body: {
      assets: assets.listForDocument(doc.id).map((asset) => ({
        ...asset,
        url: `/api/memory/assets/${encodeURIComponent(asset.id)}/${encodeURIComponent(asset.filename)}`,
      })),
    },
  };
}

export function createDocument(
  store: MemoryStore,
  agents: AgentStore,
  body: Record<string, unknown>,
  cred: Credential,
): RouteResult {
  const title = (body.title as string) ?? '';
  const pathHint = body.path as string | undefined;
  if (!title && !pathHint) return err(400, 'title_or_path_required');
  if (pathHint && isHiddenFromMemoryView(pathHint)) return err(403, 'hidden_namespace');
  const folderId = typeof body.folder_id === 'string' ? (body.folder_id as string) : undefined;
  if (folderId && isHiddenIdOrPath(store, folderId, 'folder')) return err(403, 'hidden_namespace');
  try {
    const doc = store.createDocument(
      {
        title,
        path: pathHint,
        folder_id: folderId,
        content: typeof body.content === 'string' ? body.content : '',
        content_type: typeof body.content_type === 'string' ? (body.content_type as string) : undefined,
        tags: Array.isArray(body.tags) ? (body.tags as string[]) : [],
        shared: resolveShared(body.shared, agents, cred),
        created_by: (body.created_by as string) || undefined,
      },
      cred,
    );
    return { status: 201, body: doc };
  } catch (e: unknown) {
    return err(statusFromException(e), (e as Error).message || 'error');
  }
}

/**
 * Resolve a new document's `shared` flag. An explicit boolean in the request
 * body always wins (per-doc override); otherwise the default comes from the
 * authoring agent's `memoryPublic` config — public bots share by default,
 * private bots don't. Unregistered/unknown bots default to private.
 */
function resolveShared(raw: unknown, agents: AgentStore, cred: Credential): boolean {
  if (typeof raw === 'boolean') return raw;
  return agents.getByName(cred.botName)?.memoryPublic ?? false;
}

export function updateDocument(
  store: MemoryStore,
  idOrPath: string,
  body: Record<string, unknown>,
  cred: Credential,
  method: 'PATCH' | 'PUT' = 'PATCH',
): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'document')) return err(404, 'document_not_found');
  if (!store.canManageDocument(idOrPath, cred)) {
    if (!store.canEditDocument(idOrPath, cred)) return err(403, 'forbidden');
    if (method !== 'PATCH') return err(403, 'forbidden');
    const allowedKeys = new Set(['content', 'content_type', 'tags']);
    if (Object.keys(body).some((key) => !allowedKeys.has(key))) return err(403, 'forbidden');
  }
  const targetFolder = typeof body.folder_id === 'string' ? (body.folder_id as string) : undefined;
  if (targetFolder && isHiddenIdOrPath(store, targetFolder, 'folder')) {
    return err(403, 'hidden_namespace');
  }
  try {
    const doc = store.updateDocument(
      idOrPath,
      {
        title: typeof body.title === 'string' ? (body.title as string) : undefined,
        content: typeof body.content === 'string' ? (body.content as string) : undefined,
        content_type: typeof body.content_type === 'string' ? (body.content_type as string) : undefined,
        tags: Array.isArray(body.tags) ? (body.tags as string[]) : undefined,
        shared: typeof body.shared === 'boolean' ? (body.shared as boolean) : undefined,
        folder_id: targetFolder,
      },
      cred,
    );
    if (!doc) return err(404, 'document_not_found');
    return { status: 200, body: doc };
  } catch (e: unknown) {
    return err(statusFromException(e), (e as Error).message || 'error');
  }
}

export function deleteDocument(store: MemoryStore, idOrPath: string, cred: Credential): RouteResult {
  if (isHiddenIdOrPath(store, idOrPath, 'document')) return err(404, 'document_not_found');
  try {
    const ok = store.deleteDocument(idOrPath, cred);
    if (!ok) return err(404, 'document_not_found');
    return { status: 200, body: { ok: true } };
  } catch (e: unknown) {
    return err(statusFromException(e), (e as Error).message || 'error');
  }
}

export function search(store: MemoryStore, query: URLSearchParams, cred: Credential): RouteResult {
  const q = query.get('q');
  if (!q || !q.trim()) return err(400, 'q_required');
  const limit = parseInt(query.get('limit') || '20', 10) || 20;
  const offset = Math.max(0, parseInt(query.get('offset') || '0', 10) || 0);
  const rawMode = query.get('mode') || undefined;
  if (rawMode !== undefined && rawMode !== 'keyword' && rawMode !== 'semantic' && rawMode !== 'hybrid') {
    return err(400, 'invalid_search_mode');
  }
  const results = store
    .searchDocuments(q, limit, cred, {
      mode: rawMode as SearchMode | undefined,
      offset,
      excludePrefixes: MEMORY_HIDDEN_PREFIXES,
    })
    .filter((r) => !isHiddenFromMemoryView(r.path));
  return { status: 200, body: { results } };
}

function canReadFolder(store: MemoryStore, folder: { path: string }, cred: Credential): boolean {
  return (
    store.accessibleRoots(cred).some((root) => {
      if (root === '/') return true;
      return folder.path === root || folder.path.startsWith(root + '/');
    }) || folder.path.startsWith('/shared')
  );
}
