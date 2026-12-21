import * as http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import type { Logger } from 'pino';
import { CredentialsStore } from './auth/credentials-store.js';
import type { Credential } from './auth/credentials.js';
import { authenticate, authenticateWeb, extractBearer, isAuthFailure } from './auth/auth-middleware.js';
import { MemoryStore, ALLOWED_CONTENT_TYPES } from './memory/memory-store.js';
import { MemoryAssetStore } from './memory/memory-assets.js';
import { MemorySiteStore } from './memory/memory-sites.js';
import { resolveMp4ForServing } from './memory/mp4-faststart.js';
import {
  InlineMemoryAssetCache,
  inlineAssetTokenId,
  inlineDocumentVersion,
  rewriteInlineMediaDataUris,
} from './memory/inline-memory-assets.js';
import {
  HTML_DOC_CONTENT_CSP,
  HTML_SITE_CONTENT_CSP,
  prepareIframeHtmlDocument,
  prepareSiteHtmlDocument,
} from './memory/html-doc-content.js';
import { SkillStore } from './skills/skill-store.js';
import { AgentStore } from './agents/agent-store.js';
import { InboxStore } from './agents/inbox-store.js';
import { ChatStore } from './chat/chat-store.js';
import type { ChatRun, ChatRunEvent, ChatRunPresentation } from './chat/chat-types.js';
import { T5tStore } from './t5t/t5t-store.js';
import { loadT5tFolderIds } from './t5t/folder-ids.js';
import { AuditLog, createDefaultAuditLog, type AuditOp } from './observability/audit-log.js';
import * as memoryRoutes from './memory/memory-routes.js';
import * as skillRoutes from './skills/skill-routes.js';
import * as agentRoutes from './agents/agent-routes.js';
import * as inboxRoutes from './agents/inbox-routes.js';
import * as chatRoutes from './chat/chat-routes.js';
import { ChatEventHub } from './chat/chat-events.js';
import * as busRoutes from './bus/bus-routes.js';
import * as messageRoutes from './bus/message-routes.js';
import { MessageStore } from './bus/message-store.js';
import { BusEventHub } from './bus/event-hub.js';
import { LegacyUsageStore } from './bus/legacy-usage-store.js';
import type { LegacyUsageCategory } from './bus/legacy-usage-store.js';
import { ProjectionAuditStore } from './bus/projection-audit-store.js';
import { createCoreChatDeliveryControl, type CoreChatDeliveryControl } from './bus/core-chat-delivery.js';
import * as t5tRoutes from './t5t/t5t-routes.js';
import * as t5tWebOps from './t5t/web-ops-routes.js';
import { ProjectManagementStore } from './pm/pm-store.js';
import * as pmRoutes from './pm/pm-routes.js';
import * as adminRoutes from './admin/admin-routes.js';
import * as webRoutes from './web/web-routes.js';
import { WebTokenStore } from './web/web-token-store.js';
import { name as pkgName, version as pkgVersion } from './pkg-meta.js';

export interface ServerOptions {
  port: number;
  /**
   * Bind address. Defaults to '127.0.0.1' so the server is only reachable
   * locally (or via a reverse proxy you put in front of it). Set explicitly to
   * '0.0.0.0' for dev/test on remote hosts.
   */
  host?: string;
  dataDir: string;
  instanceName?: string;
  /**
   * If set, GET requests whose Host header matches this value fall through to
   * static file serving from `packages/server/static/` (SPA Web UI). When
   * unset, the SPA is served on any Host (bound to 127.0.0.1 by default).
   */
  uiHost?: string;
  /**
   * Optional comma-separated email whitelist for authenticated reverse-proxy
   * headers (`X-Forwarded-Email`). When empty/undefined (Personal Edition
   * default), only Bearer token auth is accepted.
   */
  uiAllowedEmails?: string[];
  logger: Logger;
  /** Grace period before remaining HTTP connections are force-closed. */
  shutdownTimeoutMs?: number;
}

export interface ServerHandle {
  server: http.Server;
  db: Database.Database;
  credentialsStore: CredentialsStore;
  memoryStore: MemoryStore;
  memoryAssetStore: MemoryAssetStore;
  memorySiteStore: MemorySiteStore;
  skillStore: SkillStore;
  agentStore: AgentStore;
  inboxStore: InboxStore;
  messageStore: MessageStore;
  chatStore: ChatStore;
  legacyUsageStore: LegacyUsageStore;
  projectionAuditStore: ProjectionAuditStore;
  t5tStore: T5tStore;
  auditLog: AuditLog;
  startedAt: number;
  close(): Promise<void>;
}

const MAX_BODY_SIZE = 10 * 1024 * 1024;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 8_000;
const FORCED_SHUTDOWN_SETTLE_MS = 1_000;
const DEFAULT_MAX_MEMORY_ASSET_SIZE = 1024 * 1024 * 1024;
const MEMORY_ASSET_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
// Quantize token expiry to a 6-hour bucket so the same asset/site yields the
// SAME signed URL (and browser-cache key) throughout the workday. Validity is
// always 6–12 hours, never near the 0-min expiry edge.
const MEMORY_ASSET_TOKEN_QUANTUM_MS = 6 * 60 * 60 * 1000;
const ASSET_STREAM_HIGH_WATER_MARK = 512 * 1024;
const PREPARED_HTML_CACHE_MAX_ENTRIES = 96;
const PREPARED_HTML_CACHE_MAX_BYTES = 48 * 1024 * 1024;

function jsonResponse(res: http.ServerResponse, status: number, body: unknown): void {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(json);
}

class PayloadTooLargeError extends Error {
  statusCode = 413;
  constructor() {
    super('payload_too_large');
  }
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      total += chunk.length;
      if (total > MAX_BODY_SIZE) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return reject(new PayloadTooLargeError());
      resolve(Buffer.concat(chunks).toString());
    });
    req.on('error', reject);
  });
}

function readRawBody(req: http.IncomingMessage, maxBytes = MAX_BODY_SIZE): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      total += chunk.length;
      if (total > maxBytes) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return reject(new PayloadTooLargeError());
      resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

async function parseJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readBody(req);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw Object.assign(new Error('invalid_json'), { statusCode: 400 });
  }
}

const STATIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'static');

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.sh': 'text/x-shellscript; charset=utf-8',
  '.tgz': 'application/gzip',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

function hasTraversal(pathname: string): boolean {
  // After URL decode, reject any '..' path segment.
  return pathname.split('/').some((seg) => seg === '..');
}

function serveStaticFile(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  absPath: string,
  isImmutableAsset: boolean,
  method: string = 'GET',
): boolean {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(absPath);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;

  const ext = path.extname(absPath).toLowerCase();
  const mime = STATIC_MIME[ext] || 'application/octet-stream';
  const isIconAsset = ext === '.ico' || ext === '.png' || ext === '.svg';
  const cacheControl = isImmutableAsset
    ? 'public, max-age=31536000, immutable'
    : isIconAsset
      ? 'public, max-age=604800'
      : 'no-cache';
  const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;

  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, {
      ETag: etag,
      'Cache-Control': cacheControl,
    });
    res.end();
    return true;
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Cache-Control': cacheControl,
    ETag: etag,
  });
  if (method === 'HEAD') {
    res.end();
    return true;
  }
  const stream = fs.createReadStream(absPath);
  // The file can become unreadable or vanish after the stat above; without a listener the
  // stream's 'error' event is thrown as an uncaught exception and takes the server down.
  stream.on('error', () => res.destroy());
  stream.pipe(res);
  return true;
}

function quantizedAssetTokenExpiry(): number {
  return (
    Math.floor(Date.now() / MEMORY_ASSET_TOKEN_QUANTUM_MS) * MEMORY_ASSET_TOKEN_QUANTUM_MS +
    MEMORY_ASSET_TOKEN_TTL_MS
  );
}

function siteTokenId(documentId: string): string {
  return `site:${documentId}`;
}

function buildSiteLaunchUrl(documentId: string, entryFile: string, secret: Buffer): string {
  const token = signMemoryAssetToken(secret, siteTokenId(documentId), quantizedAssetTokenExpiry());
  const encodedEntry = entryFile
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `/api/memory/sites/${encodeURIComponent(documentId)}/t/${encodeURIComponent(token)}/${encodedEntry}`;
}

async function serveMemoryAsset(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  asset: { file_path: string; filename: string; content_type: string; byte_size: number; sha256?: string },
  method: string,
  rangeHeader?: string,
  extraHeaders?: Record<string, string>,
): Promise<void> {
  const contentType =
    asset.content_type || STATIC_MIME[path.extname(asset.filename).toLowerCase()] || 'application/octet-stream';

  let servePath = asset.file_path;
  let serveSize = asset.byte_size;
  if (contentType === 'video/mp4') {
    const resolved = await resolveMp4ForServing(asset.file_path, asset.byte_size);
    servePath = resolved.path;
    serveSize = resolved.size;
  }

  const etag = asset.sha256 ? `"${asset.sha256.slice(0, 24)}"` : undefined;
  const baseHeaders: Record<string, string | number> = {
    'Content-Type': contentType,
    'Cache-Control': 'private, max-age=86400, immutable',
    'Accept-Ranges': 'bytes',
    ...(etag ? { ETag: etag } : {}),
    ...(extraHeaders ?? {}),
  };

  if (etag && !rangeHeader) {
    const ifNoneMatch = Array.isArray(req.headers['if-none-match'])
      ? req.headers['if-none-match'][0]
      : req.headers['if-none-match'];
    if (ifNoneMatch === etag) {
      res.writeHead(304, baseHeaders);
      res.end();
      return;
    }
  }

  const streamFile = (opts?: { start?: number; end?: number }) => {
    const stream = fs.createReadStream(servePath, {
      ...opts,
      highWaterMark: ASSET_STREAM_HIGH_WATER_MARK,
    });
    res.on('close', () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      if (!res.writableEnded) res.end();
    });
    stream.pipe(res);
  };

  if (rangeHeader) {
    const range = parseByteRange(rangeHeader, serveSize);
    if (!range) {
      res.writeHead(416, {
        ...baseHeaders,
        'Content-Range': `bytes */${serveSize}`,
        'Content-Length': 0,
      });
      res.end();
      return;
    }
    const contentLength = range.end - range.start + 1;
    res.writeHead(206, {
      ...baseHeaders,
      'Content-Length': contentLength,
      'Content-Range': `bytes ${range.start}-${range.end}/${serveSize}`,
    });
    if (method === 'HEAD') {
      res.end();
      return;
    }
    streamFile({ start: range.start, end: range.end });
    return;
  }

  const headers: Record<string, string | number> = {
    ...baseHeaders,
    'Content-Length': serveSize,
  };
  res.writeHead(200, headers);
  if (method === 'HEAD') {
    res.end();
    return;
  }
  streamFile();
}

function memoryAssetTokenSecret(dataDir: string): Buffer {
  const envSecret = process.env.METABOT_MEMORY_ASSET_TOKEN_SECRET;
  if (envSecret) return crypto.createHash('sha256').update(envSecret).digest();
  const secretPath = path.join(dataDir, 'memory-asset-token-secret');
  try {
    const existing = fs.readFileSync(secretPath);
    if (existing.length > 0) return crypto.createHash('sha256').update(existing).digest();
  } catch {
    // Generate below.
  }
  const secret = crypto.randomBytes(32);
  fs.writeFileSync(secretPath, secret.toString('base64url'), { flag: 'wx', mode: 0o600 });
  return crypto.createHash('sha256').update(secret).digest();
}

function signMemoryAssetToken(secret: Buffer, assetId: string, expiresAt: number): string {
  const payload = `${assetId}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${expiresAt}.${sig}`;
}

function verifyMemoryAssetToken(secret: Buffer, assetId: string, token: string | null): boolean {
  if (!token) return false;
  const [rawExpiresAt, sig] = token.split('.', 2);
  if (!rawExpiresAt || !sig) return false;
  const expiresAt = Number(rawExpiresAt);
  if (!Number.isSafeInteger(expiresAt) || expiresAt < Date.now()) return false;
  const expected = signMemoryAssetToken(secret, assetId, expiresAt).split('.')[1]!;
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function withSignedMemoryAssetUrls(body: unknown, secret: Buffer): unknown {
  if (!body || typeof body !== 'object') return body;
  const doc = body as { id?: unknown; updated_at?: unknown; content?: unknown; content_type?: unknown };
  if (doc.content_type !== 'text/html' || typeof doc.content !== 'string') return body;
  // Quantized expiry → stable signed URLs within the 30-min bucket → the
  // browser cache survives page revisits instead of being busted by a fresh
  // Date.now()+TTL token on every fetch.
  const expiresAt =
    Math.floor(Date.now() / MEMORY_ASSET_TOKEN_QUANTUM_MS) * MEMORY_ASSET_TOKEN_QUANTUM_MS + MEMORY_ASSET_TOKEN_TTL_MS;
  let content = doc.content.replace(
    /(\/api\/memory\/assets\/([^/"' <>)]+)\/[^"' <>)?]+)(?:\?[^"' <>)]*)?/g,
    (full, assetPath: string, rawAssetId: string) => {
      const assetId = decodeURIComponent(rawAssetId);
      const token = signMemoryAssetToken(secret, assetId, expiresAt);
      return `${assetPath}?asset_token=${encodeURIComponent(token)}`;
    },
  );
  if (typeof doc.id === 'string' && typeof doc.updated_at === 'string') {
    const version = inlineDocumentVersion(doc.updated_at);
    content = rewriteInlineMediaDataUris(content, ({ index, extension }) => {
      const tokenId = inlineAssetTokenId(doc.id as string, index, version);
      const token = signMemoryAssetToken(secret, tokenId, expiresAt);
      return `/api/memory/inline-assets/${encodeURIComponent(doc.id as string)}/${index}/inline-media-${index + 1}.${extension}?version=${encodeURIComponent(version)}&asset_token=${encodeURIComponent(token)}`;
    }).content;
  }
  return { ...doc, content };
}

function parseByteRange(header: string, size: number): { start: number; end: number } | null {
  if (size <= 0) return null;
  const match = header.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;

  let start: number;
  let end: number;
  if (!rawStart) {
    const suffixLength = Number(rawEnd);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return null;
    start = Math.max(size - suffixLength, 0);
    end = size - 1;
  } else {
    start = Number(rawStart);
    if (!Number.isSafeInteger(start) || start < 0 || start >= size) return null;
    end = rawEnd ? Number(rawEnd) : size - 1;
    if (!Number.isSafeInteger(end) || end < start) return null;
    end = Math.min(end, size - 1);
  }
  return { start, end };
}

function maxMemoryAssetBytes(): number {
  const raw = Number(process.env.METABOT_MEMORY_ASSET_MAX_BYTES || '');
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MAX_MEMORY_ASSET_SIZE;
}

/**
 * Try to serve a static file (or SPA fallback to index.html) from STATIC_DIR.
 * Returns true if a response was sent (including a 404 when index.html is
 * missing and the path didn't resolve). Returns false only if the caller
 * should treat this as "no UI configured / not eligible" and continue with
 * normal API routing.
 */
function tryServeStatic(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): boolean {
  if (hasTraversal(pathname)) {
    jsonResponse(res, 400, { error: 'bad_path' });
    return true;
  }

  // Normalize: strip leading slash; collapse '' to 'index.html'
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const absRequested = path.join(STATIC_DIR, rel);
  // Defense-in-depth: ensure resolved path stays within STATIC_DIR.
  const resolved = path.resolve(absRequested);
  if (resolved !== STATIC_DIR && !resolved.startsWith(STATIC_DIR + path.sep)) {
    jsonResponse(res, 400, { error: 'bad_path' });
    return true;
  }

  // Defense-in-depth: the distribution subtrees (cli/, install/) are reserved
  // for the token-gated handlers. Never serve them via this anonymous UI-host
  // static path — even if a slash-variant slipped past the gate's path match,
  // it must not be retrievable here.
  const cliRoot = path.join(STATIC_DIR, 'cli');
  const installRoot = path.join(STATIC_DIR, 'install');
  if (
    resolved === cliRoot ||
    resolved.startsWith(cliRoot + path.sep) ||
    resolved === installRoot ||
    resolved.startsWith(installRoot + path.sep)
  ) {
    jsonResponse(res, 404, { error: 'not_found' });
    return true;
  }

  const isImmutable = pathname.startsWith('/assets/');
  if (serveStaticFile(req, res, resolved, isImmutable)) return true;

  // SPA fallback → index.html (no-cache + ETag 304).
  const indexPath = path.join(STATIC_DIR, 'index.html');
  if (serveStaticFile(req, res, indexPath, false)) return true;

  jsonResponse(res, 404, { error: 'ui_not_installed' });
  return true;
}

function corePublicBaseUrl(): string {
  const raw = process.env.METABOT_CORE_URL || 'http://localhost:9200';
  return raw.replace(/\/+$/, '');
}

function legacyUsageCategoryForRequest(req: http.IncomingMessage, cred: Credential): LegacyUsageCategory {
  const raw = req.headers['x-metabot-legacy-usage-category'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (cred.role === 'admin' && value === 'smoke') return 'smoke';
  return 'user';
}

async function deliverChatRunToAgent(
  agentStore: AgentStore,
  inboxStore: InboxStore,
  logger: Logger,
  run: {
    id: string;
    conversationId: string;
    triggerMessageId: string;
    targetAgentRef: string;
    prompt: string;
    engine?: string | null;
    model?: string | null;
    presentation?: ChatRunPresentation | null;
  },
  coreChatDelivery: CoreChatDeliveryControl,
  legacyUsageStore?: LegacyUsageStore,
): Promise<void> {
  const agent = agentStore.getByName(run.targetAgentRef);
  if (!agent) {
    logger.warn({ runId: run.id, targetAgentRef: run.targetAgentRef }, 'chat run target agent unavailable');
    return;
  }
  if (coreChatDelivery.getMode() === 'bus-only') {
    logger.info({ runId: run.id, targetAgentRef: run.targetAgentRef }, 'chat run left for bus-native lease delivery');
    return;
  }
  try {
    const request = {
      runId: run.id,
      conversationId: run.conversationId,
      triggerMessageId: run.triggerMessageId,
      targetBot: run.targetAgentRef,
      prompt: run.prompt,
      engine: run.engine,
      model: run.model,
      ...(run.presentation ? { presentation: run.presentation } : {}),
      eventCallbackUrl: `${corePublicBaseUrl()}/api/chat/runs/${encodeURIComponent(run.id)}/events`,
      userId: 'metabot-core-chat',
    };
    const message = inboxStore.enqueue({
      targetBot: run.targetAgentRef,
      chatId: `core-chat:${run.conversationId}`,
      fromBot: null,
      fromOwner: 'metabot-core',
      fromCredentialId: 'metabot-core-system',
      content: JSON.stringify({
        type: 'core-chat-run',
        request,
      }),
    });
    logger.info(
      { runId: run.id, targetAgentRef: run.targetAgentRef, inboxMessageId: message.id },
      'chat run enqueued for bridge relay',
    );
    legacyUsageStore?.record('core_chat', 'core_chat_inbox_enqueue', 'system');
  } catch (err) {
    logger.warn({ err, runId: run.id, targetAgentRef: run.targetAgentRef }, 'chat run delivery failed');
  }
}

function deliverChatControlToAgent(
  inboxStore: InboxStore,
  logger: Logger,
  control: {
    runId: string;
    targetAgentRef: string;
    action: 'answer' | 'cancel';
    toolUseId?: string;
    answer?: string;
  },
): void {
  try {
    const message = inboxStore.enqueue({
      targetBot: control.targetAgentRef,
      chatId: `core-chat-control:${control.runId}`,
      fromBot: null,
      fromOwner: 'metabot-core',
      fromCredentialId: 'metabot-core-system',
      content: JSON.stringify({ type: 'core-chat-control', ...control }),
    });
    logger.info(
      {
        runId: control.runId,
        action: control.action,
        targetAgentRef: control.targetAgentRef,
        inboxMessageId: message.id,
      },
      'chat control enqueued for bridge relay',
    );
  } catch (err) {
    logger.warn({ err, runId: control.runId, action: control.action }, 'chat control delivery failed');
  }
}

function deliverChatRunProjectionToOrigin(
  inboxStore: InboxStore,
  logger: Logger,
  run: ChatRun,
  event: ChatRunEvent,
): void {
  const presentation = run.presentation;
  if (presentation?.mode !== 'origin-proxy' || !presentation.originBotName || !presentation.chatId) return;
  try {
    const message = inboxStore.enqueue({
      targetBot: presentation.originBotName,
      chatId: `core-chat-proxy:${run.id}`,
      fromBot: run.targetAgentRef,
      fromOwner: 'metabot-core',
      fromCredentialId: 'metabot-core-system',
      content: JSON.stringify({
        type: 'core-chat-proxy',
        runId: run.id,
        targetAgentRef: run.targetAgentRef,
        originChatId: presentation.chatId,
        wakeLead: presentation.wakeLead !== false,
        event,
      }),
    });
    logger.debug(
      {
        runId: run.id,
        targetAgentRef: run.targetAgentRef,
        originBotName: presentation.originBotName,
        messageId: message.id,
      },
      'core chat run projection enqueued for origin bridge',
    );
  } catch (err) {
    logger.warn({ err, runId: run.id }, 'core chat run projection enqueue failed');
  }
}

/**
 * Structural read-only fork for web-identity (browser SSO) credentials.
 * Returns true only for the explicitly enumerated GETs in §11.5 of
 * `docs/internal/web-ui-arch.md`. Anything else is returned as a 404
 * `not_found` (deliberately not 403 — we don't leak route existence to a
 * browser-origin caller).
 */
function isWebReadableRoute(method: string, pathname: string): boolean {
  if (method !== 'GET') return false;
  if (pathname === '/api/memory/folders') return true;
  if (pathname === '/api/memory/folders/tree') return true;
  if (pathname.startsWith('/api/memory/folders/')) return true;
  if (pathname === '/api/memory/favorites') return true;
  if (pathname === '/api/memory/documents') return true;
  if (pathname.startsWith('/api/memory/documents/')) return true;
  if (pathname.startsWith('/api/memory/assets/')) return true;
  if (pathname === '/api/memory/search') return true;
  if (pathname === '/api/skills') return true;
  if (pathname === '/api/skills/search') return true;
  if (pathname.startsWith('/api/skills/')) return true;
  if (pathname === '/api/agents') return true;
  if (pathname === '/api/chat/participants/search') return true;
  if (pathname === '/api/chat/conversations') return true;
  if (pathname.startsWith('/api/chat/conversations/')) return true;
  if (pathname === '/api/messages/sessions') return true;
  if (pathname === '/api/messages/history') return true;
  if (pathname.startsWith('/api/chat/runs/')) return true;
  if (pathname.startsWith('/api/bus/rooms/')) return true;
  if (pathname.startsWith('/api/bus/wait/')) return true;
  if (pathname === '/api/whoami') return true;
  if (pathname === '/api/web/tokens') return true;
  if (pathname === '/api/t5t/board') return true;
  if (pathname === '/api/t5t/tree') return true;
  if (pathname.startsWith('/api/t5t/projects/')) return true;
  if (pathname === '/api/pm/home') return true;
  if (pathname === '/api/pm/my-workspace') return true;
  if (pathname === '/api/pm/analytics') return true;
  if (pathname === '/api/pm/projects' || pathname.startsWith('/api/pm/projects/')) return true;
  if (pathname === '/api/pm/milestones' || pathname.startsWith('/api/pm/milestones/')) return true;
  if (pathname === '/api/projects' || pathname.startsWith('/api/projects/')) return true;
  return false;
}

/**
 * Structural write allowlist for web-identity (browser SSO) credentials.
 * Separate from `isWebReadableRoute` so the GET allowlist stays GET-only.
 * Deny-by-default: anything outside this list falls through to the 404-fork
 * (we don't leak route existence to browser-origin callers).
 */
function isWebWritableRoute(method: string, pathname: string): boolean {
  if (method === 'POST' && pathname === '/api/t5t/feedback') return true;
  if (method === 'POST' && pathname === '/api/t5t/topfive') return true;
  if (method === 'POST' && pathname === '/api/t5t/projects') return true;
  if (method === 'POST' && pathname === '/api/web/issue-token') return true;
  if (method === 'POST' && /^\/api\/web\/tokens\/[^/]+\/(reveal|revoke)$/.test(pathname)) return true;
  // M4+ web redesign (contract §E): memory document writes for web identity.
  // Access control is NOT the structural fork's job here — every route below
  // enforces the SAME ACL the Bearer path enforces, at the route/store layer:
  //   canWritePath  → own `/users/<email>/` namespace only (create, delete,
  //                   manage collaborators, PUT, full PATCH);
  //   canEditDocument → own namespace OR explicit document collaborator
  //                   (asset upload, PATCH content/content_type/tags only);
  //   hidden prefixes (/t5t/*) stay 403/404 as before.
  // A web user therefore can never modify another user's document — the same
  // guarantee Bearer members have (self-service tokens from
  // /api/web/issue-token already grant the identical identity these paths).
  if (method === 'POST' && pathname === '/api/memory/documents') return true;
  if (/^\/api\/memory\/documents\/.+\/assets$/.test(pathname) && method === 'POST') return true;
  if (/^\/api\/memory\/documents\/.+\/collaborators$/.test(pathname) && (method === 'POST' || method === 'DELETE'))
    return true;
  if (
    /^\/api\/memory\/documents\/.+$/.test(pathname) &&
    (method === 'PATCH' || method === 'PUT' || method === 'DELETE')
  )
    return true;
  if ((method === 'PUT' || method === 'DELETE') && /^\/api\/memory\/documents\/.+\/star$/.test(pathname)) return true;
  if (pathname === '/api/chat/conversations' && method === 'POST') return true;
  if (pathname === '/api/chat/conversations/agent-dm' && method === 'POST') return true;
  if (pathname === '/api/chat/conversations/user-dm' && method === 'POST') return true;
  // M4 web redesign §B: rename (PATCH), delete (DELETE), archive toggle
  // (POST .../archive), participant removal (DELETE .../participants/:ref).
  if (/^\/api\/chat\/conversations\/[^/]+$/.test(pathname) && (method === 'PATCH' || method === 'DELETE')) return true;
  if (/^\/api\/chat\/conversations\/[^/]+\/archive$/.test(pathname) && method === 'POST') return true;
  if (/^\/api\/chat\/conversations\/[^/]+\/participants\/[^/]+$/.test(pathname) && method === 'DELETE') return true;
  if (pathname === '/api/chat/voice/transcribe' && method === 'POST') return true;
  if (pathname === '/api/bus/messages' && method === 'POST') return true;
  // Session-level Agent Bus send from the console session view. Route-level
  // ACL (resolveAgent + senderRef = web identity email) applies as usual.
  if (pathname === '/api/messages' && method === 'POST') return true;
  if (/^\/api\/chat\/conversations\/[^/]+\/(messages|participants|read)$/.test(pathname) && method === 'POST') {
    return true;
  }
  if (/^\/api\/chat\/runs\/[^/]+\/(answer|cancel)$/.test(pathname) && method === 'POST') return true;
  // Project kill (soft-kill via append-only doc) — owner-auth enforced at the
  // route layer. Matches the shape `POST /api/t5t/projects/:slug/kill`.
  // M4 web redesign §D adds the T5T web op subresources (goal/bottleneck/
  // wip/reopen/evaluators/collaborators + wip transition) — owner/manager auth
  // likewise enforced at the route layer via the shared CLI cores.
  if (method === 'POST' && pathname === '/api/t5t/web/push') return true;
  if (method === 'POST' && /^\/api\/t5t\/projects\/.+\/wip\/[^/]+$/.test(pathname)) return true;
  if (
    method === 'POST' &&
    pathname.startsWith('/api/t5t/projects/') &&
    (pathname.endsWith('/kill') ||
      pathname.endsWith('/move') ||
      pathname.endsWith('/meta') ||
      pathname.endsWith('/goal') ||
      pathname.endsWith('/bottleneck') ||
      pathname.endsWith('/wip') ||
      pathname.endsWith('/reopen') ||
      pathname.endsWith('/evaluators') ||
      pathname.endsWith('/collaborators'))
  )
    return true;
  // Relational Project Management (PM) write surface — authenticated web & CLI
  if (
    (pathname.startsWith('/api/pm/') || pathname.startsWith('/api/projects')) &&
    (method === 'POST' || method === 'PATCH' || method === 'DELETE')
  ) {
    return true;
  }
  return false;
}

/**
 * Resolve a memory `idOrPath` slice from a URL pathname. UUIDs never contain
 * `/`, so an interior `/` reliably marks a path lookup. oauth2-proxy v7
 * decodes `%2F` → `/` upstream and Caddy collapses `//` → `/`, so the leading
 * `/` of a path-style lookup is stripped by the time we slice it off the URL.
 * Re-add it so `findFolderByPath` / path-based document lookups still hit.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Decode a URL slice into either a memory UUID or a logical `/`-prefixed path.
 *
 * We loop `decodeURIComponent` until the value stops changing (cap 5
 * iterations) instead of a single decode pass.
 *
 * Why decode-until-stable: the cookie-auth request path traverses
 * Caddy + oauth2-proxy v7, which re-encodes already-percent-encoded bytes
 * (`%XX` → `%25XX`) on every hop because oauth2-proxy reads `URL.Path`
 * instead of `URL.RawPath` before forwarding. CJK segments like
 * `%E6%8A%80%E6%9C%AF%E6%96%87%E6%A1%A3` arrive at this server as
 * `%25E6%258A%2580%25E6%259C%25AF%25E6%2596%2587%25E6%25A1%25A3`, so a
 * single `decodeURIComponent` peels just one of two layers and the resulting
 * string never matches the stored path. The Bearer-bypass route in Caddy
 * (`@bearer`) is unaffected because it routes verbatim through
 * `httputil.ReverseProxy` and skips oauth2-proxy entirely. MR !17 fixed the
 * pchar-literal case (`@`, sub-delims) by sending literal bytes the proxy
 * can't mangle, but CJK has no literal-alternative encoding, so we must
 * normalize on the server.
 *
 * This is lossless: memory paths never contain a literal `%` (slug
 * normalization strips it; emails don't include it; CJK is non-ASCII), and
 * the proxy chain is monotonic (only ever adds `%25`, never removes), so
 * iterating to a fixed point converges to the canonical logical path. Mirrors
 * the client-side `fullyDecodeSegment` shipped in MR !16
 * (`packages/web-ui/src/routes/memory-path.tsx`), applied symmetrically here.
 *
 * Malformed `%`-sequences (e.g. `%ZZ`) make `decodeURIComponent` throw; we
 * trap and return the last valid value so a hand-crafted URL can't 500.
 */
export function decodeMemoryIdOrPath(slice: string): string {
  let current = slice;
  for (let i = 0; i < 5; i++) {
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      // Malformed percent-encoding — stick with the last decodable value.
      break;
    }
    if (next === current) break;
    current = next;
  }
  if (current.startsWith('/')) return current;
  // The browser cookie path (oauth2-proxy/Caddy) collapses the `//` boundary
  // between the route prefix and a slash-prefixed path, stripping the path's
  // leading slash. A genuine UUID id has no slash either, so we can't branch
  // on "contains a slash" — a top-level folder like `shared` would be missed.
  // Disambiguate by shape: anything not UUID-shaped is a path missing its `/`.
  if (UUID_RE.test(current)) return current;
  return '/' + current;
}

function deriveOp(method: string, pathname: string): AuditOp | string {
  if (pathname.startsWith('/admin/')) return 'admin';
  if (pathname === '/api/memory/search' || pathname === '/api/skills/search') return 'search';
  if (pathname === '/api/t5t/cli/search' && method === 'GET') return 'search';
  if (pathname.endsWith('/publish')) return 'publish';
  if (pathname.endsWith('/install')) return 'install';
  if (pathname === '/api/agents/heartbeat' && method === 'POST') return 'heartbeat';
  if (pathname === '/api/agents/bulk' && method === 'POST') return 'register';
  if (pathname === '/api/agents' && method === 'POST') return 'register';
  if (pathname === '/api/messages' && method === 'POST') return 'message';
  if (pathname.startsWith('/api/messages/')) return method === 'GET' ? 'list' : 'message';
  if (pathname === '/api/agents/search' && method === 'GET') return 'search';
  if (pathname === '/api/whoami' && method === 'GET') return 'whoami';
  if (pathname.endsWith('/visibility') && method === 'PATCH') return 'visibility';
  // T5T-specific ops (must precede the generic POST/GET fallbacks).
  if (pathname === '/api/t5t/feedback' && method === 'POST') return 'feedback';
  if (pathname === '/api/t5t/cli/feedback' && method === 'POST') return 'feedback';
  if (pathname === '/api/t5t/cli/push' && method === 'POST') return 'push';
  if (pathname === '/api/t5t/cli/goal' && method === 'POST') return 'goal';
  if (pathname === '/api/t5t/cli/evaluator' && method === 'POST') return 'evaluator';
  if (pathname === '/api/t5t/cli/bottleneck' && method === 'POST') return 'bottleneck';
  if (pathname === '/api/t5t/cli/wip' && method === 'POST') return 'wip';
  if (pathname === '/api/t5t/topfive' && method === 'POST') return 'topfive';
  if (pathname === '/api/t5t/cli/topfive' && method === 'POST') return 'topfive';
  if (pathname === '/api/t5t/cli/kill' && method === 'POST') return 'kill';
  if (pathname === '/api/t5t/cli/reopen' && method === 'POST') return 'reopen';
  if (pathname === '/api/t5t/cli/delete' && method === 'POST') return 'delete';
  if (pathname === '/api/t5t/cli/project-create' && method === 'POST') return 'create';
  if (pathname === '/api/t5t/cli/project-meta' && method === 'POST') return 'update';
  if (pathname === '/api/t5t/cli/project-move' && method === 'POST') return 'move';
  if (pathname === '/api/t5t/cli/collaborators' && method === 'POST') return 'update';
  if (
    method === 'POST' &&
    pathname.startsWith('/api/t5t/projects/') &&
    (pathname.endsWith('/kill') || pathname.endsWith('/move') || pathname.endsWith('/meta'))
  )
    return pathname.endsWith('/kill') ? 'kill' : pathname.endsWith('/move') ? 'move' : 'update';
  if (pathname === '/api/t5t/board' && method === 'GET') return 'list';
  if (pathname === '/api/t5t/tree' && method === 'GET') return 'list';
  // M4 web redesign §D web ops (audit op names mirror their /api/t5t/cli/* twins).
  if (pathname === '/api/t5t/web/push' && method === 'POST') return 'push';
  if (method === 'POST' && pathname.startsWith('/api/t5t/projects/')) {
    if (pathname.endsWith('/goal')) return 'goal';
    if (pathname.endsWith('/bottleneck')) return 'bottleneck';
    if (pathname.endsWith('/wip') || /\/wip\/[^/]+$/.test(pathname)) return 'wip';
    if (pathname.endsWith('/reopen')) return 'reopen';
    if (pathname.endsWith('/evaluators')) return 'evaluator';
    if (pathname.endsWith('/collaborators')) return 'update';
  }
  if (pathname.startsWith('/api/t5t/projects/') && method === 'GET') return 'get';
  if (pathname === '/api/web/issue-token' && method === 'POST') return 'issue';
  if (method === 'POST' && /^\/api\/web\/tokens\/[^/]+\/reveal$/.test(pathname)) return 'token_reveal';
  if (method === 'POST' && /^\/api\/web\/tokens\/[^/]+\/revoke$/.test(pathname)) return 'token_revoke';
  if (pathname.startsWith('/api/chat/')) {
    if (method === 'POST' && pathname.includes('/events')) return 'chat_event';
    if (method === 'GET') return pathname.endsWith('/messages') ? 'list' : 'get';
    if (method === 'POST' && pathname.endsWith('/messages')) return 'message';
    if (method === 'POST' && pathname.endsWith('/read')) return 'read';
    if (method === 'POST' && pathname.endsWith('/archive')) return 'archive';
    if (method === 'POST') return 'create';
  }
  if (pathname.startsWith('/api/bus/')) {
    if (method === 'POST' && pathname === '/api/bus/messages') return 'bus_message';
    if (pathname === '/api/bus/core-chat-delivery') return 'core_chat_delivery';
    if (method === 'GET' && pathname.startsWith('/api/bus/wait/')) return 'bus_wait';
    if (method === 'GET' && pathname === '/api/bus/legacy-usage/summary') return 'legacy_usage_summary';
    if (method === 'GET') return 'bus_stream';
  }
  if (pathname.startsWith('/api/inbox/')) {
    if (pathname.endsWith('/poll') && method === 'POST') return 'inbox_pop';
    if (method === 'POST') return 'inbox_enqueue';
    if (method === 'GET') return 'inbox_peek';
    if (method === 'DELETE') return 'inbox_clear';
  }
  if (method === 'POST') return 'create';
  if (method === 'PATCH' || method === 'PUT') return 'update';
  if (method === 'DELETE') return 'delete';
  if (method === 'GET') {
    const isCollection =
      pathname === '/api/memory/folders' ||
      pathname === '/api/memory/documents' ||
      pathname === '/api/skills' ||
      pathname === '/api/agents';
    return isCollection ? 'list' : 'get';
  }
  return method.toLowerCase();
}

export function startServer(options: ServerOptions): ServerHandle {
  const { port, dataDir, logger } = options;
  const host = options.host || '127.0.0.1';
  fs.mkdirSync(dataDir, { recursive: true });

  const dbPath = path.join(dataDir, 'central.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  const credentialsStore = new CredentialsStore(db, logger.child({ module: 'credentials' }));
  const webTokenStore = new WebTokenStore(db, path.join(dataDir, 'web-token-master.key'));
  const memoryStore = new MemoryStore(db, logger.child({ module: 'memory' }));
  const memoryAssetStore = new MemoryAssetStore(db, dataDir);
  const memorySiteStore = new MemorySiteStore(db, dataDir);
  const inlineMemoryAssetCache = new InlineMemoryAssetCache(db, dataDir);
  const preparedHtmlCache = new Map<string, { html: string; etag: string; byteLength: number }>();
  let preparedHtmlCacheBytes = 0;
  const cachePreparedHtml = (key: string, entry: { html: string; etag: string; byteLength: number }) => {
    if (entry.byteLength > PREPARED_HTML_CACHE_MAX_BYTES / 2) return;
    if (preparedHtmlCache.has(key)) {
      preparedHtmlCacheBytes -= preparedHtmlCache.get(key)!.byteLength;
      preparedHtmlCache.delete(key);
    }
    while (
      preparedHtmlCache.size >= PREPARED_HTML_CACHE_MAX_ENTRIES ||
      preparedHtmlCacheBytes + entry.byteLength > PREPARED_HTML_CACHE_MAX_BYTES
    ) {
      const oldest = preparedHtmlCache.keys().next().value;
      if (!oldest) break;
      preparedHtmlCacheBytes -= preparedHtmlCache.get(oldest)!.byteLength;
      preparedHtmlCache.delete(oldest);
    }
    preparedHtmlCache.set(key, entry);
    preparedHtmlCacheBytes += entry.byteLength;
  };
  const skillStore = new SkillStore(db, logger.child({ module: 'skills' }));
  const agentStore = new AgentStore(db, logger.child({ module: 'agents' }));
  const inboxStore = new InboxStore(db, logger.child({ module: 'inbox' }));
  const messageStore = new MessageStore(db, logger.child({ module: 'messages' }));
  const chatStore = new ChatStore(db, logger.child({ module: 'chat' }));
  const busEventHub = new BusEventHub();
  const legacyUsageStore = new LegacyUsageStore(db, logger.child({ module: 'legacy-usage' }));
  const projectionAuditStore = new ProjectionAuditStore(db, logger.child({ module: 'projection-audit' }));
  const assetTokenSecret = memoryAssetTokenSecret(dataDir);
  const t5tFolderIds = loadT5tFolderIds(process.env, memoryStore, logger.child({ module: 't5t-folders' }));
  const t5tStore = new T5tStore(memoryStore, t5tFolderIds, logger.child({ module: 't5t' }));
  const pmStore = new ProjectManagementStore(db, t5tStore, memoryStore, agentStore, logger.child({ module: 'pm' }));
  const auditLog = createDefaultAuditLog(dataDir, logger);
  const coreChatDelivery = createCoreChatDeliveryControl({
    dataDir,
    logger: logger.child({ module: 'core-chat-delivery' }),
  });

  // Admin bootstrap
  const tokenFile = path.join(dataDir, 'admin-bootstrap-token.txt');
  const bootstrapToken = credentialsStore.bootstrapAdmin(tokenFile);
  if (bootstrapToken) {
    logger.warn(
      { tokenFile },
      'ADMIN TOKEN BOOTSTRAPPED — stored in the protected token file; token value is not logged',
    );
  }

  const startedAt = Date.now();
  const shutdownTimeoutMs = resolveShutdownTimeoutMs(options.shutdownTimeoutMs);
  // M4 web redesign (contract: docs/metabot-core/internal/web-redesign-api-contract.md)
  // — SSE fan-out for GET /api/chat/conversations/:id/stream.
  const chatEventHub = new ChatEventHub(chatStore);
  const chatDeps = {
    chat: chatStore,
    agents: agentStore,
    events: chatEventHub,
    busEvents: busEventHub,
    deliverRun: (run: {
      id: string;
      conversationId: string;
      triggerMessageId: string;
      targetAgentRef: string;
      prompt: string;
      engine?: string | null;
      model?: string | null;
    }) => {
      void deliverChatRunToAgent(agentStore, inboxStore, logger, run, coreChatDelivery, legacyUsageStore);
    },
    deliverControl: (control: {
      runId: string;
      targetAgentRef: string;
      action: 'answer' | 'cancel';
      toolUseId?: string;
      answer?: string;
    }) => deliverChatControlToAgent(inboxStore, logger, control),
    onRunEvent: (run: ChatRun, event: ChatRunEvent) => {
      deliverChatRunProjectionToOrigin(inboxStore, logger, run, event);
      try {
        messageRoutes.deliverRunResultToSenderSession(
          {
            agents: agentStore,
            messages: messageStore,
            chat: chatStore,
            events: busEventHub,
            deliverRun: chatDeps.deliverRun,
          },
          run,
          event,
        );
      } catch (err) {
        logger.warn({ err, runId: run.id }, 'run-result pingback to sender session failed');
      }
    },
  };
  const busDeps = {
    chat: chatStore,
    agents: agentStore,
    events: busEventHub,
    coreChatDelivery,
    legacyUsage: legacyUsageStore,
    projectionAudit: projectionAuditStore,
    deliverRun: chatDeps.deliverRun,
    onRunEvent: chatDeps.onRunEvent,
  };
  const messageDeps = {
    agents: agentStore,
    messages: messageStore,
    chat: chatStore,
    events: busEventHub,
    deliverRun: busDeps.deliverRun,
  };

  let shuttingDown = false;
  let closePromise: Promise<void> | undefined;
  const server = http.createServer(async (req, res) => {
    if (shuttingDown) {
      res.setHeader('Connection', 'close');
      jsonResponse(res, 503, { error: 'server_shutting_down' });
      return;
    }

    const method = req.method || 'GET';
    const rawUrl = req.url || '/';
    const parsed = new URL(rawUrl, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsed.pathname;
    const query = parsed.searchParams;

    const auditStart = Date.now();
    let credentialId = 'anonymous';
    let role = 'anonymous';
    let authSource: 'web' | 'bearer' | undefined;
    const audited = pathname.startsWith('/api/') || pathname.startsWith('/admin/');
    if (audited) {
      res.on('finish', () => {
        try {
          auditLog.append({
            ts: new Date().toISOString(),
            op: deriveOp(method, pathname),
            path: pathname,
            credentialId,
            role,
            sourceIp: req.socket.remoteAddress || 'unknown',
            status: res.statusCode,
            latencyMs: Date.now() - auditStart,
            ...(authSource ? { authSource } : {}),
          });
        } catch {
          /* audit must never break the request */
        }
      });
    }

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      });
      res.end();
      return;
    }

    // Distribution endpoints (/cli/*, /install/*) serve install scripts +
    // tarballs. There is no corporate VPN in front of a personal-edition
    // server, so these are gated behind a valid token by DEFAULT. Set
    // METABOT_PUBLIC_DISTRIBUTION=1 to serve them anonymously — only do this
    // when you intentionally self-distribute and have confirmed your build
    // embeds no secrets.
    const publicDistribution =
      process.env.METABOT_PUBLIC_DISTRIBUTION === '1' || process.env.METABOT_PUBLIC_DISTRIBUTION === 'true';
    const distributionAuthorized = (): boolean =>
      publicDistribution || !isAuthFailure(authenticate(req, credentialsStore));

    // Canonicalize duplicate/trailing slashes before matching protected paths.
    const distPath = pathname.replace(/\/{2,}/g, '/').replace(/(.)\/+$/, '$1');

    // Self-hosted CLI distribution endpoints:
    //   curl -fsSL <host>/cli/install.sh | METABOT_CORE_TOKEN=... bash
    // Tokens are user-supplied at install time, never embedded.
    const cliDistributionPath =
      distPath === '/cli/install.sh' ||
      distPath === '/cli/latest.tgz' ||
      distPath === '/cli/releases/manifest.json' ||
      /^\/cli\/releases\/[A-Za-z0-9._+-]+\/latest\.tgz$/.test(distPath);
    if ((method === 'GET' || method === 'HEAD') && cliDistributionPath) {
      if (!distributionAuthorized()) {
        jsonResponse(res, 401, { error: 'unauthorized' });
        return;
      }
      const rel = distPath.replace(/^\/+/, '');
      const abs = path.resolve(path.join(STATIC_DIR, rel));
      if (abs !== STATIC_DIR && !abs.startsWith(STATIC_DIR + path.sep)) {
        jsonResponse(res, 400, { error: 'bad_path' });
        return;
      }
      if (!serveStaticFile(req, res, abs, false, method)) {
        jsonResponse(res, 404, { error: 'cli_not_installed' });
      }
      return;
    }

    // Self-hosted metabot bot-host distribution endpoints:
    //   curl -fsSL <host>/install/install.sh | bash
    // Channel credentials are prompted by install.sh at install time.
    const installDistributionPath =
      distPath === '/install/install.sh' ||
      distPath === '/install/latest.tgz' ||
      distPath === '/install/latest.tgz.sha256' ||
      distPath === '/install/releases/manifest.json' ||
      /^\/install\/releases\/[A-Za-z0-9._+-]+\/latest\.tgz(?:\.sha256)?$/.test(distPath);
    if ((method === 'GET' || method === 'HEAD') && installDistributionPath) {
      if (!distributionAuthorized()) {
        jsonResponse(res, 401, { error: 'unauthorized' });
        return;
      }
      const rel = distPath.replace(/^\/+/, '');
      const abs = path.resolve(path.join(STATIC_DIR, rel));
      if (abs !== STATIC_DIR && !abs.startsWith(STATIC_DIR + path.sep)) {
        jsonResponse(res, 400, { error: 'bad_path' });
        return;
      }
      if (!serveStaticFile(req, res, abs, false, method)) {
        jsonResponse(res, 404, { error: 'install_not_built' });
      }
      return;
    }

    // Host-based dispatch for the Web UI. Only GET on the configured UI host
    // and only for non-API/non-admin paths falls through to static serving.
    // /health and /api/manifest stay accessible on the UI host (handled below).
    const uiHost = options.uiHost;
    const reqHost = (req.headers.host || '').split(':')[0].toLowerCase();
    const isUiHost = !uiHost || reqHost === uiHost;

    if (
      isUiHost &&
      method === 'GET' &&
      !pathname.startsWith('/api/') &&
      !pathname.startsWith('/admin/') &&
      pathname !== '/health'
    ) {
      try {
        if (tryServeStatic(req, res, pathname)) return;
      } catch (err) {
        logger.error({ err, pathname }, 'static-serve error');
        jsonResponse(res, 500, { error: 'internal' });
        return;
      }
    }

    try {
      // Health (open)
      if (method === 'GET' && pathname === '/health') {
        jsonResponse(res, 200, {
          ok: true,
          uptime: Math.round((Date.now() - startedAt) / 1000),
          version: pkgVersion,
        });
        return;
      }

      // Manifest (open)
      if (method === 'GET' && pathname === '/api/manifest') {
        jsonResponse(res, 200, {
          schemaVersion: 1,
          instance: { name: options.instanceName || pkgName },
          capabilities: {
            memory: true,
            skills: true,
            content_types: [...ALLOWED_CONTENT_TYPES],
            memory_assets: true,
            memory_sites: true,
          },
        });
        return;
      }

      const signedAssetMatch = pathname.match(/^\/api\/memory\/assets\/([^/]+)(?:\/.*)?$/);
      const signedAssetToken = query.get('asset_token');
      if (signedAssetMatch && signedAssetToken && (method === 'GET' || method === 'HEAD')) {
        const assetId = decodeURIComponent(signedAssetMatch[1]);
        if (verifyMemoryAssetToken(assetTokenSecret, assetId, signedAssetToken)) {
          const asset = memoryAssetStore.getAssetById(assetId);
          if (!asset) return jsonResponse(res, 404, { error: 'asset_not_found' });
          const rangeHeader = Array.isArray(req.headers.range) ? req.headers.range[0] : req.headers.range;
          await serveMemoryAsset(req, res, asset, method, rangeHeader);
          return;
        }
      }

      const signedInlineAssetMatch = pathname.match(/^\/api\/memory\/inline-assets\/([^/]+)\/(\d+)(?:\/.*)?$/);
      const inlineAssetToken = query.get('asset_token');
      const inlineAssetVersion = query.get('version');
      if (signedInlineAssetMatch && inlineAssetToken && inlineAssetVersion && (method === 'GET' || method === 'HEAD')) {
        const documentId = decodeURIComponent(signedInlineAssetMatch[1]);
        const index = Number.parseInt(signedInlineAssetMatch[2], 10);
        const tokenId = inlineAssetTokenId(documentId, index, inlineAssetVersion);
        if (verifyMemoryAssetToken(assetTokenSecret, tokenId, inlineAssetToken)) {
          const asset = inlineMemoryAssetCache.resolve(documentId, index, inlineAssetVersion);
          if (!asset) return jsonResponse(res, 404, { error: 'inline_asset_not_found' });
          const rangeHeader = Array.isArray(req.headers.range) ? req.headers.range[0] : req.headers.range;
          await serveMemoryAsset(req, res, asset, method, rangeHeader);
          return;
        }
      }

      // Signed multi-file static HTML site hosting:
      // `/api/memory/sites/:docId/t/:siteToken/*`
      // Path-embedded HMAC token preserves all relative URLs (`./app.js`,
      // `./videos/demo.mp4`, `fetch('./data.json')`, subpages) inside a
      // sandboxed opaque origin while bypassing oauth2-proxy for full speed.
      const signedSiteMatch = pathname.match(/^\/api\/memory\/sites\/([^/]+)\/t\/([^/]+)(\/.*)?$/);
      if (signedSiteMatch && (method === 'GET' || method === 'HEAD')) {
        const documentId = decodeURIComponent(signedSiteMatch[1]);
        const siteToken = decodeURIComponent(signedSiteMatch[2]);
        const rawSubPath = signedSiteMatch[3];
        if (!verifyMemoryAssetToken(assetTokenSecret, siteTokenId(documentId), siteToken)) {
          return jsonResponse(res, 403, { error: 'invalid_site_token' });
        }
        if (rawSubPath === undefined) {
          res.writeHead(302, { Location: `${pathname}/` });
          res.end();
          return;
        }
        let decodedSubPath: string;
        try {
          decodedSubPath = rawSubPath
            .split('/')
            .map((seg) => decodeURIComponent(seg))
            .join('/');
        } catch {
          return jsonResponse(res, 400, { error: 'invalid_site_path' });
        }
        const resolved = memorySiteStore.resolveFile(documentId, decodedSubPath);
        if (!resolved) return jsonResponse(res, 404, { error: 'site_file_not_found' });
        const { file, absPath } = resolved;
        const siteCorsHeaders: Record<string, string> = {
          'Access-Control-Allow-Origin': '*',
          'Cross-Origin-Resource-Policy': 'cross-origin',
          'X-Content-Type-Options': 'nosniff',
        };
        const isHtml = file.content_type.startsWith('text/html');
        if (isHtml) {
          const rawHtml = await fs.promises.readFile(absPath, 'utf8');
          const html = prepareSiteHtmlDocument(rawHtml);
          const etag = `W/"site-${file.sha256.slice(0, 20)}"`;
          const headers: Record<string, string> = {
            ...siteCorsHeaders,
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': HTML_SITE_CONTENT_CSP,
            'Cache-Control': 'private, no-cache',
            ETag: etag,
          };
          const ifNoneMatch = Array.isArray(req.headers['if-none-match'])
            ? req.headers['if-none-match'][0]
            : req.headers['if-none-match'];
          if (ifNoneMatch === etag) {
            res.writeHead(304, headers);
            res.end();
            return;
          }
          headers['Content-Length'] = String(Buffer.byteLength(html));
          res.writeHead(200, headers);
          res.end(method === 'HEAD' ? undefined : html);
          return;
        }
        const rangeHeader = Array.isArray(req.headers.range) ? req.headers.range[0] : req.headers.range;
        await serveMemoryAsset(
          req,
          res,
          {
            file_path: absPath,
            filename: path.basename(file.rel_path),
            content_type: file.content_type,
            byte_size: file.byte_size,
            sha256: file.sha256,
          },
          method,
          rangeHeader,
          siteCorsHeaders,
        );
        return;
      }

      // Authenticate everything else under /api/* or /admin/*
      if (!pathname.startsWith('/api/') && !pathname.startsWith('/admin/')) {
        jsonResponse(res, 404, { error: 'not_found' });
        return;
      }

      // Auth resolution: Bearer always wins when present. Optional reverse-proxy
      // header auth (`X-Forwarded-Email`) is only entered when `uiAllowedEmails`
      // is explicitly configured and no Bearer token is provided.
      const allowedEmails = options.uiAllowedEmails || [];
      const hasBearer = extractBearer(req) !== null;
      const webIdentityEnabled = allowedEmails.length > 0;
      const auth =
        !hasBearer && webIdentityEnabled && req.headers['x-forwarded-email']
          ? authenticateWeb(req, allowedEmails)
          : authenticate(req, credentialsStore);
      if (isAuthFailure(auth)) {
        jsonResponse(res, auth.status, { error: auth.error });
        return;
      }
      const cred = auth.credential;
      credentialId = cred.id;
      role = cred.role;
      authSource = cred.authSource === 'web' ? 'web' : 'bearer';

      // Structural fork for web-identity. Reads must be on the GET allowlist;
      // writes must be on the (deny-by-default) write allowlist. Anything
      // outside both returns 404 (not 403) so route existence is never leaked
      // to a browser-origin caller. Defense in depth: even if a write handler
      // were reached, role='member' + empty writableNamespaces would still
      // reject Memory/Skills writes — T5T uses an internal admin cred via
      // T5tStore and gates ownership at the route layer.
      if (cred.authSource === 'web' && !isWebReadableRoute(method, pathname) && !isWebWritableRoute(method, pathname)) {
        jsonResponse(res, 404, { error: 'not_found' });
        return;
      }

      // ---- Admin routes ----
      if (pathname === '/admin/credentials/issue' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, adminRoutes.issueCredential(credentialsStore, body, cred));
      }
      if (pathname === '/admin/credentials/revoke' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, adminRoutes.revokeCredential(credentialsStore, body, cred));
      }
      if (pathname === '/admin/credentials' && method === 'GET') {
        return jsonResult(res, adminRoutes.listCredentials(credentialsStore, cred));
      }
      if (pathname === '/admin/audit' && method === 'GET') {
        return jsonResult(res, adminRoutes.readAudit(auditLog, query, cred));
      }

      // ---- Self-service web token management ----
      // Web-identity only (every handler rejects Bearer callers). Identity and
      // credential ownership are server-derived; the body can only set a note.
      if (pathname === '/api/web/issue-token' && method === 'POST') {
        res.setHeader('Cache-Control', 'no-store');
        const body = await parseJsonBody(req);
        return jsonResult(res, webRoutes.issueWebToken(credentialsStore, webTokenStore, cred, body?.note));
      }
      if (pathname === '/api/web/tokens' && method === 'GET') {
        res.setHeader('Cache-Control', 'no-store');
        return jsonResult(res, webRoutes.listWebTokens(credentialsStore, webTokenStore, cred));
      }
      const webTokenMatch = pathname.match(/^\/api\/web\/tokens\/([^/]+)\/(reveal|revoke)$/);
      if (webTokenMatch && method === 'POST') {
        res.setHeader('Cache-Control', 'no-store');
        const credentialId = decodeURIComponent(webTokenMatch[1]);
        const handler = webTokenMatch[2] === 'reveal' ? webRoutes.revealWebToken : webRoutes.revokeWebToken;
        return jsonResult(res, handler(credentialsStore, webTokenStore, cred, credentialId));
      }

      // ---- Memory routes ----
      if (pathname === '/api/memory/folders' && method === 'GET') {
        return jsonResult(res, memoryRoutes.listFolders(memoryStore, query, cred));
      }
      if (pathname === '/api/memory/folders/tree' && method === 'GET') {
        return jsonResult(res, memoryRoutes.getFolderTree(memoryStore, cred));
      }
      if (pathname === '/api/memory/folders' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, memoryRoutes.createFolder(memoryStore, body, cred));
      }
      if (pathname.startsWith('/api/memory/folders/') && method === 'GET') {
        const idOrPath = decodeMemoryIdOrPath(pathname.slice('/api/memory/folders/'.length));
        return jsonResult(res, memoryRoutes.getFolder(memoryStore, idOrPath, cred));
      }
      if (pathname.startsWith('/api/memory/folders/') && method === 'DELETE') {
        const idOrPath = decodeMemoryIdOrPath(pathname.slice('/api/memory/folders/'.length));
        return jsonResult(res, memoryRoutes.deleteFolder(memoryStore, idOrPath, cred));
      }

      if (pathname === '/api/memory/search' && method === 'GET') {
        return jsonResult(res, memoryRoutes.search(memoryStore, query, cred));
      }
      if (pathname === '/api/memory/favorites' && method === 'GET') {
        return jsonResult(res, memoryRoutes.listFavorites(memoryStore, query, cred));
      }
      if (pathname === '/api/memory/documents' && method === 'GET') {
        return jsonResult(res, memoryRoutes.listDocuments(memoryStore, query, cred));
      }
      if (pathname === '/api/memory/documents' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, memoryRoutes.createDocument(memoryStore, agentStore, body, cred));
      }
      // Fast path for the web reader: serve an HTML document's content as a
      // raw (CSP-sandboxed) text/html response. The reader loads it with
      // iframe.src instead of downloading the full document JSON + re-parsing
      // via srcDoc, and the ETag makes revisits near-instant.
      const documentContentMatch = pathname.match(/^\/api\/memory\/documents\/(.+)\/content\.html$/);
      if (documentContentMatch && (method === 'GET' || method === 'HEAD')) {
        const idOrPath = decodeMemoryIdOrPath(documentContentMatch[1]);
        const result = memoryRoutes.getDocument(memoryStore, idOrPath, cred);
        if (result.status !== 200) return jsonResult(res, result);
        const rawDoc = result.body as {
          id?: string;
          updated_at?: string;
          content?: unknown;
          content_type?: unknown;
        };
        if (typeof rawDoc.id === 'string') {
          const site = memorySiteStore.getSite(rawDoc.id);
          if (site && site.file_count > 0) {
            const launchUrl = buildSiteLaunchUrl(rawDoc.id, site.entry_file, assetTokenSecret);
            res.writeHead(302, { Location: launchUrl, 'Cache-Control': 'private, no-cache' });
            res.end();
            return;
          }
        }
        if (rawDoc.content_type !== 'text/html' || typeof rawDoc.content !== 'string') {
          return jsonResponse(res, 404, { error: 'document_not_html' });
        }
        const tokenBucket = quantizedAssetTokenExpiry();
        const cacheKey = `${rawDoc.id ?? idOrPath}:${rawDoc.updated_at ?? ''}:${tokenBucket}`;
        let prepared = preparedHtmlCache.get(cacheKey);
        if (!prepared) {
          const doc = withSignedMemoryAssetUrls(rawDoc, assetTokenSecret) as { content: string };
          const html = prepareIframeHtmlDocument(doc.content);
          const etag = `W/"${crypto.createHash('sha256').update(html).digest('base64url')}"`;
          prepared = { html, etag, byteLength: Buffer.byteLength(html) };
          cachePreparedHtml(cacheKey, prepared);
        }
        const headers: Record<string, string> = {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Security-Policy': HTML_DOC_CONTENT_CSP,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, no-cache',
          ETag: prepared.etag,
        };
        const ifNoneMatch = Array.isArray(req.headers['if-none-match'])
          ? req.headers['if-none-match'][0]
          : req.headers['if-none-match'];
        if (ifNoneMatch === prepared.etag) {
          res.writeHead(304, headers);
          res.end();
          return;
        }
        headers['Content-Length'] = String(prepared.byteLength);
        res.writeHead(200, headers);
        res.end(method === 'HEAD' ? undefined : prepared.html);
        return;
      }
      // ---- Multi-file HTML Site management routes ----
      const documentSiteFilesMatch = pathname.match(/^\/api\/memory\/documents\/(.+)\/site\/files$/);
      if (documentSiteFilesMatch && (method === 'PUT' || method === 'POST' || method === 'DELETE')) {
        const idOrPath = decodeMemoryIdOrPath(documentSiteFilesMatch[1]);
        const docResult = memoryRoutes.getDocument(memoryStore, idOrPath, cred);
        if (docResult.status !== 200) return jsonResult(res, docResult);
        const doc = docResult.body as { id: string };
        if (!memoryStore.canEditDocument(doc.id, cred)) return jsonResponse(res, 403, { error: 'forbidden' });
        const rawRelPath = query.get('path') || req.headers['x-site-path'];
        const relPathStr = Array.isArray(rawRelPath) ? rawRelPath[0] : rawRelPath || '';
        if (!relPathStr) return jsonResponse(res, 400, { error: 'path_required' });
        if (method === 'DELETE') {
          const deleted = memorySiteStore.deleteFile(doc.id, relPathStr);
          return jsonResponse(res, deleted ? 200 : 404, deleted ? { ok: true } : { error: 'site_file_not_found' });
        }
        const rawCt = req.headers['content-type'];
        const contentType = Array.isArray(rawCt) ? rawCt[0] : rawCt;
        const uploaded = await memorySiteStore.putStreamedFile(doc.id, relPathStr, req, {
          contentType,
          maxFileBytes: maxMemoryAssetBytes(),
        });
        return jsonResponse(res, 201, uploaded);
      }
      const documentSiteFinalizeMatch = pathname.match(/^\/api\/memory\/documents\/(.+)\/site\/finalize$/);
      if (documentSiteFinalizeMatch && method === 'POST') {
        const idOrPath = decodeMemoryIdOrPath(documentSiteFinalizeMatch[1]);
        const docResult = memoryRoutes.getDocument(memoryStore, idOrPath, cred);
        if (docResult.status !== 200) return jsonResult(res, docResult);
        const doc = docResult.body as { id: string };
        if (!memoryStore.canEditDocument(doc.id, cred)) return jsonResponse(res, 403, { error: 'forbidden' });
        const body = await parseJsonBody(req);
        const entryFile = typeof body.entry_file === 'string' ? body.entry_file : undefined;
        const keepPaths = Array.isArray(body.keep_paths)
          ? body.keep_paths.filter((v): v is string => typeof v === 'string')
          : undefined;
        const site = memorySiteStore.finalizeSite(doc.id, { entryFile, keepPaths });
        const launchUrl = buildSiteLaunchUrl(doc.id, site.entry_file, assetTokenSecret);
        return jsonResponse(res, 200, {
          site: {
            entry_file: site.entry_file,
            file_count: site.file_count,
            total_bytes: site.total_bytes,
            version: site.site_version,
            updated_at: site.updated_at,
            launch_url: launchUrl,
          },
        });
      }
      const documentSiteMatch = pathname.match(/^\/api\/memory\/documents\/(.+)\/site$/);
      if (documentSiteMatch && (method === 'GET' || method === 'DELETE')) {
        const idOrPath = decodeMemoryIdOrPath(documentSiteMatch[1]);
        const docResult = memoryRoutes.getDocument(memoryStore, idOrPath, cred);
        if (docResult.status !== 200) return jsonResult(res, docResult);
        const doc = docResult.body as { id: string };
        if (method === 'DELETE') {
          if (!memoryStore.canEditDocument(doc.id, cred)) return jsonResponse(res, 403, { error: 'forbidden' });
          memorySiteStore.deleteSite(doc.id);
          return jsonResponse(res, 200, { ok: true });
        }
        const site = memorySiteStore.getSite(doc.id);
        const files = memorySiteStore.listFiles(doc.id);
        return jsonResponse(res, 200, {
          site: site
            ? {
                entry_file: site.entry_file,
                file_count: site.file_count,
                total_bytes: site.total_bytes,
                version: site.site_version,
                updated_at: site.updated_at,
                launch_url: buildSiteLaunchUrl(doc.id, site.entry_file, assetTokenSecret),
              }
            : null,
          files,
        });
      }
      const documentCollaboratorsMatch = pathname.match(/^\/api\/memory\/documents\/(.+)\/collaborators$/);
      if (documentCollaboratorsMatch && method === 'GET') {
        const idOrPath = decodeMemoryIdOrPath(documentCollaboratorsMatch[1]);
        return jsonResult(res, memoryRoutes.getDocumentCollaborators(memoryStore, idOrPath, cred));
      }
      if (documentCollaboratorsMatch && method === 'POST') {
        const idOrPath = decodeMemoryIdOrPath(documentCollaboratorsMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, memoryRoutes.addDocumentCollaborator(memoryStore, idOrPath, body, cred));
      }
      if (documentCollaboratorsMatch && method === 'DELETE') {
        const idOrPath = decodeMemoryIdOrPath(documentCollaboratorsMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, memoryRoutes.removeDocumentCollaborator(memoryStore, idOrPath, body, cred));
      }
      const documentAssetsMatch = pathname.match(/^\/api\/memory\/documents\/(.+)\/assets$/);
      if (documentAssetsMatch && method === 'GET') {
        const idOrPath = decodeMemoryIdOrPath(documentAssetsMatch[1]);
        return jsonResult(res, memoryRoutes.listDocumentAssets(memoryStore, memoryAssetStore, idOrPath, cred));
      }
      if (documentAssetsMatch && method === 'POST') {
        const idOrPath = decodeMemoryIdOrPath(documentAssetsMatch[1]);
        const data = await readRawBody(req, maxMemoryAssetBytes());
        const filename = query.get('filename') || req.headers['x-filename'];
        const filenameString = Array.isArray(filename) ? filename[0] : filename || undefined;
        return jsonResult(
          res,
          memoryRoutes.uploadDocumentAsset(
            memoryStore,
            memoryAssetStore,
            idOrPath,
            {
              filename: filenameString,
              contentType: req.headers['content-type'],
              data,
            },
            cred,
          ),
        );
      }
      const documentStarMatch = pathname.match(/^\/api\/memory\/documents\/(.+)\/star$/);
      if (documentStarMatch && method === 'PUT') {
        const idOrPath = decodeMemoryIdOrPath(documentStarMatch[1]);
        return jsonResult(res, memoryRoutes.starDocument(memoryStore, idOrPath, cred));
      }
      if (documentStarMatch && method === 'DELETE') {
        const idOrPath = decodeMemoryIdOrPath(documentStarMatch[1]);
        return jsonResult(res, memoryRoutes.unstarDocument(memoryStore, idOrPath, cred));
      }
      const assetMatch = pathname.match(/^\/api\/memory\/assets\/([^/]+)(?:\/.*)?$/);
      if (assetMatch && (method === 'GET' || method === 'HEAD')) {
        const assetId = decodeURIComponent(assetMatch[1]);
        const asset = memoryAssetStore.getReadableAsset(assetId, memoryStore, cred);
        if (!asset) return jsonResponse(res, 404, { error: 'asset_not_found' });
        const rangeHeader = Array.isArray(req.headers.range) ? req.headers.range[0] : req.headers.range;
        await serveMemoryAsset(req, res, asset, method, rangeHeader);
        return;
      }
      if (pathname.startsWith('/api/memory/documents/') && method === 'GET') {
        const idOrPath = decodeMemoryIdOrPath(pathname.slice('/api/memory/documents/'.length));
        const result = memoryRoutes.getDocument(memoryStore, idOrPath, cred);
        if (result.status === 200) {
          const omitContent = query.get('content') === '0';
          // Skip heavy HTML regex signing when the caller only wants metadata (?content=0).
          let body: unknown = omitContent ? result.body : withSignedMemoryAssetUrls(result.body, assetTokenSecret);
          if (body && typeof body === 'object') {
            const obj = body as Record<string, unknown>;
            const site = typeof obj.id === 'string' ? memorySiteStore.getSite(obj.id) : null;
            const sitePayload =
              site && site.file_count > 0
                ? {
                    entry_file: site.entry_file,
                    file_count: site.file_count,
                    total_bytes: site.total_bytes,
                    version: site.site_version,
                    updated_at: site.updated_at,
                    launch_url: buildSiteLaunchUrl(obj.id as string, site.entry_file, assetTokenSecret),
                  }
                : undefined;
            if (omitContent) {
              const { content: _omitted, ...rest } = obj;
              body = sitePayload ? { ...rest, site: sitePayload } : rest;
            } else if (sitePayload) {
              body = { ...obj, site: sitePayload };
            }
          }
          return jsonResult(res, { ...result, body });
        }
        return jsonResult(res, result);
      }
      if (pathname.startsWith('/api/memory/documents/') && (method === 'PATCH' || method === 'PUT')) {
        const idOrPath = decodeMemoryIdOrPath(pathname.slice('/api/memory/documents/'.length));
        const body = await parseJsonBody(req);
        return jsonResult(res, memoryRoutes.updateDocument(memoryStore, idOrPath, body, cred, method));
      }
      if (pathname.startsWith('/api/memory/documents/') && method === 'DELETE') {
        const idOrPath = decodeMemoryIdOrPath(pathname.slice('/api/memory/documents/'.length));
        const existingDoc = memoryStore.getDocument(idOrPath, cred);
        const delResult = memoryRoutes.deleteDocument(memoryStore, idOrPath, cred);
        if (delResult.status === 200 && existingDoc?.id) {
          memorySiteStore.deleteSite(existingDoc.id);
        }
        return jsonResult(res, delResult);
      }

      // ---- Skill routes ----
      if (pathname === '/api/skills' && method === 'GET') {
        return jsonResult(res, skillRoutes.listSkills(skillStore, cred, { slim: query.get('fields') === 'slim' }));
      }
      if (pathname === '/api/skills/search' && method === 'GET') {
        return jsonResult(res, skillRoutes.searchSkills(skillStore, query, cred));
      }
      // POST /api/skills/:name/publish — publish skill content for :name
      const publishMatch = pathname.match(/^\/api\/skills\/([^/]+)\/publish$/);
      if (publishMatch && method === 'POST') {
        const name = decodeURIComponent(publishMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, skillRoutes.publishSkill(skillStore, name, body, cred));
      }
      // GET /api/skills/:name/references — unpacked file list (lazy-loaded by skill-hub install)
      const referencesMatch = pathname.match(/^\/api\/skills\/([^/]+)\/references$/);
      if (referencesMatch && method === 'GET') {
        const name = decodeURIComponent(referencesMatch[1]);
        return jsonResult(res, skillRoutes.getSkillReferences(skillStore, name, cred));
      }
      if (pathname.startsWith('/api/skills/') && method === 'GET') {
        const name = decodeURIComponent(pathname.slice('/api/skills/'.length));
        return jsonResult(res, skillRoutes.getSkill(skillStore, name, cred));
      }
      if (pathname.startsWith('/api/skills/') && method === 'DELETE') {
        const name = decodeURIComponent(pathname.slice('/api/skills/'.length));
        return jsonResult(res, skillRoutes.deleteSkill(skillStore, name, cred));
      }

      // ---- Whoami (token introspection / bridge token-verify hop) ----
      if (pathname === '/api/whoami' && method === 'GET') {
        return jsonResult(res, webRoutes.getWhoami(cred, agentStore));
      }

      // ---- Agent-bus routes ----
      if (pathname === '/api/agents' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, agentRoutes.registerAgent(agentStore, body, cred));
      }
      if (pathname === '/api/agents/bulk' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, agentRoutes.registerAgentsBulk(agentStore, body, cred));
      }
      if (pathname === '/api/agents/heartbeat' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, agentRoutes.heartbeat(agentStore, body, cred));
      }
      if (pathname === '/api/agents' && method === 'GET') {
        return jsonResult(res, agentRoutes.listAgents(agentStore, query, cred));
      }
      const visMatch = pathname.match(/^\/api\/agents\/([^/]+)\/visibility$/);
      if (visMatch && method === 'PATCH') {
        const botName = decodeURIComponent(visMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, agentRoutes.setAgentVisibility(agentStore, botName, body, cred));
      }
      const memVisMatch = pathname.match(/^\/api\/agents\/([^/]+)\/memory-visibility$/);
      if (memVisMatch && method === 'PATCH') {
        const botName = decodeURIComponent(memVisMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, agentRoutes.setAgentMemoryPublic(agentStore, botName, body, cred));
      }
      const vtoMatch = pathname.match(/^\/api\/agents\/([^/]+)\/visible-to-owners$/);
      if (vtoMatch && method === 'PATCH') {
        const botName = decodeURIComponent(vtoMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, agentRoutes.setAgentVisibleToOwners(agentStore, botName, body, cred));
      }
      if (pathname.startsWith('/api/agents/') && method === 'DELETE') {
        const botName = decodeURIComponent(pathname.slice('/api/agents/'.length));
        return jsonResult(res, agentRoutes.removeAgent(agentStore, botName, cred));
      }

      // ---- Simplified message/session protocol (kept alongside legacy bus) ----
      if (pathname === '/api/messages' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, messageRoutes.sendMessage(messageDeps, body, cred));
      }
      if (pathname === '/api/messages/sessions' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, messageRoutes.registerSession(messageDeps, body, cred));
      }
      if (pathname === '/api/messages/sessions' && method === 'GET') {
        const ref = query.get('agentId') || query.get('agent') || '';
        return jsonResult(res, messageRoutes.listSessions(messageDeps, ref, query, cred));
      }
      if (pathname === '/api/messages/history' && method === 'GET') {
        const sessionId = query.get('sessionId') || '';
        return jsonResult(res, messageRoutes.listSessionMessages(messageDeps, sessionId, query, cred));
      }
      const messageAckMatch = pathname.match(/^\/api\/messages\/([^/]+)\/ack$/);
      if (messageAckMatch && method === 'POST') {
        return jsonResult(res, messageRoutes.ackMessage(messageDeps, decodeURIComponent(messageAckMatch[1]), cred));
      }
      if (pathname === '/api/messages/stream' && method === 'GET') {
        const result = messageRoutes.streamMessages(messageDeps, query, req, res, cred);
        if (result) return jsonResult(res, result);
        return;
      }
      const agentSessionsMatch = pathname.match(/^\/api\/agents\/([^/]+)\/sessions$/);
      if (agentSessionsMatch && method === 'GET') {
        const ref = decodeURIComponent(agentSessionsMatch[1]);
        return jsonResult(res, agentRoutes.listAgentSessions(agentStore, messageStore, ref, query, cred));
      }
      if (pathname === '/api/agents/search' && method === 'GET') {
        return jsonResult(res, agentRoutes.searchAgents(agentStore, query, cred));
      }

      // ---- Inbox routes (central agent-bus inbox for CLI users) ----
      // Match order: longer paths first so `/poll` doesn't hit the bare
      // `/api/inbox/:botName` enqueue match.
      const inboxPollMatch = pathname.match(/^\/api\/inbox\/([^/]+)\/poll$/);
      if (inboxPollMatch && method === 'POST') {
        const botName = decodeURIComponent(inboxPollMatch[1]);
        const usageCategory = legacyUsageCategoryForRequest(req, cred);
        // Long-poll: handler writes the response directly.
        const body = await parseJsonBody(req).catch(() => ({}) as Record<string, unknown>);
        const chatIdQ = query.get('chatId');
        const chatId = chatIdQ !== null ? chatIdQ : typeof body.chatId === 'string' ? body.chatId : undefined;
        const waitMs = inboxRoutes.parsePollWaitMs(query.get('wait') ?? body.wait);
        inboxRoutes.pollInbox(
          { inbox: inboxStore, agents: agentStore, usage: legacyUsageStore },
          { botName, chatId, waitMs, cred, usageCategory, req, res },
        );
        return;
      }
      const inboxMatch = pathname.match(/^\/api\/inbox\/([^/]+)$/);
      if (inboxMatch && method === 'POST') {
        const botName = decodeURIComponent(inboxMatch[1]);
        const usageCategory = legacyUsageCategoryForRequest(req, cred);
        const body = await parseJsonBody(req);
        return jsonResult(
          res,
          inboxRoutes.enqueueInbox(inboxStore, agentStore, botName, body, cred, legacyUsageStore, usageCategory),
        );
      }
      if (inboxMatch && method === 'GET') {
        const botName = decodeURIComponent(inboxMatch[1]);
        const usageCategory = legacyUsageCategoryForRequest(req, cred);
        return jsonResult(
          res,
          inboxRoutes.peekInbox(inboxStore, agentStore, botName, query, cred, legacyUsageStore, usageCategory),
        );
      }
      if (inboxMatch && method === 'DELETE') {
        const botName = decodeURIComponent(inboxMatch[1]);
        const usageCategory = legacyUsageCategoryForRequest(req, cred);
        return jsonResult(
          res,
          inboxRoutes.clearInbox(inboxStore, agentStore, botName, query, cred, legacyUsageStore, usageCategory),
        );
      }

      // ---- Unified bus routes (thin ChatStore-backed MVP) ----
      if (pathname === '/api/bus/core-chat-delivery' && method === 'GET') {
        return jsonResult(res, busRoutes.getCoreChatDelivery(busDeps, cred));
      }
      if (pathname === '/api/bus/core-chat-delivery' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, busRoutes.setCoreChatDelivery(busDeps, body, cred));
      }
      if (pathname === '/api/bus/legacy-usage/summary' && method === 'GET') {
        return jsonResult(res, busRoutes.getLegacyUsageSummary(busDeps, query, cred));
      }
      if (pathname === '/api/bus/messages' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, busRoutes.postMessage(busDeps, body, cred, legacyUsageCategoryForRequest(req, cred)));
      }
      if (pathname === '/api/bus/projections/agent-teams/snapshots' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, busRoutes.createAgentTeamProjectionSnapshot(busDeps, body, cred));
      }
      if (pathname === '/api/bus/projections/agent-teams/snapshots' && method === 'GET') {
        return jsonResult(res, busRoutes.listAgentTeamProjectionSnapshots(busDeps, query, cred));
      }
      const busProjectionSnapshotMatch = pathname.match(/^\/api\/bus\/projections\/agent-teams\/snapshots\/([^/]+)$/);
      if (busProjectionSnapshotMatch && method === 'GET') {
        const snapshotId = decodeURIComponent(busProjectionSnapshotMatch[1]);
        return jsonResult(res, busRoutes.getAgentTeamProjectionSnapshot(busDeps, snapshotId, cred));
      }
      if (pathname === '/api/bus/runs/lease' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, busRoutes.leaseRuns(busDeps, body, cred));
      }
      const busAgentBacklogMatch = pathname.match(/^\/api\/bus\/agents\/([^/]+)\/backlog$/);
      if (busAgentBacklogMatch && method === 'GET') {
        const agentRef = decodeURIComponent(busAgentBacklogMatch[1]);
        return jsonResult(res, busRoutes.inspectAgentBacklog(busDeps, agentRef, query, cred));
      }
      const busRunHeartbeatMatch = pathname.match(/^\/api\/bus\/runs\/([^/]+)\/heartbeat$/);
      if (busRunHeartbeatMatch && method === 'POST') {
        const runId = decodeURIComponent(busRunHeartbeatMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, busRoutes.heartbeatRun(busDeps, runId, body, cred));
      }
      const busRunInputsMatch = pathname.match(/^\/api\/bus\/runs\/([^/]+)\/inputs$/);
      if (busRunInputsMatch && method === 'GET') {
        const runId = decodeURIComponent(busRunInputsMatch[1]);
        return jsonResult(res, busRoutes.listRunInputs(busDeps, runId, query, cred));
      }
      const busRunInputSettleMatch = pathname.match(/^\/api\/bus\/runs\/([^/]+)\/inputs\/([^/]+)\/(ack|reject)$/);
      if (busRunInputSettleMatch && method === 'POST') {
        const runId = decodeURIComponent(busRunInputSettleMatch[1]);
        const inputId = decodeURIComponent(busRunInputSettleMatch[2]);
        const body = await parseJsonBody(req);
        return jsonResult(
          res,
          busRunInputSettleMatch[3] === 'ack'
            ? busRoutes.ackRunInput(busDeps, runId, inputId, body, cred)
            : busRoutes.rejectRunInput(busDeps, runId, inputId, body, cred),
        );
      }
      const busRunEventsMatch = pathname.match(/^\/api\/bus\/runs\/([^/]+)\/events$/);
      if (busRunEventsMatch && method === 'POST') {
        const runId = decodeURIComponent(busRunEventsMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, busRoutes.postRunEvent(busDeps, runId, body, cred));
      }
      const busRunCancelMatch = pathname.match(/^\/api\/bus\/runs\/([^/]+)\/cancel$/);
      if (busRunCancelMatch && method === 'POST') {
        const runId = decodeURIComponent(busRunCancelMatch[1]);
        return jsonResult(res, busRoutes.cancelRun(busDeps, runId, cred));
      }
      const busRoomEventsMatch = pathname.match(/^\/api\/bus\/rooms\/([^/]+)\/events$/);
      if (busRoomEventsMatch && method === 'GET') {
        const roomId = decodeURIComponent(busRoomEventsMatch[1]);
        const result = busRoutes.streamRoomEvents(busDeps, roomId, req, res, cred);
        if (result) return jsonResult(res, result);
        return;
      }
      const busAgentEventsMatch = pathname.match(/^\/api\/bus\/agents\/([^/]+)\/events$/);
      if (busAgentEventsMatch && method === 'GET') {
        const agentRef = decodeURIComponent(busAgentEventsMatch[1]);
        const result = busRoutes.streamAgentEvents(busDeps, agentRef, req, res, cred);
        if (result) return jsonResult(res, result);
        return;
      }
      const busWaitMatch = pathname.match(/^\/api\/bus\/wait\/([^/]+)$/);
      if (busWaitMatch && method === 'GET') {
        const correlationId = decodeURIComponent(busWaitMatch[1]);
        return jsonResult(res, await busRoutes.waitForCorrelation(busDeps, correlationId, query, cred));
      }

      // ---- Chat routes (browser SSO only) ----
      if (pathname === '/api/chat/participants/search' && method === 'GET') {
        return jsonResult(res, chatRoutes.searchParticipants(chatDeps, query, cred));
      }
      if (pathname === '/api/chat/conversations' && method === 'GET') {
        return jsonResult(res, chatRoutes.listConversations(chatDeps, query, cred));
      }
      if (pathname === '/api/chat/conversations' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, chatRoutes.createConversation(chatDeps, body, cred));
      }
      if (pathname === '/api/chat/conversations/agent-dm' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, chatRoutes.findOrCreateAgentDm(chatDeps, body, cred));
      }
      if (pathname === '/api/chat/conversations/user-dm' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, chatRoutes.findOrCreateUserDm(chatDeps, body, cred));
      }
      if (pathname === '/api/chat/voice/transcribe' && method === 'POST') {
        const voiceBase = (process.env.METABOT_CORE_CHAT_VOICE_URL || 'http://127.0.0.1:9100/api/voice').trim();
        if (!voiceBase) return jsonResponse(res, 503, { error: 'voice_transcribe_unconfigured' });
        const audio = await readRawBody(req);
        if (audio.length === 0) return jsonResponse(res, 400, { error: 'empty_audio' });
        const target = new URL(voiceBase);
        target.searchParams.set('sttOnly', 'true');
        target.searchParams.set('stt', query.get('stt') || 'doubao');
        target.searchParams.set('language', query.get('language') || query.get('lang') || 'zh');
        const audioBody = audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength) as ArrayBuffer;
        const voiceResp = await fetch(target, {
          method: 'POST',
          headers: {
            'Content-Type': req.headers['content-type'] || 'application/octet-stream',
          },
          body: new Blob([audioBody]),
          signal: AbortSignal.timeout(45_000),
        });
        const text = await voiceResp.text();
        let body: unknown = text;
        if (text) {
          try {
            body = JSON.parse(text);
          } catch {
            /* keep raw */
          }
        }
        if (!voiceResp.ok) {
          logger.warn({ status: voiceResp.status }, 'chat voice transcription proxy failed');
          return jsonResponse(
            res,
            voiceResp.status,
            typeof body === 'object' && body ? body : { error: 'voice_transcribe_failed' },
          );
        }
        return jsonResponse(res, 200, body);
      }
      const chatParticipantsMatch = pathname.match(/^\/api\/chat\/conversations\/([^/]+)\/participants$/);
      if (chatParticipantsMatch && method === 'GET') {
        const conversationId = decodeURIComponent(chatParticipantsMatch[1]);
        return jsonResult(res, chatRoutes.listParticipants(chatDeps, conversationId, cred));
      }
      if (chatParticipantsMatch && method === 'POST') {
        const conversationId = decodeURIComponent(chatParticipantsMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, chatRoutes.addParticipant(chatDeps, conversationId, body, cred));
      }
      // ---- M4 web redesign: chat conversation management + SSE live stream ----
      // Contract: docs/metabot-core/internal/web-redesign-api-contract.md §B/§C.
      const chatParticipantRemoveMatch = pathname.match(/^\/api\/chat\/conversations\/([^/]+)\/participants\/([^/]+)$/);
      if (chatParticipantRemoveMatch && method === 'DELETE') {
        const conversationId = decodeURIComponent(chatParticipantRemoveMatch[1]);
        const ref = decodeURIComponent(chatParticipantRemoveMatch[2]);
        return jsonResult(res, chatRoutes.removeParticipant(chatDeps, conversationId, ref, cred));
      }
      const chatArchiveMatch = pathname.match(/^\/api\/chat\/conversations\/([^/]+)\/archive$/);
      if (chatArchiveMatch && method === 'POST') {
        const conversationId = decodeURIComponent(chatArchiveMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, chatRoutes.archiveConversation(chatDeps, conversationId, body, cred));
      }
      const chatStreamMatch = pathname.match(/^\/api\/chat\/conversations\/([^/]+)\/stream$/);
      if (chatStreamMatch && method === 'GET') {
        const conversationId = decodeURIComponent(chatStreamMatch[1]);
        // SSE: on success the hub owns the response; a RouteResult comes back
        // only when the pre-stream checks fail and JSON must be rendered.
        const result = chatRoutes.streamConversation(chatDeps, conversationId, req, res, cred);
        if (result) return jsonResult(res, result);
        return;
      }
      const chatRunsMatch = pathname.match(/^\/api\/chat\/conversations\/([^/]+)\/runs$/);
      if (chatRunsMatch && method === 'GET') {
        const conversationId = decodeURIComponent(chatRunsMatch[1]);
        return jsonResult(res, chatRoutes.listRuns(chatDeps, conversationId, cred));
      }
      const chatFilesMatch = pathname.match(/^\/api\/chat\/conversations\/([^/]+)\/files$/);
      if (chatFilesMatch && method === 'GET') {
        const conversationId = decodeURIComponent(chatFilesMatch[1]);
        return jsonResult(res, chatRoutes.listFiles(chatDeps, conversationId, cred));
      }
      const chatMessagesMatch = pathname.match(/^\/api\/chat\/conversations\/([^/]+)\/messages$/);
      if (chatMessagesMatch && method === 'GET') {
        const conversationId = decodeURIComponent(chatMessagesMatch[1]);
        return jsonResult(res, chatRoutes.listMessages(chatDeps, conversationId, query, cred));
      }
      if (chatMessagesMatch && method === 'POST') {
        const conversationId = decodeURIComponent(chatMessagesMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, chatRoutes.postMessage(chatDeps, conversationId, body, cred));
      }
      const chatReadMatch = pathname.match(/^\/api\/chat\/conversations\/([^/]+)\/read$/);
      if (chatReadMatch && method === 'POST') {
        const conversationId = decodeURIComponent(chatReadMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, chatRoutes.markRead(chatDeps, conversationId, body, cred));
      }
      const chatRunEventsMatch = pathname.match(/^\/api\/chat\/runs\/([^/]+)\/events$/);
      if (chatRunEventsMatch && method === 'GET') {
        const runId = decodeURIComponent(chatRunEventsMatch[1]);
        return jsonResult(res, chatRoutes.listRunEvents(chatDeps, runId, cred));
      }
      if (chatRunEventsMatch && method === 'POST') {
        const runId = decodeURIComponent(chatRunEventsMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, chatRoutes.postRunEvent(chatDeps, runId, body, cred));
      }
      const chatRunAnswerMatch = pathname.match(/^\/api\/chat\/runs\/([^/]+)\/answer$/);
      if (chatRunAnswerMatch && method === 'POST') {
        const runId = decodeURIComponent(chatRunAnswerMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, chatRoutes.answerRun(chatDeps, runId, body, cred));
      }
      const chatRunCancelMatch = pathname.match(/^\/api\/chat\/runs\/([^/]+)\/cancel$/);
      if (chatRunCancelMatch && method === 'POST') {
        const runId = decodeURIComponent(chatRunCancelMatch[1]);
        return jsonResult(res, chatRoutes.cancelRun(chatDeps, runId, cred));
      }
      const chatConversationMatch = pathname.match(/^\/api\/chat\/conversations\/([^/]+)$/);
      if (chatConversationMatch && method === 'GET') {
        const conversationId = decodeURIComponent(chatConversationMatch[1]);
        return jsonResult(res, chatRoutes.getConversation(chatDeps, conversationId, cred));
      }
      if (chatConversationMatch && method === 'PATCH') {
        const conversationId = decodeURIComponent(chatConversationMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, chatRoutes.renameConversation(chatDeps, conversationId, body, cred));
      }
      if (chatConversationMatch && method === 'DELETE') {
        const conversationId = decodeURIComponent(chatConversationMatch[1]);
        return jsonResult(res, chatRoutes.deleteConversation(chatDeps, conversationId, cred));
      }

      // ---- Clean Projects API (/api/projects/*) for `metabot projects` CLI & Web ----
      if (pathname === '/api/projects' && method === 'GET') {
        const includeAll = query.get('all') === '1' || query.get('all') === 'true';
        const ownerQ = (query.get('owner') || '').trim().toLowerCase();
        const resAll = pmRoutes.listProjects(pmStore, cred);
        if (resAll.status === 200 && resAll.body && typeof resAll.body === 'object' && 'projects' in resAll.body) {
          let items = (resAll.body as { projects: import('./pm/types.js').PmProjectSummary[] }).projects;
          if (!includeAll) items = items.filter((p) => p.status !== 'archived' && p.status !== 'killed');
          if (ownerQ) {
            items = items.filter(
              (p) =>
                (p.leaderEmail || '').toLowerCase().includes(ownerQ) ||
                p.owners.some((o) => o.toLowerCase().includes(ownerQ)),
            );
          }
          return jsonResult(res, { status: 200, body: { projects: items } });
        }
        return jsonResult(res, resAll);
      }
      if (pathname === '/api/projects/register' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postRegisterProject(pmStore, body, cred));
      }
      if (pathname === '/api/projects/archive-all-legacy' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postArchiveAllLegacy(pmStore, body, cred));
      }
      const projProgressMatch = pathname.match(/^\/api\/projects\/(.+)\/progress$/);
      if (projProgressMatch && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postPushProgress(pmStore, decodeURIComponent(projProgressMatch[1]), body, cred));
      }
      const projArchiveMatch = pathname.match(/^\/api\/projects\/(.+)\/archive$/);
      if (projArchiveMatch && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postArchiveProject(pmStore, decodeURIComponent(projArchiveMatch[1]), body, cred));
      }
      if (pathname.startsWith('/api/projects/') && method === 'GET') {
        const slug = decodeURIComponent(pathname.slice('/api/projects/'.length));
        return jsonResult(
          res,
          pmRoutes.getProjectDetail(pmStore, slug, cred, {
            entriesLimit: parseQueryLimit(query.get('limit')),
            entriesBefore: query.get('before'),
          }),
        );
      }
      if (pathname.startsWith('/api/projects/') && method === 'PATCH') {
        const slug = decodeURIComponent(pathname.slice('/api/projects/'.length));
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.patchProject(pmStore, slug, body, cred));
      }

      // ---- Relational Project Management (/api/pm/*) ----
      if (pathname === '/api/pm/home' && method === 'GET') {
        return jsonResult(res, pmRoutes.getHomeConstellation(pmStore, cred));
      }
      if (pathname === '/api/pm/my-workspace' && method === 'GET') {
        return jsonResult(res, pmRoutes.getMyWorkspace(pmStore, cred));
      }
      if (pathname === '/api/pm/analytics' && method === 'GET') {
        return jsonResult(res, pmRoutes.getPortfolioAnalytics(pmStore, cred));
      }
      if (pathname === '/api/pm/projects' && method === 'GET') {
        const activeOnly = query.get('activeOnly') === '1' || query.get('activeOnly') === 'true';
        return jsonResult(res, pmRoutes.listProjects(pmStore, cred, { activeOnly }));
      }
      if (pathname === '/api/pm/milestones' && method === 'GET') {
        return jsonResult(res, pmRoutes.listMilestones(pmStore, cred));
      }
      if (pathname === '/api/pm/milestones' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postMilestone(pmStore, body, cred));
      }
      const pmMilestoneWsMatch = pathname.match(/^\/api\/pm\/milestones\/([^/]+)\/workstreams$/);
      if (pmMilestoneWsMatch && method === 'POST') {
        const slug = decodeURIComponent(pmMilestoneWsMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postWorkstream(pmStore, slug, body, cred));
      }
      const pmMilestoneKpiMatch = pathname.match(/^\/api\/pm\/milestones\/([^/]+)\/kpis$/);
      if (pmMilestoneKpiMatch && method === 'POST') {
        const slug = decodeURIComponent(pmMilestoneKpiMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postKpi(pmStore, { milestoneSlug: slug }, body, cred));
      }
      const pmMilestoneMatch = pathname.match(/^\/api\/pm\/milestones\/([^/]+)$/);
      if (pmMilestoneMatch && method === 'GET') {
        return jsonResult(res, pmRoutes.getMilestoneDetail(pmStore, decodeURIComponent(pmMilestoneMatch[1]), cred));
      }
      if (pmMilestoneMatch && method === 'PATCH') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.patchMilestone(pmStore, decodeURIComponent(pmMilestoneMatch[1]), body, cred));
      }
      const pmKpiMatch = pathname.match(/^\/api\/pm\/kpis\/([^/]+)$/);
      if (pmKpiMatch && method === 'PATCH') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.patchKpi(pmStore, decodeURIComponent(pmKpiMatch[1]), body, cred));
      }
      if (pmKpiMatch && method === 'DELETE') {
        return jsonResult(res, pmRoutes.deleteKpi(pmStore, decodeURIComponent(pmKpiMatch[1])));
      }
      const pmBlockerMatch = pathname.match(/^\/api\/pm\/blockers\/([^/]+)$/);
      if (pmBlockerMatch && method === 'PATCH') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.patchBlocker(pmStore, decodeURIComponent(pmBlockerMatch[1]), body, cred));
      }
      if (pmBlockerMatch && method === 'DELETE') {
        return jsonResult(res, pmRoutes.deleteBlocker(pmStore, decodeURIComponent(pmBlockerMatch[1])));
      }
      if (pathname === '/api/pm/dependencies' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postDependency(pmStore, body, cred));
      }
      const pmDepMatch = pathname.match(/^\/api\/pm\/dependencies\/([^/]+)$/);
      if (pmDepMatch && method === 'DELETE') {
        return jsonResult(res, pmRoutes.deleteDependency(pmStore, decodeURIComponent(pmDepMatch[1])));
      }
      const pmLinkMatch = pathname.match(/^\/api\/pm\/links\/([^/]+)$/);
      if (pmLinkMatch && method === 'DELETE') {
        return jsonResult(res, pmRoutes.deleteLink(pmStore, decodeURIComponent(pmLinkMatch[1])));
      }
      const pmProjAnalyticsMatch = pathname.match(/^\/api\/pm\/projects\/(.+)\/analytics$/);
      if (pmProjAnalyticsMatch && method === 'GET') {
        return jsonResult(res, pmRoutes.getProjectAnalytics(pmStore, decodeURIComponent(pmProjAnalyticsMatch[1]), cred));
      }
      const pmProjKpiMatch = pathname.match(/^\/api\/pm\/projects\/(.+)\/kpis$/);
      if (pmProjKpiMatch && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postKpi(pmStore, { projectSlug: decodeURIComponent(pmProjKpiMatch[1]) }, body, cred));
      }
      const pmProjBlockerMatch = pathname.match(/^\/api\/pm\/projects\/(.+)\/blockers$/);
      if (pmProjBlockerMatch && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postBlocker(pmStore, decodeURIComponent(pmProjBlockerMatch[1]), body, cred));
      }
      const pmProjDepMatch = pathname.match(/^\/api\/pm\/projects\/(.+)\/dependencies$/);
      if (pmProjDepMatch && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postDependency(pmStore, body, cred, decodeURIComponent(pmProjDepMatch[1])));
      }
      const pmProjLinkMatch = pathname.match(/^\/api\/pm\/projects\/(.+)\/links$/);
      if (pmProjLinkMatch && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postLink(pmStore, decodeURIComponent(pmProjLinkMatch[1]), body, cred));
      }
      const pmProjCommentMatch = pathname.match(/^\/api\/pm\/projects\/(.+)\/comments$/);
      if (pmProjCommentMatch && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.postComment(pmStore, decodeURIComponent(pmProjCommentMatch[1]), body, cred));
      }
      if (pathname.startsWith('/api/pm/projects/') && method === 'GET') {
        const slug = decodeURIComponent(pathname.slice('/api/pm/projects/'.length));
        return jsonResult(
          res,
          pmRoutes.getProjectDetail(pmStore, slug, cred, {
            entriesLimit: parseQueryLimit(query.get('limit')),
            entriesBefore: query.get('before'),
          }),
        );
      }
      if (pathname.startsWith('/api/pm/projects/') && method === 'PATCH') {
        const slug = decodeURIComponent(pathname.slice('/api/pm/projects/'.length));
        const body = await parseJsonBody(req);
        return jsonResult(res, pmRoutes.patchProject(pmStore, slug, body, cred));
      }

      // ---- T5T routes ----
      if (pathname === '/api/t5t/board' && method === 'GET') {
        return jsonResult(res, t5tRoutes.getBoard(t5tStore, cred));
      }
      if (pathname === '/api/t5t/tree' && method === 'GET') {
        return jsonResult(res, t5tRoutes.getTree(t5tStore, cred));
      }
      if (pathname === '/api/t5t/projects' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postProjectCreate(t5tStore, body, cred));
      }
      // Specific project subresource — kill must precede the generic
      // `/api/t5t/projects/:slug` GET below.
      const killMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/kill$/);
      if (killMatch && method === 'POST') {
        const slug = decodeURIComponent(killMatch[1]);
        return jsonResult(res, t5tRoutes.postKillProject(t5tStore, slug, cred));
      }
      const moveMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/move$/);
      if (moveMatch && method === 'POST') {
        const slug = decodeURIComponent(moveMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postProjectMove(t5tStore, slug, body, cred));
      }
      const metaMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/meta$/);
      if (metaMatch && method === 'POST') {
        const slug = decodeURIComponent(metaMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postProjectMeta(t5tStore, slug, body, cred));
      }

      // ---- M4 web redesign: T5T web ops (browser SSO, web-identity only) ----
      // Contract: docs/metabot-core/internal/web-redesign-api-contract.md §D.
      // Every handler delegates to the SAME shared cores as /api/t5t/cli/* —
      // owner-auth rules and validation can never drift between surfaces.
      if (pathname === '/api/t5t/web/push' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tWebOps.postWebPush(t5tStore, body, cred));
      }
      const webWipTransitionMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/wip\/([^/]+)$/);
      if (webWipTransitionMatch && method === 'POST') {
        const slug = decodeURIComponent(webWipTransitionMatch[1]);
        const wipId = decodeURIComponent(webWipTransitionMatch[2]);
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tWebOps.postWebWipTransition(t5tStore, slug, wipId, body, cred));
      }
      const webGoalMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/goal$/);
      if (webGoalMatch && method === 'POST') {
        const slug = decodeURIComponent(webGoalMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tWebOps.postWebGoal(t5tStore, slug, body, cred));
      }
      const webBottleneckMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/bottleneck$/);
      if (webBottleneckMatch && method === 'POST') {
        const slug = decodeURIComponent(webBottleneckMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tWebOps.postWebBottleneck(t5tStore, slug, body, cred));
      }
      const webWipMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/wip$/);
      if (webWipMatch && method === 'POST') {
        const slug = decodeURIComponent(webWipMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tWebOps.postWebWip(t5tStore, slug, body, cred));
      }
      const webReopenMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/reopen$/);
      if (webReopenMatch && method === 'POST') {
        const slug = decodeURIComponent(webReopenMatch[1]);
        return jsonResult(res, t5tWebOps.postWebReopen(t5tStore, slug, cred));
      }
      const webEvaluatorsMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/evaluators$/);
      if (webEvaluatorsMatch && method === 'POST') {
        const slug = decodeURIComponent(webEvaluatorsMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tWebOps.postWebEvaluators(t5tStore, slug, body, cred));
      }
      const webCollaboratorsMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/collaborators$/);
      if (webCollaboratorsMatch && method === 'POST') {
        const slug = decodeURIComponent(webCollaboratorsMatch[1]);
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tWebOps.postWebCollaborators(t5tStore, slug, body, cred));
      }
      // Timeline page for infinite scroll — must precede the generic
      // `/api/t5t/projects/:slug` GET below.
      const entriesMatch = pathname.match(/^\/api\/t5t\/projects\/(.+)\/entries$/);
      if (entriesMatch && method === 'GET') {
        const slug = decodeURIComponent(entriesMatch[1]);
        return jsonResult(
          res,
          t5tRoutes.getProjectEntries(
            t5tStore,
            slug,
            {
              limit: parseQueryLimit(query.get('limit')),
              before: query.get('before'),
            },
            cred,
          ),
        );
      }
      if (pathname.startsWith('/api/t5t/projects/') && method === 'GET') {
        const slug = decodeURIComponent(pathname.slice('/api/t5t/projects/'.length));
        return jsonResult(
          res,
          t5tRoutes.getProject(t5tStore, slug, cred, {
            entriesLimit: parseQueryLimit(query.get('limit')),
            entriesBefore: query.get('before'),
          }),
        );
      }
      if (pathname === '/api/t5t/feedback' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postFeedback(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/topfive' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postTopFive(t5tStore, body, cred));
      }

      // ---- T5T CLI routes (Bearer-only) ----
      // Web-identity is already excluded by the structural fork above
      // (these paths are in neither isWebReadableRoute nor
      // isWebWritableRoute, so a synthetic web:<email> cred 404s here).
      if (pathname === '/api/t5t/cli/push' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliPush(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/goal' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliGoal(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/evaluator' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliEvaluator(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/collaborators' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliCollaborators(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/bottleneck' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliBottleneck(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/wip' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliWip(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/topfive' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliTopFive(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/kill' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliKill(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/reopen' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliReopen(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/delete' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliDelete(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/project-create' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliProjectCreate(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/project-meta' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliProjectMeta(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/project-move' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliProjectMove(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/feedback' && method === 'POST') {
        const body = await parseJsonBody(req);
        return jsonResult(res, t5tRoutes.postCliFeedback(t5tStore, body, cred));
      }
      if (pathname === '/api/t5t/cli/board' && method === 'GET') {
        return jsonResult(res, t5tRoutes.getCliBoard(t5tStore, cred, { all: query.get('all') === '1' }));
      }
      if (pathname === '/api/t5t/cli/tree' && method === 'GET') {
        return jsonResult(res, t5tRoutes.getCliTree(t5tStore, cred, { all: query.get('all') === '1' }));
      }
      if (pathname === '/api/t5t/cli/status' && method === 'GET') {
        return jsonResult(res, t5tRoutes.getCliStatus(t5tStore, cred));
      }
      if (pathname === '/api/t5t/cli/search' && method === 'GET') {
        return jsonResult(res, t5tRoutes.getCliSearch(t5tStore, query, cred));
      }
      if (pathname === '/api/t5t/cli/whoami' && method === 'GET') {
        return jsonResult(res, t5tRoutes.getCliWhoami(cred));
      }
      const cliWipMatch = pathname.match(/^\/api\/t5t\/cli\/wip\/([^/]+)\/(.+)$/);
      if (cliWipMatch && method === 'GET') {
        const slug = decodeURIComponent(cliWipMatch[1]);
        const wipId = decodeURIComponent(cliWipMatch[2]);
        return jsonResult(res, t5tRoutes.getCliWipItem(t5tStore, slug, wipId, cred));
      }
      if (pathname.startsWith('/api/t5t/cli/project/') && method === 'GET') {
        const slug = decodeURIComponent(pathname.slice('/api/t5t/cli/project/'.length));
        // CLI reads default to a bounded newest page (the legacy full corpus
        // reaches multiple MB and kills agent context windows). `limit=0`
        // explicitly restores the full corpus; `before` pages backwards.
        const rawLimit = query.get('limit');
        return jsonResult(
          res,
          t5tRoutes.getCliProject(t5tStore, slug, cred, {
            entriesLimit: rawLimit === null ? CLI_PROJECT_DEFAULT_ENTRIES_LIMIT : parseQueryLimit(rawLimit),
            entriesBefore: query.get('before'),
          }),
        );
      }

      jsonResponse(res, 404, { error: 'not_found' });
    } catch (err: unknown) {
      const sc = (err as { statusCode?: number }).statusCode;
      if (typeof sc === 'number') {
        jsonResponse(res, sc, { error: (err as Error).message || 'error' });
        return;
      }
      logger.error({ err, method, url: rawUrl }, 'request error');
      jsonResponse(res, 500, { error: 'internal' });
    }
  });

  server.listen(port, host, () => {
    logger.info({ host, port, dbPath }, 'metabot-core server started');
  });

  return {
    server,
    db,
    credentialsStore,
    memoryStore,
    memoryAssetStore,
    memorySiteStore,
    skillStore,
    agentStore,
    inboxStore,
    messageStore,
    chatStore,
    legacyUsageStore,
    projectionAuditStore,
    t5tStore,
    auditLog,
    startedAt,
    close: () => {
      if (closePromise) return closePromise;
      shuttingDown = true;
      closePromise = (async () => {
        const httpClosed = closeHttpServer(server, logger, shutdownTimeoutMs);
        // server.close() above stops new TCP accepts first. Ending the active
        // Agent/Room streams then lets the HTTP close callback complete instead
        // of waiting for systemd's TimeoutStopSec.
        busEventHub.close();
        server.closeIdleConnections?.();
        await httpClosed;
        await memoryStore.close();
        credentialsStore.close();
        db.close();
      })();
      return closePromise;
    },
  };
}

function resolveShutdownTimeoutMs(optionValue: number | undefined): number {
  const envValue = Number(process.env.METABOT_CORE_SHUTDOWN_TIMEOUT_MS || '');
  const candidate = optionValue ?? (Number.isFinite(envValue) && envValue > 0 ? envValue : DEFAULT_SHUTDOWN_TIMEOUT_MS);
  return Math.max(10, Math.min(candidate, 30_000));
}

async function closeHttpServer(server: http.Server, logger: Logger, timeoutMs: number): Promise<void> {
  let closed = false;
  const closedPromise = new Promise<void>((resolve, reject) => {
    server.close((err) => {
      closed = true;
      if (err) reject(err);
      else resolve();
    });
  });

  let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timeoutTimer = setTimeout(() => resolve(true), timeoutMs);
  });
  let timedOut: boolean;
  try {
    timedOut = await Promise.race([closedPromise.then(() => false), timeout]);
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
  }
  if (!timedOut) return;

  logger.warn({ timeoutMs }, 'HTTP shutdown grace expired; force closing remaining connections');
  server.closeAllConnections();
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  const settleTimeout = new Promise<void>((resolve) => {
    settleTimer = setTimeout(resolve, FORCED_SHUTDOWN_SETTLE_MS);
  });
  try {
    await Promise.race([closedPromise, settleTimeout]);
  } finally {
    if (settleTimer) clearTimeout(settleTimer);
  }
  if (!closed) throw new Error('HTTP server did not close after force closing connections');
}

function jsonResult(res: http.ServerResponse, result: { status: number; body: unknown }): void {
  jsonResponse(res, result.status, result.body);
}

/** Parse a `?limit=` query value; undefined when absent or not a positive int. */
function parseQueryLimit(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.floor(n);
}

/** Default page size for CLI project detail reads (limit=0 opts out). */
const CLI_PROJECT_DEFAULT_ENTRIES_LIMIT = 20;
