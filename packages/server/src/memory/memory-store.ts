import * as crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { Logger } from 'pino';
import type { Credential } from '../auth/credentials.js';
import { canReadDoc, canReadPath, canWritePath, joinPath, normalizePath, readableRoots } from './acl.js';
import { MemoryAccessTracker } from './memory-access-tracker.js';

export const ALLOWED_CONTENT_TYPES = ['text/markdown', 'text/html'] as const;
export type ContentType = (typeof ALLOWED_CONTENT_TYPES)[number];
const DEFAULT_CONTENT_TYPE: ContentType = 'text/markdown';

export function isAllowedContentType(value: unknown): value is ContentType {
  return typeof value === 'string' && (ALLOWED_CONTENT_TYPES as readonly string[]).includes(value);
}

export function assertContentType(value: unknown): ContentType {
  if (value === undefined || value === null) return DEFAULT_CONTENT_TYPE;
  if (!isAllowedContentType(value)) {
    throw Object.assign(new Error('unsupported_content_type'), { statusCode: 400 });
  }
  return value;
}

export interface Folder {
  id: string;
  name: string;
  parent_id: string | null;
  path: string;
  created_at: string;
  updated_at: string;
}

export interface FolderTreeNode {
  id: string;
  name: string;
  path: string;
  children: FolderTreeNode[];
  document_count: number;
}

export interface Document {
  id: string;
  title: string;
  folder_id: string;
  path: string;
  content: string;
  content_type: ContentType;
  tags: string[];
  shared: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
  access_count: number;
  last_accessed_at: string | null;
  collaborators: string[];
  starred?: boolean;
  starred_at?: string | null;
}

export interface DocumentSummary {
  id: string;
  title: string;
  folder_id: string;
  path: string;
  content_type: ContentType;
  tags: string[];
  shared: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
  access_count: number;
  last_accessed_at: string | null;
  starred?: boolean;
  starred_at?: string | null;
}

export interface SearchResult {
  id: string;
  title: string;
  path: string;
  content_type: ContentType;
  snippet: string;
  tags: string[];
  shared: boolean;
  created_by: string;
  updated_at: string;
  access_count: number;
  last_accessed_at: string | null;
  starred?: boolean;
  starred_at?: string | null;
  match_type?: SearchMode;
  score?: number;
}

export type SearchMode = 'keyword' | 'semantic' | 'hybrid';

export interface SearchOptions {
  mode?: SearchMode;
  /** Paths omitted before the requested result limit is applied. */
  excludePrefixes?: readonly string[];
  /** Number of ranked results to skip before the limit window is applied. */
  offset?: number;
}

export interface DocumentCreateInput {
  title: string;
  folder_id?: string;
  path?: string;
  content?: string;
  content_type?: string;
  tags?: string[];
  shared?: boolean;
  created_by?: string;
}

export interface DocumentUpdateInput {
  title?: string;
  content?: string;
  content_type?: string;
  tags?: string[];
  shared?: boolean;
  folder_id?: string;
}

export interface DocumentListOptions {
  folder_id?: string;
  prefix?: string;
  /** Exact T5T project association via tag or canonical per-user path. */
  project?: string;
  limit?: number;
  offset?: number;
  /** Keyset cursor for the updated_at DESC, id DESC listing order. */
  before_updated_at?: string;
  before_id?: string;
  /** Paths omitted before logical offset/limit are applied. */
  excludePrefixes?: readonly string[];
}

export interface FolderCreateInput {
  name: string;
  parent_id?: string;
  path?: string;
}

function nowISO(): string {
  return new Date().toISOString();
}

function slugify(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function escapeFts5Query(query: string): string {
  return (
    query
      .trim()
      .split(/\s+/)
      .map((t) => t.replace(/"/g, ''))
      .filter(Boolean)
      .map((t) => `"${t}"`)
      .join(' ') || '""'
  );
}

function quoteFts5Token(token: string): string {
  return `"${token.replace(/"/g, '')}"`;
}

function tokenizeSearchText(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}_-]+/gu) || [])
    .flatMap((token) => token.split(/[-_]+/g))
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);
}

const SEMANTIC_ALIASES: Record<string, string[]> = {
  auth: ['authenticate', 'authentication', 'credential', 'credentials', 'key', 'token', 'bearer'],
  cli: ['command', 'commands', 'terminal', 'binary', 'install', 'installation', 'setup'],
  configure: ['config', 'configuration', 'env', 'environment', 'setting', 'settings', 'setup'],
  deploy: ['deployment', 'publish', 'release', 'rollout', 'package', 'promotion'],
  doc: ['docs', 'document', 'documents', 'memory', 'note', 'notes'],
  embed: ['embedding', 'embeddings', 'semantic', 'semantics', 'similarity', 'vector', 'vectors'],
  error: ['exception', 'failure', 'failed', 'bug', 'issue', 'problem', 'symptom'],
  install: ['installation', 'installer', 'setup', 'bootstrap', 'update', 'package'],
  key: ['access', 'auth', 'credential', 'credentials', 'secret', 'token', 'bearer'],
  login: ['auth', 'authenticate', 'authentication', 'oidc', 'sso', 'signin', 'sign-in'],
  memory: ['metamemory', 'meta', 'doc', 'docs', 'document', 'documents', 'note', 'notes'],
  metabot: ['metebot', 'meta-bot', 'metamemory', 'core', 'bridge'],
  metebot: ['metabot', 'meta-bot', 'metamemory', 'core', 'bridge'],
  package: ['pack', 'publish', 'release', 'deploy', 'tarball', 'tgz'],
  pm2: ['process', 'runtime', 'restart', 'service'],
  search: ['find', 'lookup', 'query', 'retrieval', 'semantic', 'fts'],
  semantic: ['embedding', 'embeddings', 'meaning', 'similarity', 'vector', 'vectors'],
  setup: ['configure', 'configuration', 'install', 'installation', 'onboarding'],
  token: ['access', 'auth', 'bearer', 'credential', 'credentials', 'key', 'secret'],
};

function expandSearchTokens(tokens: string[]): string[] {
  const expanded = new Set<string>();
  for (const token of tokens) {
    expanded.add(token);
    for (const alias of SEMANTIC_ALIASES[token] || []) expanded.add(alias);
    for (const [key, aliases] of Object.entries(SEMANTIC_ALIASES)) {
      if (aliases.includes(token)) expanded.add(key);
    }
  }
  return [...expanded].filter((token) => token.length >= 2);
}

function buildFtsOrQuery(tokens: string[]): string {
  return [...new Set(tokens)].map(quoteFts5Token).join(' OR ') || '""';
}

function buildProjectTagFtsQuery(project: string): string {
  const tokens = ['t5t', ...tokenizeSearchText(project)];
  return `tags : (${[...new Set(tokens)].map(quoteFts5Token).join(' AND ')})`;
}

function escapeGlobPattern(value: string): string {
  return value.replace(/\[/g, '[[]').replace(/\*/g, '[*]').replace(/\?/g, '[?]');
}

function clampSearchLimit(limit: number): number {
  return Math.min(Math.max(limit, 1), 100);
}

function candidateLimit(limit: number): number {
  // Visibility is filtered in SQL, so candidates no longer need a 10x safety
  // margin just to survive ACL filtering. A 5x window leaves room for local
  // reranking while bounding common-term FTS work.
  return Math.min(Math.max(limit * 5, 50), 500);
}

function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw as string[];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      /* ignore */
    }
  }
  return [];
}

function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

function excludedPathSql(prefixes: readonly string[]): { clause: string; params: string[] } {
  const normalized = [...new Set(prefixes.map(normalizePath))];
  if (normalized.length === 0) return { clause: '', params: [] };
  return {
    clause: ` AND ${normalized.map(() => "(d.path != ? AND d.path NOT LIKE ? ESCAPE '\\')").join(' AND ')}`,
    params: normalized.flatMap((prefix) => [prefix, escapeLikePattern(prefix) + '/%']),
  };
}

/**
 * SQL equivalent of `canReadDocumentRow`. Keeping this predicate in the
 * database is important: LIMIT/OFFSET must apply to readable rows rather than
 * to a window that is later thinned out in JavaScript.
 */
function readableDocumentSql(cred: Credential): { clause: string; params: string[] } {
  if (cred.role === 'admin') return { clause: '', params: [] };

  const clauses = ['d.shared = 1', "d.path LIKE ? ESCAPE '\\'"];
  const params: string[] = ['/shared/%'];
  const roots = new Set<string>();
  if (cred.ownerName) roots.add(normalizePath(`/users/${cred.ownerName}`));
  for (const namespace of cred.readableNamespaces) {
    if (namespace.trim()) roots.add(normalizePath(namespace));
  }

  // An explicitly readable root namespace grants access to every path.
  if (roots.has('/')) return { clause: '', params: [] };
  for (const root of roots) {
    clauses.push("(d.path = ? OR d.path LIKE ? ESCAPE '\\')");
    params.push(root, escapeLikePattern(root) + '/%');
  }

  clauses.push(
    `EXISTS (
      SELECT 1 FROM memory_document_collaborators mdc
      WHERE mdc.doc_id = d.id
        AND (
          (mdc.principal_type = 'agent' AND mdc.principal_value = ?)
          OR mdc.normalized_agent = ?
          OR (mdc.principal_type = 'user' AND mdc.principal_value = ?)
        )
    )`,
  );
  params.push(
    normalizeCollaboratorValue(cred.botName),
    normalizeCollaboratorValue(cred.botName),
    normalizeCollaboratorValue(cred.ownerName),
  );
  return { clause: ` AND (${clauses.join(' OR ')})`, params };
}

export class MemoryStore {
  private db: Database.Database;
  private logger: Logger;
  private accessTracker: MemoryAccessTracker;

  constructor(db: Database.Database, logger: Logger) {
    this.db = db;
    this.logger = logger;
    this.initSchema();
    this.accessTracker = new MemoryAccessTracker(db.name, logger);
  }

  get database(): Database.Database {
    return this.db;
  }

  async close(): Promise<void> {
    await this.accessTracker.close();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS folders (
        id         TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        parent_id  TEXT REFERENCES folders(id),
        path       TEXT UNIQUE NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS documents (
        id           TEXT PRIMARY KEY,
        title        TEXT NOT NULL,
        folder_id    TEXT NOT NULL DEFAULT 'root' REFERENCES folders(id),
        path         TEXT UNIQUE NOT NULL,
        content      BLOB NOT NULL DEFAULT '',
        content_type TEXT NOT NULL DEFAULT 'text/markdown',
        tags         TEXT NOT NULL DEFAULT '[]',
        shared       INTEGER NOT NULL DEFAULT 0,
        created_by   TEXT NOT NULL DEFAULT '',
        created_at   TEXT NOT NULL,
        updated_at   TEXT NOT NULL,
        access_count INTEGER NOT NULL DEFAULT 0,
        last_accessed_at TEXT
      );

      CREATE INDEX IF NOT EXISTS documents_folder_id_idx ON documents(folder_id);

      CREATE TABLE IF NOT EXISTS memory_favorites (
        owner      TEXT NOT NULL,
        doc_id     TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        starred_at TEXT NOT NULL,
        PRIMARY KEY(owner, doc_id)
      );
      CREATE INDEX IF NOT EXISTS memory_favorites_owner_starred_idx
        ON memory_favorites(owner, starred_at DESC);
      CREATE INDEX IF NOT EXISTS memory_favorites_doc_idx ON memory_favorites(doc_id);

      CREATE TABLE IF NOT EXISTS memory_document_collaborators (
        doc_id           TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        normalized_agent TEXT NOT NULL,
        principal_type   TEXT NOT NULL DEFAULT 'agent',
        principal_value  TEXT NOT NULL DEFAULT '',
        created_at       TEXT NOT NULL,
        PRIMARY KEY(doc_id, normalized_agent)
      );
      CREATE INDEX IF NOT EXISTS memory_document_collaborators_agent_idx
        ON memory_document_collaborators(normalized_agent, doc_id);

      -- Listing endpoints all sort by updated_at DESC (home feed, prefix
      -- listing) or filter by folder then sort (folder view). Without these,
      -- SQLite full-scans the documents table and sorts in a temp B-tree —
      -- and since rows store large inline content BLOBs, that scan reads
      -- hundreds of MB just to return 50 metadata rows (observed 2.9s on a
      -- 757MB db). A covering-ish index on the sort key makes it O(limit).
      CREATE INDEX IF NOT EXISTS documents_updated_at_idx ON documents(updated_at DESC);
      CREATE INDEX IF NOT EXISTS documents_folder_updated_idx ON documents(folder_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS documents_updated_id_idx ON documents(updated_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS documents_folder_updated_id_idx ON documents(folder_id, updated_at DESC, id DESC);
      -- NOTE: the fully covering listing index
      -- (documents_updated_listing_covering_idx) is intentionally NOT created
      -- here — it references migrated columns (content_type, shared,
      -- access_count, last_accessed_at) that only exist on pre-existing
      -- databases after the ALTER TABLE migrations below, so creating it in
      -- this exec would abort initSchema with "no such column" on old DBs.

      CREATE VIRTUAL TABLE IF NOT EXISTS documents_fts USING fts5(
        title, content, tags, doc_id UNINDEXED
      );

      CREATE TRIGGER IF NOT EXISTS documents_ai AFTER INSERT ON documents BEGIN
        INSERT INTO documents_fts(doc_id, title, content, tags)
        VALUES (new.id, new.title, CAST(new.content AS TEXT), new.tags);
      END;

      CREATE TRIGGER IF NOT EXISTS documents_ad AFTER DELETE ON documents BEGIN
        DELETE FROM documents_fts WHERE doc_id = old.id;
      END;

      CREATE TRIGGER IF NOT EXISTS documents_au AFTER UPDATE OF title, content, tags ON documents BEGIN
        DELETE FROM documents_fts WHERE doc_id = old.id;
        INSERT INTO documents_fts(doc_id, title, content, tags)
        VALUES (new.id, new.title, CAST(new.content AS TEXT), new.tags);
      END;
    `);

    // Idempotent column migration for pre-content_type databases.
    const cols = this.db.prepare('PRAGMA table_info(documents)').all() as { name: string }[];
    if (!cols.some((c) => c.name === 'content_type')) {
      this.db.exec("ALTER TABLE documents ADD COLUMN content_type TEXT NOT NULL DEFAULT 'text/markdown'");
    }

    // Idempotent column migration for `shared` (added 2026-05-29). The
    // doc-level sharing flag that replaced path-based `/shared/` sharing.
    // Existing rows default to 0 (private); a one-time backfill marks legacy
    // `/shared/...` docs as shared so they stay cross-readable after the read
    // model stops blanket-allowing the `/shared` path. See
    // [[decision-memory-share-flag]].
    if (!cols.some((c) => c.name === 'shared')) {
      this.db.exec('ALTER TABLE documents ADD COLUMN shared INTEGER NOT NULL DEFAULT 0');
      this.db.exec("UPDATE documents SET shared = 1 WHERE path LIKE '/shared/%'");
    }
    if (!cols.some((c) => c.name === 'access_count')) {
      this.db.exec('ALTER TABLE documents ADD COLUMN access_count INTEGER NOT NULL DEFAULT 0');
    }
    if (!cols.some((c) => c.name === 'last_accessed_at')) {
      this.db.exec('ALTER TABLE documents ADD COLUMN last_accessed_at TEXT');
    }
    const collaboratorCols = this.db.prepare('PRAGMA table_info(memory_document_collaborators)').all() as {
      name: string;
    }[];
    if (!collaboratorCols.some((c) => c.name === 'principal_type')) {
      this.db.exec("ALTER TABLE memory_document_collaborators ADD COLUMN principal_type TEXT NOT NULL DEFAULT 'agent'");
    }
    if (!collaboratorCols.some((c) => c.name === 'principal_value')) {
      this.db.exec("ALTER TABLE memory_document_collaborators ADD COLUMN principal_value TEXT NOT NULL DEFAULT ''");
    }
    this.db.exec(`
      UPDATE memory_document_collaborators
      SET
        principal_type = CASE
          WHEN normalized_agent LIKE 'user:%' THEN 'user'
          ELSE 'agent'
        END,
        principal_value = CASE
          WHEN normalized_agent LIKE 'user:%' THEN substr(normalized_agent, 6)
          ELSE normalized_agent
        END
      WHERE principal_value = '';
      CREATE INDEX IF NOT EXISTS memory_document_collaborators_principal_idx
        ON memory_document_collaborators(principal_type, principal_value, doc_id);
      CREATE INDEX IF NOT EXISTS documents_access_count_idx ON documents(access_count DESC, updated_at DESC);
      -- Fully covering index for the paginated list query (id, title,
      -- folder_id, path, content_type, tags, shared, created_by, created_at,
      -- access_count, last_accessed_at + sort keys). The sort-key indexes
      -- created in initSchema's first exec still pay one row lookup per entry,
      -- and since rows carry large inline content BLOBs on a network FS, each
      -- lookup is a random slow read (observed 1.5–12s per 500-row page on
      -- the 3.1GB prod db, 2026-08-06). With every listed column in the index
      -- the page query is index-only (~10ms). ~10MB for 20k docs. Created
      -- only after the column migrations above so old databases upgrade
      -- cleanly (fixed 2026-08-07: previously lived in the first exec and
      -- crashed initSchema with "no such column: content_type" on
      -- pre-migration DBs).
      CREATE INDEX IF NOT EXISTS documents_updated_listing_covering_idx ON documents(updated_at, id, title, folder_id, path, content_type, tags, shared, created_by, created_at, access_count, last_accessed_at);
      DROP TRIGGER IF EXISTS documents_au;
      CREATE TRIGGER documents_au AFTER UPDATE OF title, content, tags ON documents BEGIN
        DELETE FROM documents_fts WHERE doc_id = old.id;
        INSERT INTO documents_fts(doc_id, title, content, tags)
        VALUES (new.id, new.title, CAST(new.content AS TEXT), new.tags);
      END;
    `);

    // Seed root folder
    const root = this.db.prepare('SELECT id FROM folders WHERE id = ?').get('root');
    if (!root) {
      const now = nowISO();
      this.db
        .prepare('INSERT INTO folders (id, name, parent_id, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run('root', 'Root', null, '/', now, now);
    }
  }

  // ---- Folder operations ----

  /** Resolve the path a new folder would take given input. */
  private computeFolderPath(parentId: string, name: string): string {
    const parent = this.db.prepare('SELECT path FROM folders WHERE id = ?').get(parentId) as
      | { path: string }
      | undefined;
    if (!parent) throw new Error(`Parent folder not found: ${parentId}`);
    return joinPath(parent.path, name);
  }

  /**
   * Ensure all ancestor folders along `path` exist (admin-only, used during
   * member writes so members can create docs under `/users/<bot>` without
   * pre-creating each segment).
   */
  ensureFolderPath(targetPath: string): Folder {
    const normalized = normalizePath(targetPath);
    if (normalized === '/') {
      return this.findFolderByPath('/')!;
    }
    const parts = normalized.slice(1).split('/');
    let parent = this.findFolderByPath('/')!;
    let curPath = '';
    for (const part of parts) {
      curPath += '/' + part;
      let f = this.findFolderByPath(curPath);
      if (!f) {
        const id = crypto.randomUUID();
        const now = nowISO();
        this.db
          .prepare('INSERT INTO folders (id, name, parent_id, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(id, part, parent.id, curPath, now, now);
        f = { id, name: part, parent_id: parent.id, path: curPath, created_at: now, updated_at: now };
      }
      parent = f;
    }
    return parent;
  }

  createFolder(input: FolderCreateInput, cred: Credential): Folder {
    let folderPath: string;
    let parentId: string;
    let name: string;

    if (input.path) {
      folderPath = normalizePath(input.path);
      const segments = folderPath === '/' ? [] : folderPath.slice(1).split('/');
      name = segments[segments.length - 1] || 'root';
      const parentPath = segments.length <= 1 ? '/' : '/' + segments.slice(0, -1).join('/');
      // Auto-create intermediate folders if the caller has write access on
      // any ancestor of the target path. This keeps the create-by-path UX
      // ergonomic without an extra create-each-segment dance.
      if (!canWritePath(cred, folderPath)) {
        throw Object.assign(new Error('forbidden'), { statusCode: 403 });
      }
      const parent = this.ensureFolderPath(parentPath);
      parentId = parent.id;
    } else {
      name = input.name;
      parentId = input.parent_id || 'root';
      folderPath = this.computeFolderPath(parentId, name);
    }

    if (!canWritePath(cred, folderPath)) {
      throw Object.assign(new Error('forbidden'), { statusCode: 403 });
    }

    const existing = this.findFolderByPath(folderPath);
    if (existing) return existing;

    const id = crypto.randomUUID();
    const now = nowISO();
    this.db
      .prepare('INSERT INTO folders (id, name, parent_id, path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, name, parentId, folderPath, now, now);
    return { id, name, parent_id: parentId, path: folderPath, created_at: now, updated_at: now };
  }

  findFolderByPath(path: string): Folder | null {
    const normalized = normalizePath(path);
    const row = this.db.prepare('SELECT * FROM folders WHERE path = ?').get(normalized) as Folder | undefined;
    return row ?? null;
  }

  findFolderById(id: string): Folder | null {
    const row = this.db.prepare('SELECT * FROM folders WHERE id = ?').get(id) as Folder | undefined;
    return row ?? null;
  }

  /** List folders with optional prefix filter, ACL-applied. */
  listFolders(prefix: string | undefined, cred: Credential): Folder[] {
    let rows: Folder[];
    if (prefix) {
      const p = normalizePath(prefix);
      const like = p === '/' ? '%' : p + '%';
      rows = this.db
        .prepare('SELECT * FROM folders WHERE path = ? OR path LIKE ? ORDER BY path')
        .all(p, like) as Folder[];
    } else {
      rows = this.db.prepare('SELECT * FROM folders ORDER BY path').all() as Folder[];
    }
    return rows.filter((f) => canReadPath(cred, f.path));
  }

  getFolderTree(cred: Credential): FolderTreeNode {
    const folders = this.listFolders(undefined, cred);
    const docCounts = this.db
      .prepare('SELECT folder_id, COUNT(*) as count FROM documents GROUP BY folder_id')
      .all() as { folder_id: string; count: number }[];
    const countMap = new Map<string, number>();
    for (const r of docCounts) countMap.set(r.folder_id, r.count);

    const nodeMap = new Map<string, FolderTreeNode>();
    for (const f of folders) {
      nodeMap.set(f.id, {
        id: f.id,
        name: f.name,
        path: f.path,
        children: [],
        document_count: countMap.get(f.id) || 0,
      });
    }

    let root: FolderTreeNode | undefined;
    for (const f of folders) {
      const node = nodeMap.get(f.id)!;
      if (f.parent_id && nodeMap.has(f.parent_id)) {
        nodeMap.get(f.parent_id)!.children.push(node);
      } else if (!f.parent_id || f.id === 'root') {
        root = node;
      }
    }
    return root || { id: 'root', name: 'Root', path: '/', children: [], document_count: 0 };
  }

  deleteFolder(folderIdOrPath: string, cred: Credential): void {
    const folder = this.resolveFolder(folderIdOrPath);
    if (!folder) throw Object.assign(new Error('not_found'), { statusCode: 404 });
    if (folder.id === 'root') throw Object.assign(new Error('cannot_delete_root'), { statusCode: 400 });
    if (!canWritePath(cred, folder.path)) throw Object.assign(new Error('forbidden'), { statusCode: 403 });

    // recurse
    const folderDocs = this.db.prepare('SELECT id FROM documents WHERE folder_id = ?').all(folder.id) as {
      id: string;
    }[];
    for (const doc of folderDocs) {
      this.db.prepare('DELETE FROM memory_favorites WHERE doc_id = ?').run(doc.id);
    }
    this.db.prepare('DELETE FROM documents WHERE folder_id = ?').run(folder.id);
    const children = this.db.prepare('SELECT id FROM folders WHERE parent_id = ?').all(folder.id) as { id: string }[];
    for (const child of children) this.deleteFolder(child.id, cred);
    this.db.prepare('DELETE FROM folders WHERE id = ?').run(folder.id);
  }

  private resolveFolder(idOrPath: string): Folder | null {
    if (idOrPath.startsWith('/')) return this.findFolderByPath(idOrPath);
    return this.findFolderById(idOrPath);
  }

  // ---- Document operations ----

  createDocument(data: DocumentCreateInput, cred: Credential): Document {
    let folderId: string;
    let docPath: string;
    let title = data.title;

    if (data.path) {
      const normalized = normalizePath(data.path);
      const segments = normalized.slice(1).split('/');
      const folderPath = segments.length <= 1 ? '/' : '/' + segments.slice(0, -1).join('/');
      const last = segments[segments.length - 1];
      if (!canWritePath(cred, normalized)) {
        throw Object.assign(new Error('forbidden'), { statusCode: 403 });
      }
      const folder = this.ensureFolderPath(folderPath);
      folderId = folder.id;
      docPath = normalized;
      if (!title) title = last;
    } else {
      folderId = data.folder_id || 'root';
      const folder = this.findFolderById(folderId);
      if (!folder) throw Object.assign(new Error('folder_not_found'), { statusCode: 404 });
      docPath = joinPath(folder.path, slugify(title));
      if (!canWritePath(cred, docPath)) {
        throw Object.assign(new Error('forbidden'), { statusCode: 403 });
      }
    }

    const existing = this.db.prepare('SELECT id FROM documents WHERE path = ?').get(docPath);
    if (existing) {
      throw Object.assign(new Error('already_exists'), { statusCode: 409 });
    }

    const contentType = assertContentType(data.content_type);
    const id = crypto.randomUUID();
    const now = nowISO();
    const tags = JSON.stringify(data.tags || []);
    const shared = data.shared === true;
    this.db
      .prepare(
        'INSERT INTO documents (id, title, folder_id, path, content, content_type, tags, shared, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        id,
        title,
        folderId,
        docPath,
        data.content || '',
        contentType,
        tags,
        shared ? 1 : 0,
        data.created_by || cred.botName,
        now,
        now,
      );

    return {
      id,
      title,
      folder_id: folderId,
      path: docPath,
      content: data.content || '',
      content_type: contentType,
      tags: data.tags || [],
      shared,
      created_by: data.created_by || cred.botName,
      created_at: now,
      updated_at: now,
      access_count: 0,
      last_accessed_at: null,
      collaborators: [],
    };
  }

  getDocument(idOrPath: string, cred: Credential): Document | null {
    const row = (
      idOrPath.startsWith('/')
        ? this.db.prepare('SELECT * FROM documents WHERE path = ?').get(normalizePath(idOrPath))
        : this.db.prepare('SELECT * FROM documents WHERE id = ?').get(idOrPath)
    ) as RawDocRow | undefined;
    if (!row) return null;
    if (!this.canReadDocumentRow(row, cred)) return null;
    const accessedAt = nowISO();
    this.accessTracker.record(row.id, accessedAt);
    const trackedRow = this.accessTracker.apply(row);
    return this.annotateDocument(
      {
        ...rowToDoc(trackedRow),
        collaborators: this.listDocumentCollaboratorsByDocumentId(row.id),
      },
      cred,
    );
  }

  canWriteDocument(idOrPath: string, cred: Credential): boolean {
    return this.canEditDocument(idOrPath, cred);
  }

  canManageDocument(idOrPath: string, cred: Credential): boolean {
    const row = this.resolveDocumentRow(idOrPath);
    return !!row && canWritePath(cred, row.path);
  }

  canEditDocument(idOrPath: string, cred: Credential): boolean {
    const row = this.resolveDocumentRow(idOrPath);
    return !!row && (canWritePath(cred, row.path) || this.credentialCanCollaborate(row.id, cred));
  }

  listDocumentCollaborators(idOrPath: string): string[] {
    const row = this.resolveDocumentRow(idOrPath);
    if (!row) return [];
    return this.listDocumentCollaboratorsByDocumentId(row.id);
  }

  private listDocumentCollaboratorsByDocumentId(documentId: string): string[] {
    return (
      this.db
        .prepare(
          `
          SELECT normalized_agent, principal_type, principal_value
          FROM memory_document_collaborators
          WHERE doc_id = ?
          ORDER BY principal_type, principal_value
        `,
        )
        .all(documentId) as { normalized_agent: string; principal_type?: string; principal_value?: string }[]
    ).map((item) => formatCollaboratorPrincipal(item));
  }

  addDocumentCollaborator(
    idOrPath: string,
    value: string,
    cred: Credential,
    principalType: CollaboratorPrincipalType = 'agent',
  ): string[] {
    const row = this.resolveDocumentRow(idOrPath);
    if (!row) throw Object.assign(new Error('document_not_found'), { statusCode: 404 });
    if (!canWritePath(cred, row.path)) {
      throw Object.assign(new Error('forbidden'), { statusCode: 403 });
    }
    const principal = normalizeCollaboratorPrincipal(principalType, value);
    if (!principal) throw Object.assign(new Error(`${principalType}_required`), { statusCode: 400 });
    this.db
      .prepare(
        `
      INSERT INTO memory_document_collaborators
        (doc_id, normalized_agent, principal_type, principal_value, created_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(doc_id, normalized_agent) DO NOTHING
    `,
      )
      .run(row.id, principal.key, principal.type, principal.value, nowISO());
    return this.listDocumentCollaborators(row.id);
  }

  removeDocumentCollaborator(
    idOrPath: string,
    value: string,
    cred: Credential,
    principalType: CollaboratorPrincipalType = 'agent',
  ): string[] {
    const row = this.resolveDocumentRow(idOrPath);
    if (!row) throw Object.assign(new Error('document_not_found'), { statusCode: 404 });
    if (!canWritePath(cred, row.path)) {
      throw Object.assign(new Error('forbidden'), { statusCode: 403 });
    }
    const principal = normalizeCollaboratorPrincipal(principalType, value);
    if (!principal) throw Object.assign(new Error(`${principalType}_required`), { statusCode: 400 });
    this.db
      .prepare('DELETE FROM memory_document_collaborators WHERE doc_id = ? AND normalized_agent = ?')
      .run(row.id, principal.key);
    return this.listDocumentCollaborators(row.id);
  }

  isDocumentCollaborator(idOrPath: string, agent: string): boolean {
    const normalized = normalizeCollaboratorValue(agent);
    if (!normalized) return false;
    const row = this.resolveDocumentRow(idOrPath);
    if (!row) return false;
    return !!this.db
      .prepare(
        `
        SELECT 1 FROM memory_document_collaborators
        WHERE doc_id = ?
          AND (
            (principal_type = 'agent' AND principal_value = ?)
            OR normalized_agent = ?
          )
      `,
      )
      .get(row.id, normalized, normalized);
  }

  /**
   * Look up a document's path by id or path, without applying any ACL.
   * Returns null when the document doesn't exist.
   *
   * Used by `/api/memory/*` route handlers to short-circuit hidden-path
   * lookups (e.g. `/t5t/*`) without leaking content. Never expose the result
   * to a caller — only use it to decide whether to 404 the request.
   */
  findDocumentPathById(idOrPath: string): string | null {
    const row = (
      idOrPath.startsWith('/')
        ? this.db.prepare('SELECT path FROM documents WHERE path = ?').get(normalizePath(idOrPath))
        : this.db.prepare('SELECT path FROM documents WHERE id = ?').get(idOrPath)
    ) as { path: string } | undefined;
    return row ? row.path : null;
  }

  listDocuments(opts: DocumentListOptions, cred: Credential): DocumentSummary[] {
    const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500);
    const offset = Math.max(opts.offset ?? 0, 0);
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (opts.project?.trim()) {
      const project = opts.project.trim();
      conditions.push(
        `d.id IN (
          SELECT project_tag_doc.id
          FROM documents_fts project_fts
          JOIN documents project_tag_doc ON project_tag_doc.id = project_fts.doc_id
          WHERE documents_fts MATCH ?
            AND EXISTS (
              SELECT 1 FROM json_each(project_tag_doc.tags) tag
              WHERE lower(CAST(tag.value AS TEXT)) = lower(?)
            )
          UNION
          SELECT project_path_doc.id
          FROM documents project_path_doc
          WHERE project_path_doc.path GLOB ?
        )`,
      );
      params.push(buildProjectTagFtsQuery(project), `t5t:${project}`, `/users/*/t5t/${escapeGlobPattern(project)}/*`);
    }

    if (opts.folder_id) {
      const folder = this.findFolderById(opts.folder_id);
      if (!folder || !canReadPath(cred, folder.path)) return [];
      conditions.push('d.folder_id = ?');
      params.push(opts.folder_id);
    } else if (opts.prefix) {
      const prefix = normalizePath(opts.prefix);
      if (prefix !== '/') {
        conditions.push("(d.path = ? OR d.path LIKE ? ESCAPE '\\')");
        params.push(prefix, escapeLikePattern(prefix) + '/%');
      }
    }

    if (opts.before_updated_at && opts.before_id) {
      conditions.push('(d.updated_at < ? OR (d.updated_at = ? AND d.id < ?))');
      params.push(opts.before_updated_at, opts.before_updated_at, opts.before_id);
    }

    const excluded = excludedPathSql(opts.excludePrefixes ?? []);
    const readable = readableDocumentSql(cred);
    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : 'WHERE 1 = 1';
    const rows = this.db
      .prepare(
        `
      SELECT d.id, d.title, d.folder_id, d.path, d.content_type, d.tags, d.shared,
             d.created_by, d.created_at, d.updated_at, d.access_count, d.last_accessed_at
      FROM documents d
      ${where}
      ${excluded.clause}
      ${readable.clause}
      ORDER BY d.updated_at DESC, d.id DESC
      LIMIT ? OFFSET ?
    `,
      )
      .all(...params, ...excluded.params, ...readable.params, limit, offset) as RawDocRow[];

    const docs = rows.map((row) => rowToSummary(this.accessTracker.apply(row)));
    return this.annotateSummaries(docs, cred);
  }

  updateDocument(idOrPath: string, data: DocumentUpdateInput, cred: Credential): Document | null {
    const row = (
      idOrPath.startsWith('/')
        ? this.db.prepare('SELECT * FROM documents WHERE path = ?').get(normalizePath(idOrPath))
        : this.db.prepare('SELECT * FROM documents WHERE id = ?').get(idOrPath)
    ) as RawDocRow | undefined;
    if (!row) return null;
    const managesDocument = canWritePath(cred, row.path);
    if (!managesDocument && !this.credentialCanCollaborate(row.id, cred)) {
      throw Object.assign(new Error('forbidden'), { statusCode: 403 });
    }
    if (!managesDocument && (data.title !== undefined || data.folder_id !== undefined || data.shared !== undefined)) {
      throw Object.assign(new Error('collaborator_cannot_manage_document'), { statusCode: 403 });
    }

    const title = data.title ?? row.title;
    const content = data.content ?? row.content.toString();
    const tags = data.tags ?? parseTags(row.tags);
    const shared = data.shared ?? row.shared === 1;
    const folderId = data.folder_id ?? row.folder_id;
    const contentType =
      data.content_type === undefined
        ? normalizeStoredContentType(row.content_type)
        : assertContentType(data.content_type);

    // A title is presentation metadata, not document identity. Keep the path
    // stable on title edits so saved links do not silently become 404s. An
    // explicit folder move preserves the existing leaf slug.
    let docPath = row.path;
    if (data.folder_id !== undefined && data.folder_id !== row.folder_id) {
      const folder = this.findFolderById(folderId);
      if (!folder) throw Object.assign(new Error('folder_not_found'), { statusCode: 404 });
      const pathSegments = row.path.split('/');
      const existingLeaf = pathSegments[pathSegments.length - 1] || slugify(row.title);
      docPath = joinPath(folder.path, existingLeaf);
      if (!canWritePath(cred, docPath)) {
        throw Object.assign(new Error('forbidden'), { statusCode: 403 });
      }
    }

    const now = nowISO();
    this.db
      .prepare(
        'UPDATE documents SET title = ?, content = ?, content_type = ?, tags = ?, shared = ?, folder_id = ?, path = ?, updated_at = ? WHERE id = ?',
      )
      .run(title, content, contentType, JSON.stringify(tags), shared ? 1 : 0, folderId, docPath, now, row.id);
    const trackedRow = this.accessTracker.apply(row);

    return this.annotateDocument(
      {
        id: row.id,
        title,
        folder_id: folderId,
        path: docPath,
        content,
        content_type: contentType,
        tags,
        shared,
        created_by: row.created_by,
        created_at: row.created_at,
        updated_at: now,
        access_count: trackedRow.access_count ?? 0,
        last_accessed_at: trackedRow.last_accessed_at ?? null,
        collaborators: this.listDocumentCollaborators(row.id),
      },
      cred,
    );
  }

  deleteDocument(idOrPath: string, cred: Credential): boolean {
    const row = (
      idOrPath.startsWith('/')
        ? this.db.prepare('SELECT id, path FROM documents WHERE path = ?').get(normalizePath(idOrPath))
        : this.db.prepare('SELECT id, path FROM documents WHERE id = ?').get(idOrPath)
    ) as { id: string; path: string } | undefined;
    if (!row) return false;
    if (!canWritePath(cred, row.path)) {
      throw Object.assign(new Error('forbidden'), { statusCode: 403 });
    }
    this.db.prepare('DELETE FROM memory_favorites WHERE doc_id = ?').run(row.id);
    const result = this.db.prepare('DELETE FROM documents WHERE id = ?').run(row.id);
    return result.changes > 0;
  }

  listFavoriteDocuments(opts: { limit?: number; offset?: number }, cred: Credential): DocumentSummary[] {
    const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
    const offset = Math.max(opts.offset ?? 0, 0);
    const rows = this.db
      .prepare(
        `
      SELECT d.id, d.title, d.folder_id, d.path, d.content_type, d.tags, d.shared, d.created_by,
             d.created_at, d.updated_at, d.access_count, d.last_accessed_at, f.starred_at
      FROM memory_favorites f
      JOIN documents d ON d.id = f.doc_id
      WHERE f.owner = ?
      ORDER BY f.starred_at DESC
      LIMIT ? OFFSET ?
    `,
      )
      .all(favoriteOwner(cred), limit, offset) as (RawDocRow & { starred_at: string })[];

    return rows
      .filter((r) => this.canReadDocumentRow(r, cred))
      .map((r) => ({
        ...rowToSummary(this.accessTracker.apply(r)),
        starred: true,
        starred_at: r.starred_at,
      }));
  }

  starDocument(idOrPath: string, cred: Credential): DocumentSummary | null {
    const row = this.resolveDocumentRow(idOrPath);
    if (!row) return null;
    if (!this.canReadDocumentRow(row, cred)) return null;
    const starredAt = nowISO();
    this.db
      .prepare(
        `
      INSERT INTO memory_favorites (owner, doc_id, starred_at)
      VALUES (?, ?, ?)
      ON CONFLICT(owner, doc_id) DO UPDATE SET starred_at = excluded.starred_at
    `,
      )
      .run(favoriteOwner(cred), row.id, starredAt);
    return { ...rowToSummary(this.accessTracker.apply(row)), starred: true, starred_at: starredAt };
  }

  unstarDocument(idOrPath: string, cred: Credential): DocumentSummary | null {
    const row = this.resolveDocumentRow(idOrPath);
    if (!row) return null;
    if (!this.canReadDocumentRow(row, cred)) return null;
    this.db.prepare('DELETE FROM memory_favorites WHERE owner = ? AND doc_id = ?').run(favoriteOwner(cred), row.id);
    return { ...rowToSummary(this.accessTracker.apply(row)), starred: false, starred_at: null };
  }

  searchDocuments(query: string, limit: number, cred: Credential, opts: SearchOptions = {}): SearchResult[] {
    const mode = opts.mode || 'hybrid';
    const resultLimit = clampSearchLimit(limit);
    const offset = Math.max(0, Math.floor(opts.offset ?? 0) || 0);
    // The candidate pool must cover the whole requested window (offset + limit);
    // slicing to the window happens after ranking.
    const fetchLimit = candidateLimit(offset + resultLimit);
    const excluded = opts.excludePrefixes ?? [];

    if (mode === 'keyword') {
      const results = this.searchKeywordDocuments(query, fetchLimit, cred, excluded);
      return this.annotateSearchResults(results.slice(offset, offset + resultLimit), cred);
    }

    // Semantic and hybrid search share one expanded FTS candidate query. The
    // previous hybrid path ran a common query twice (exact + expanded), which
    // doubled the synchronous SQLite work and could block every Core route.
    const queryTokens = tokenizeSearchText(query);
    const expandedTokens = expandSearchTokens(queryTokens);
    if (expandedTokens.length === 0) return [];
    const rows = this.searchRankedCandidates(buildFtsOrQuery(expandedTokens), fetchLimit, cred, excluded);
    const results = this.rankSemanticCandidates(query, queryTokens, expandedTokens, rows, mode);
    return this.annotateSearchResults(results.slice(offset, offset + resultLimit), cred);
  }

  private searchKeywordDocuments(
    query: string,
    limit: number,
    cred: Credential,
    excludePrefixes: readonly string[] = [],
  ): SearchResult[] {
    const rows = this.searchRankedCandidates(escapeFts5Query(query), limit, cred, excludePrefixes);
    rows.sort(compareRankedCandidates);
    return rows.map((row, index) => searchRowToResult(row, 'keyword', 1000 - index));
  }

  /**
   * Let FTS5 consume its native rank order and stop after a bounded candidate
   * window. ACL and hidden-prefix predicates stay inside the same SQL query so
   * unreadable matches cannot consume that window. Richer product ranking is
   * intentionally done only across these candidates in JavaScript.
   */
  private searchRankedCandidates(
    ftsQuery: string,
    limit: number,
    cred: Credential,
    excludePrefixes: readonly string[] = [],
  ): RawSearchRow[] {
    const excluded = excludedPathSql(excludePrefixes);
    const readable = readableDocumentSql(cred);
    const rows = this.db
      .prepare(
        `
      SELECT d.id, d.title, d.path, d.content_type, d.tags, d.shared, d.created_by, d.updated_at,
             d.access_count, d.last_accessed_at,
             rank AS fts_rank,
             snippet(documents_fts, 1, '<mark>', '</mark>', '...', 32) AS snippet
      FROM documents_fts fts
      JOIN documents d ON d.id = fts.doc_id
      WHERE documents_fts MATCH ?
      ${excluded.clause}
      ${readable.clause}
      ORDER BY rank
      LIMIT ?
    `,
      )
      .all(ftsQuery, ...excluded.params, ...readable.params, limit) as RawSearchRow[];
    return rows.map((row) => this.accessTracker.apply(row));
  }

  private rankSemanticCandidates(
    query: string,
    queryTokens: string[],
    expandedTokens: string[],
    rows: RawSearchRow[],
    mode: 'semantic' | 'hybrid',
  ): SearchResult[] {
    return rows
      .map((r, index) => {
        const snippet = r.snippet || '';
        const plainSnippet = snippet.replace(/<\/?mark>/g, '');
        const exactMatch = mode === 'hybrid' && candidateContainsQueryTokens(queryTokens, r, plainSnippet);
        const semantic = semanticScore(query, queryTokens, expandedTokens, r, plainSnippet);
        // Exact-looking candidates retain the old hybrid preference. The tiny
        // rank fraction is only a stable tie-breaker; access/recency reranking
        // still happens across the bounded candidate set.
        const rankFraction = rows.length > 0 ? (rows.length - index) / rows.length / 1000 : 0;
        return searchRowToResult(
          r,
          exactMatch ? 'hybrid' : 'semantic',
          semantic + (exactMatch ? 1000 : 0) + rankFraction,
        );
      })
      .filter((r) => (r.score || 0) > 0)
      .sort(compareSearchResults);
  }

  getStats(): { document_count: number; folder_count: number } {
    const docCount = (this.db.prepare('SELECT COUNT(*) as count FROM documents').get() as { count: number }).count;
    const folderCount = (this.db.prepare('SELECT COUNT(*) as count FROM folders').get() as { count: number }).count;
    return { document_count: docCount, folder_count: folderCount };
  }

  /** Accessible namespace roots — for diagnostics + manifest. */
  accessibleRoots(cred: Credential): string[] {
    return readableRoots(cred);
  }

  private resolveDocumentRow(idOrPath: string): RawDocRow | null {
    const row = (
      idOrPath.startsWith('/')
        ? this.db.prepare('SELECT * FROM documents WHERE path = ?').get(normalizePath(idOrPath))
        : this.db.prepare('SELECT * FROM documents WHERE id = ?').get(idOrPath)
    ) as RawDocRow | undefined;
    return row ?? null;
  }

  private canReadDocumentRow(row: Pick<RawDocRow, 'id' | 'path' | 'shared'>, cred: Credential): boolean {
    return canReadDoc(cred, row.path, row.shared === 1) || this.credentialCanCollaborate(row.id, cred);
  }

  private credentialCanCollaborate(idOrPath: string, cred: Credential): boolean {
    const row = this.resolveDocumentRow(idOrPath);
    if (!row) return false;
    const agent = normalizeCollaboratorValue(cred.botName);
    const user = normalizeCollaboratorValue(cred.ownerName);
    if (!agent && !user) return false;
    return !!this.db
      .prepare(
        `
        SELECT 1 FROM memory_document_collaborators
        WHERE doc_id = ?
          AND (
            (principal_type = 'agent' AND principal_value = ?)
            OR normalized_agent = ?
            OR (principal_type = 'user' AND principal_value = ?)
          )
      `,
      )
      .get(row.id, agent, agent, user);
  }

  private favoriteMap(ids: string[], cred: Credential): Map<string, string> {
    if (ids.length === 0) return new Map();
    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(`SELECT doc_id, starred_at FROM memory_favorites WHERE owner = ? AND doc_id IN (${placeholders})`)
      .all(favoriteOwner(cred), ...ids) as { doc_id: string; starred_at: string }[];
    return new Map(rows.map((r) => [r.doc_id, r.starred_at]));
  }

  private annotateDocument<T extends { id: string }>(
    doc: T,
    cred: Credential,
  ): T & { starred: boolean; starred_at: string | null } {
    const starredAt = this.favoriteMap([doc.id], cred).get(doc.id) ?? null;
    return { ...doc, starred: !!starredAt, starred_at: starredAt };
  }

  private annotateSummaries<T extends { id: string }>(
    docs: T[],
    cred: Credential,
  ): Array<T & { starred: boolean; starred_at: string | null }> {
    const favorites = this.favoriteMap(
      docs.map((d) => d.id),
      cred,
    );
    return docs.map((d) => {
      const starredAt = favorites.get(d.id) ?? null;
      return { ...d, starred: !!starredAt, starred_at: starredAt };
    });
  }

  private annotateSearchResults(results: SearchResult[], cred: Credential): SearchResult[] {
    return this.annotateSummaries(results, cred);
  }
}

interface RawDocRow {
  id: string;
  title: string;
  folder_id: string;
  path: string;
  content: Buffer | string;
  content_type?: string | null;
  tags: string;
  shared: 0 | 1;
  created_by: string;
  created_at: string;
  updated_at: string;
  access_count?: number | null;
  last_accessed_at?: string | null;
}

interface RawSearchRow {
  id: string;
  title: string;
  path: string;
  content_type?: string | null;
  tags: string;
  shared: 0 | 1;
  created_by: string;
  updated_at: string;
  access_count?: number | null;
  last_accessed_at?: string | null;
  fts_rank: number;
  snippet: string | null;
}

function searchRowToResult(row: RawSearchRow, matchType: SearchMode, score: number): SearchResult {
  return {
    id: row.id,
    title: row.title,
    path: row.path,
    content_type: normalizeStoredContentType(row.content_type),
    snippet: row.snippet || '',
    tags: parseTags(row.tags),
    shared: row.shared === 1,
    created_by: row.created_by || '',
    updated_at: row.updated_at,
    access_count: row.access_count ?? 0,
    last_accessed_at: row.last_accessed_at ?? null,
    match_type: matchType,
    score,
  };
}

function candidateContainsQueryTokens(queryTokens: string[], row: RawSearchRow, snippet: string): boolean {
  if (queryTokens.length === 0) return false;
  const tokens = new Set(tokenizeSearchText(`${row.title}\n${row.path}\n${parseTags(row.tags).join(' ')}\n${snippet}`));
  return queryTokens.every((token) => tokens.has(token));
}

function compareRankedCandidates(a: RawSearchRow, b: RawSearchRow): number {
  if (a.fts_rank !== b.fts_rank) return a.fts_rank - b.fts_rank;
  const accessDiff = (b.access_count || 0) - (a.access_count || 0);
  if (accessDiff !== 0) return accessDiff;
  const aAccessed = a.last_accessed_at ? Date.parse(a.last_accessed_at) || 0 : 0;
  const bAccessed = b.last_accessed_at ? Date.parse(b.last_accessed_at) || 0 : 0;
  if (bAccessed !== aAccessed) return bAccessed - aAccessed;
  return (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0);
}

function semanticScore(
  query: string,
  queryTokens: string[],
  expandedTokens: string[],
  row: RawSearchRow,
  content: string,
): number {
  const titleTokens = new Set(tokenizeSearchText(row.title));
  const pathTokens = new Set(tokenizeSearchText(row.path));
  const tagTokens = new Set(tokenizeSearchText(parseTags(row.tags).join(' ')));
  const contentTokens = new Set(tokenizeSearchText(content));
  const exactQuery = query.trim().toLowerCase();
  const haystack = `${row.title}\n${row.path}\n${parseTags(row.tags).join(' ')}\n${content}`.toLowerCase();
  let score = 0;

  if (exactQuery && haystack.includes(exactQuery)) score += 20;

  for (const token of queryTokens) {
    if (titleTokens.has(token)) score += 8;
    if (pathTokens.has(token)) score += 6;
    if (tagTokens.has(token)) score += 5;
    if (contentTokens.has(token)) score += 4;
  }
  for (const token of expandedTokens) {
    if (queryTokens.includes(token)) continue;
    if (titleTokens.has(token)) score += 4;
    if (pathTokens.has(token)) score += 3;
    if (tagTokens.has(token)) score += 3;
    if (contentTokens.has(token)) score += 2;
  }

  score += Math.min(row.access_count ?? 0, 20) * 0.5;
  return score;
}

function compareSearchResults(a: SearchResult, b: SearchResult): number {
  const scoreDiff = (b.score || 0) - (a.score || 0);
  if (scoreDiff !== 0) return scoreDiff;
  const accessDiff = (b.access_count || 0) - (a.access_count || 0);
  if (accessDiff !== 0) return accessDiff;
  const aAccessed = a.last_accessed_at ? Date.parse(a.last_accessed_at) || 0 : 0;
  const bAccessed = b.last_accessed_at ? Date.parse(b.last_accessed_at) || 0 : 0;
  if (bAccessed !== aAccessed) return bAccessed - aAccessed;
  return (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0);
}

function normalizeStoredContentType(value: string | null | undefined): ContentType {
  return isAllowedContentType(value) ? value : DEFAULT_CONTENT_TYPE;
}

function favoriteOwner(cred: Credential): string {
  return cred.botName;
}

type CollaboratorPrincipalType = 'agent' | 'user';

function normalizeCollaboratorValue(value: string): string {
  return (value || '').trim().toLowerCase();
}

function normalizeCollaboratorPrincipal(
  type: CollaboratorPrincipalType,
  value: string,
): { type: CollaboratorPrincipalType; value: string; key: string } | null {
  const normalized = normalizeCollaboratorValue(value);
  if (!normalized) return null;
  return { type, value: normalized, key: type === 'agent' ? normalized : `user:${normalized}` };
}

function formatCollaboratorPrincipal(row: {
  normalized_agent: string;
  principal_type?: string;
  principal_value?: string;
}): string {
  const type = row.principal_type === 'user' ? 'user' : 'agent';
  const value = normalizeCollaboratorValue(row.principal_value || row.normalized_agent.replace(/^user:/, ''));
  if (!value) return row.normalized_agent;
  return type === 'user' ? `user:${value}` : value;
}

function rowToSummary(row: RawDocRow): DocumentSummary {
  return {
    id: row.id,
    title: row.title,
    folder_id: row.folder_id,
    path: row.path,
    content_type: normalizeStoredContentType(row.content_type),
    tags: parseTags(row.tags),
    shared: row.shared === 1,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    access_count: row.access_count ?? 0,
    last_accessed_at: row.last_accessed_at ?? null,
  };
}

function rowToDoc(row: RawDocRow): Document {
  return {
    id: row.id,
    title: row.title,
    folder_id: row.folder_id,
    path: row.path,
    content: row.content?.toString() ?? '',
    content_type: normalizeStoredContentType(row.content_type),
    tags: parseTags(row.tags),
    shared: row.shared === 1,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    access_count: row.access_count ?? 0,
    last_accessed_at: row.last_accessed_at ?? null,
    collaborators: [],
  };
}
