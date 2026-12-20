import * as crypto from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventEmitter } from 'node:events';
import type Database from 'better-sqlite3';
import type { Logger } from 'pino';
import type {
  ChatConversation,
  ChatConversationKind,
  ChatConversationSummary,
  ChatLiveEvent,
  ChatMessage,
  ChatMessageKind,
  ChatParticipant,
  ChatParticipantCandidate,
  ChatParticipantKind,
  ChatReadState,
  ChatRun,
  ChatRunEvent,
  ChatRunEventKind,
  ChatRunInput,
  ChatRunInputStatus,
  ChatRunStatus,
  ChatRunPresentation,
  ChatFile,
  ChatToolSummary,
} from './chat-types.js';

// Default under the user's home; override with METABOT_CORE_CHAT_FILE_DIR.
export const DEFAULT_CHAT_FILE_STORAGE_ROOT = path.join(os.homedir(), '.metabot-core', 'chat-files');
export const MAX_PENDING_RUN_INPUTS = 100;
export const MAX_RUN_INPUT_LIST_LIMIT = 100;
export const MAX_SETTLED_RUN_INPUT_AUDIT_ROWS = 1_000;

export function resolveChatFilePath(
  storageKey: string,
  root = process.env.METABOT_CORE_CHAT_FILE_DIR || DEFAULT_CHAT_FILE_STORAGE_ROOT,
): string {
  const safeKey = normalizeStorageKey(storageKey);
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, safeKey);
  if (resolved !== resolvedRoot && !resolved.startsWith(resolvedRoot + path.sep)) {
    throw Object.assign(new Error('bad_storage_key'), { statusCode: 400 });
  }
  return resolved;
}

export class ChatNotFoundError extends Error {
  constructor(id: string) {
    super(`chat conversation '${id}' not found`);
    this.name = 'ChatNotFoundError';
  }
}

export class ChatForbiddenError extends Error {
  constructor() {
    super('chat_participant_required');
    this.name = 'ChatForbiddenError';
  }
}

export interface CreateConversationInput {
  kind: ChatConversationKind;
  title?: string;
  createdBy: string;
  participants: Array<{
    kind: ChatParticipantKind;
    ref: string;
    displayName?: string;
  }>;
}

export interface AppendMessageInput {
  conversationId: string;
  kind: ChatMessageKind;
  senderKind: ChatParticipantKind;
  senderRef: string;
  senderDisplayName?: string;
  content: string;
  mentionedAgentRefs?: string[];
  runId?: string | null;
  replyTo?: string | null;
  senderSessionId?: string | null;
}

export interface CreateRunInput {
  conversationId: string;
  triggerMessageId: string;
  targetAgentRef: string;
  engine?: string | null;
  model?: string | null;
  idempotencyOwner?: string | null;
  idempotencyKey?: string | null;
  presentation?: ChatRunPresentation | null;
}

export interface AppendRunEventInput {
  runId: string;
  seq: number;
  kind: ChatRunEventKind;
  payload: Record<string, unknown>;
}

export interface AppendRunInput {
  runId: string;
  senderRef: string;
  senderDisplayName?: string;
  content: string;
}

export interface SettleRunInput {
  runId: string;
  inputId: string;
  leaseHolder: string;
  attempt: number;
  disposition: Exclude<ChatRunInputStatus, 'pending'>;
  reason?: string | null;
}

export interface LeasedRun {
  run: ChatRun;
  triggerMessage: ChatMessage;
}

export interface LeaseRunsResult {
  leased: LeasedRun[];
  deadLettered: number;
}

export interface AgentRunBacklog {
  summary: {
    queued: number;
    running: number;
    expiredLeases: number;
    deadLettered: number;
    oldestCreatedAt: string | null;
  };
  runs: ChatRun[];
}

export interface CreateFileInput {
  conversationId: string;
  messageId?: string | null;
  runId?: string | null;
  name: string;
  mimeType: string;
  sizeBytes?: number | null;
  storageKey?: string;
  createdBy: string;
}

interface RawConversationRow {
  id: string;
  kind: ChatConversationKind;
  title: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  last_message_at: string | null;
  archived: number;
}

interface RawParticipantRow {
  conversation_id: string;
  kind: ChatParticipantKind;
  ref: string;
  display_name: string;
  added_by: string;
  added_at: string;
}

interface RawMessageRow {
  id: string;
  conversation_id: string;
  kind: ChatMessageKind;
  sender_kind: ChatParticipantKind;
  sender_ref: string;
  sender_display_name: string;
  content: string;
  mentioned_agent_refs: string;
  run_id: string | null;
  reply_to: string | null;
  sender_session_id: string | null;
  run_state_payload_json?: string | null;
  created_at: string;
}

interface RawReadStateRow {
  conversation_id: string;
  user_ref: string;
  last_read_message_id: string | null;
  last_read_at: string;
}

interface RawRunRow {
  id: string;
  conversation_id: string;
  trigger_message_id: string;
  target_agent_ref: string;
  engine: string | null;
  model: string | null;
  status: ChatRunStatus;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  error: string | null;
  final_message_id: string | null;
  leased_by: string | null;
  leased_until: string | null;
  attempt: number | null;
  last_heartbeat_at: string | null;
  cancel_requested_at: string | null;
  idempotency_owner: string | null;
  idempotency_key: string | null;
  presentation_json: string | null;
}

interface RawRunEventRow {
  id: string;
  run_id: string;
  seq: number;
  kind: ChatRunEventKind;
  payload_json: string;
  created_at: string;
}

interface RawRunInputRow {
  id: string;
  run_id: string;
  message_id: string;
  sender_ref: string;
  text: string;
  status: ChatRunInputStatus;
  attempt: number;
  reason: string | null;
  created_at: string;
  updated_at: string;
  settled_at: string | null;
}

interface RawFileRow {
  id: string;
  conversation_id: string;
  message_id: string | null;
  run_id: string | null;
  name: string;
  mime_type: string;
  size_bytes: number | null;
  storage_key: string;
  created_by: string;
  created_at: string;
}

export class ChatStore {
  private db: Database.Database;
  private logger: Logger;
  /**
   * In-process live-event bus, channel 'chat', payload `ChatLiveEvent`
   * (chat-types.ts). Every mutation path emits after its DB write; the M4 SSE
   * route (/api/chat/conversations/:id/stream) subscribes one listener per
   * open connection and removes it on close. Single-process deploy only — no
   * cross-process fan-out by design.
   */
  readonly events = new EventEmitter();

  constructor(db: Database.Database, logger: Logger) {
    this.db = db;
    this.logger = logger;
    // One listener per open SSE connection; the default cap of 10 would fire
    // spurious warnings under normal multi-tab use.
    this.events.setMaxListeners(0);
    this.initSchema();
  }

  /**
   * Emit a live event. Listener exceptions (e.g. a half-closed SSE socket
   * throwing on write) must never break the mutation path that emitted.
   */
  private emitLive(event: ChatLiveEvent): void {
    try {
      this.events.emit('chat', event);
    } catch (err) {
      this.logger.warn(
        { err, type: event.type, conversationId: event.conversationId },
        'chat live event listener threw',
      );
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS chat_conversations (
        id              TEXT PRIMARY KEY,
        kind            TEXT NOT NULL CHECK (kind IN ('dm', 'group')),
        title           TEXT NOT NULL,
        created_by      TEXT NOT NULL,
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL,
        last_message_at TEXT,
        archived        INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS chat_participants (
        conversation_id TEXT NOT NULL,
        kind            TEXT NOT NULL CHECK (kind IN ('user', 'agent')),
        ref             TEXT NOT NULL,
        display_name    TEXT NOT NULL,
        added_by        TEXT NOT NULL,
        added_at        TEXT NOT NULL,
        PRIMARY KEY (conversation_id, kind, ref),
        FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id                   TEXT PRIMARY KEY,
        conversation_id      TEXT NOT NULL,
        kind                 TEXT NOT NULL CHECK (kind IN ('user', 'assistant', 'system')),
        sender_kind          TEXT NOT NULL CHECK (sender_kind IN ('user', 'agent')),
        sender_ref           TEXT NOT NULL,
        sender_display_name  TEXT NOT NULL,
        content              TEXT NOT NULL,
        mentioned_agent_refs TEXT NOT NULL DEFAULT '[]',
        run_id               TEXT,
        reply_to             TEXT,
        sender_session_id    TEXT,
        created_at           TEXT NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS chat_read_state (
        conversation_id      TEXT NOT NULL,
        user_ref             TEXT NOT NULL,
        last_read_message_id TEXT,
        last_read_at         TEXT NOT NULL,
        PRIMARY KEY (conversation_id, user_ref),
        FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS chat_runs (
        id                 TEXT PRIMARY KEY,
        conversation_id    TEXT NOT NULL,
        trigger_message_id TEXT NOT NULL,
        target_agent_ref   TEXT NOT NULL,
        engine             TEXT,
        model              TEXT,
        idempotency_owner  TEXT,
        idempotency_key    TEXT,
        status             TEXT NOT NULL CHECK (status IN ('queued', 'running', 'waiting_user', 'completed', 'failed', 'canceled')),
        created_at         TEXT NOT NULL,
        updated_at         TEXT NOT NULL,
        completed_at       TEXT,
        error              TEXT,
        final_message_id   TEXT,
        FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE,
        FOREIGN KEY (trigger_message_id) REFERENCES chat_messages(id) ON DELETE CASCADE,
        FOREIGN KEY (final_message_id) REFERENCES chat_messages(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS chat_run_events (
        id           TEXT PRIMARY KEY,
        run_id       TEXT NOT NULL,
        seq          INTEGER NOT NULL,
        kind         TEXT NOT NULL CHECK (kind IN ('state', 'complete', 'question', 'file', 'log', 'error')),
        payload_json TEXT NOT NULL,
        created_at   TEXT NOT NULL,
        UNIQUE (run_id, seq),
        FOREIGN KEY (run_id) REFERENCES chat_runs(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS chat_run_inputs (
        id         TEXT PRIMARY KEY,
        run_id     TEXT NOT NULL,
        message_id TEXT NOT NULL UNIQUE,
        status     TEXT NOT NULL CHECK (status IN ('pending', 'acked', 'rejected')),
        attempt    INTEGER NOT NULL CHECK (attempt > 0),
        reason     TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        settled_at TEXT,
        FOREIGN KEY (run_id) REFERENCES chat_runs(id) ON DELETE CASCADE,
        FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS chat_files (
        id              TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        message_id      TEXT,
        run_id          TEXT,
        name            TEXT NOT NULL,
        mime_type       TEXT NOT NULL,
        size_bytes      INTEGER,
        storage_key     TEXT NOT NULL UNIQUE,
        created_by      TEXT NOT NULL,
        created_at      TEXT NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE,
        FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE SET NULL,
        FOREIGN KEY (run_id) REFERENCES chat_runs(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS chat_participants_ref_idx
        ON chat_participants(kind, ref, conversation_id);
      CREATE INDEX IF NOT EXISTS chat_messages_conversation_created_idx
        ON chat_messages(conversation_id, created_at, id);
      CREATE INDEX IF NOT EXISTS chat_messages_run_idx
        ON chat_messages(run_id);
      CREATE INDEX IF NOT EXISTS chat_runs_conversation_status_idx
        ON chat_runs(conversation_id, status, updated_at);
      CREATE INDEX IF NOT EXISTS chat_runs_trigger_idx
        ON chat_runs(trigger_message_id);
      CREATE INDEX IF NOT EXISTS chat_run_events_run_seq_idx
        ON chat_run_events(run_id, seq);
      CREATE INDEX IF NOT EXISTS chat_run_inputs_pending_idx
        ON chat_run_inputs(run_id, status, created_at, id);
      CREATE INDEX IF NOT EXISTS chat_run_inputs_status_updated_idx
        ON chat_run_inputs(status, updated_at);
      CREATE INDEX IF NOT EXISTS chat_files_conversation_created_idx
        ON chat_files(conversation_id, created_at);

      CREATE TRIGGER IF NOT EXISTS chat_run_inputs_reject_terminal
      AFTER UPDATE OF status ON chat_runs
      WHEN NEW.status IN ('completed', 'failed', 'canceled')
       AND OLD.status NOT IN ('completed', 'failed', 'canceled')
      BEGIN
        UPDATE chat_run_inputs
           SET status = 'rejected',
               reason = 'run_terminal:' || NEW.status,
               updated_at = NEW.updated_at,
               settled_at = COALESCE(NEW.completed_at, NEW.updated_at)
         WHERE run_id = NEW.id AND status = 'pending';
        DELETE FROM chat_run_inputs
         WHERE run_id = NEW.id
           AND id IN (
             SELECT id
               FROM chat_run_inputs
              WHERE run_id = NEW.id AND status IN ('acked', 'rejected')
              ORDER BY updated_at DESC, id DESC
              LIMIT -1 OFFSET ${MAX_SETTLED_RUN_INPUT_AUDIT_ROWS}
           );
      END;
    `);
    this.ensureColumn('chat_conversations', 'archived', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('chat_runs', 'engine', 'TEXT');
    this.ensureColumn('chat_runs', 'model', 'TEXT');
    this.ensureColumn('chat_runs', 'leased_by', 'TEXT');
    this.ensureColumn('chat_runs', 'leased_until', 'TEXT');
    this.ensureColumn('chat_runs', 'attempt', 'INTEGER NOT NULL DEFAULT 0');
    this.ensureColumn('chat_runs', 'last_heartbeat_at', 'TEXT');
    this.ensureColumn('chat_runs', 'cancel_requested_at', 'TEXT');
    this.ensureColumn('chat_runs', 'idempotency_owner', 'TEXT');
    this.ensureColumn('chat_runs', 'idempotency_key', 'TEXT');
    this.ensureColumn('chat_runs', 'presentation_json', 'TEXT');
    this.ensureColumn('chat_messages', 'reply_to', 'TEXT');
    this.ensureColumn('chat_messages', 'sender_session_id', 'TEXT');
    this.db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS chat_runs_idempotency_idx
        ON chat_runs(idempotency_owner, idempotency_key)
        WHERE idempotency_key IS NOT NULL;
    `);
    this.db.exec(`
	      CREATE INDEX IF NOT EXISTS chat_runs_agent_lease_idx
	        ON chat_runs(target_agent_ref, status, leased_until, created_at);
	    `);
    this.db.exec(`
	      CREATE INDEX IF NOT EXISTS chat_runs_agent_session_lease_idx
	        ON chat_runs(target_agent_ref, conversation_id, status, leased_until);
	    `);
    this.db.exec(`
      UPDATE chat_run_inputs
         SET status = 'rejected',
             reason = 'run_terminal:' || (
               SELECT status FROM chat_runs WHERE chat_runs.id = chat_run_inputs.run_id
             ),
             updated_at = COALESCE((
               SELECT updated_at FROM chat_runs WHERE chat_runs.id = chat_run_inputs.run_id
             ), updated_at),
             settled_at = COALESCE(settled_at, (
               SELECT completed_at FROM chat_runs WHERE chat_runs.id = chat_run_inputs.run_id
             ), updated_at)
       WHERE status = 'pending'
         AND run_id IN (
           SELECT id FROM chat_runs WHERE status IN ('completed', 'failed', 'canceled')
         );
    `);
    this.db.exec(`
      DELETE FROM chat_run_inputs
       WHERE id IN (
         SELECT id
           FROM (
             SELECT id,
                    ROW_NUMBER() OVER (PARTITION BY run_id ORDER BY updated_at DESC, id DESC) AS audit_rank
               FROM chat_run_inputs
              WHERE status IN ('acked', 'rejected')
           ) ranked
          WHERE audit_rank > ${MAX_SETTLED_RUN_INPUT_AUDIT_ROWS}
       );
    `);
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const rows = this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (rows.some((row) => row.name === column)) return;
    this.db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
  }

  createConversation(input: CreateConversationInput): ChatConversationSummary {
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const participants = normalizeParticipants([
      { kind: 'user', ref: input.createdBy, displayName: input.createdBy },
      ...input.participants,
    ]);
    const title = normalizeTitle(input.title, input.kind, participants, input.createdBy);

    const insert = this.db.transaction(() => {
      this.db
        .prepare(
          `
        INSERT INTO chat_conversations (id, kind, title, created_by, created_at, updated_at, last_message_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL)
      `,
        )
        .run(id, input.kind, title, input.createdBy, now, now);
      const stmt = this.db.prepare(`
        INSERT INTO chat_participants (conversation_id, kind, ref, display_name, added_by, added_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const p of participants) {
        stmt.run(id, p.kind, p.ref, p.displayName || p.ref, input.createdBy, now);
      }
      this.markReadUnchecked(id, input.createdBy, null, now);
    });
    insert();
    this.logger.info({ conversationId: id, kind: input.kind }, 'chat conversation created');
    return this.getConversationForUser(id, input.createdBy);
  }

  findAgentDm(userRef: string, agentRef: string): ChatConversationSummary | null {
    const row = this.db
      .prepare(
        `
      SELECT c.*
        FROM chat_conversations c
        JOIN chat_participants u
          ON u.conversation_id = c.id AND u.kind = 'user' AND u.ref = ?
        JOIN chat_participants a
          ON a.conversation_id = c.id AND a.kind = 'agent' AND a.ref = ?
       WHERE c.kind = 'dm'
       ORDER BY c.updated_at DESC
       LIMIT 1
    `,
      )
      .get(userRef, agentRef) as RawConversationRow | undefined;
    if (!row) return null;
    return this.summaryFromConversation(row, userRef);
  }

  findOrCreateAgentDm(input: {
    userRef: string;
    agentRef: string;
    agentDisplayName?: string;
  }): ChatConversationSummary {
    const existing = this.findAgentDm(input.userRef, input.agentRef);
    if (existing) return existing;
    return this.createConversation({
      kind: 'dm',
      title: input.agentDisplayName || input.agentRef,
      createdBy: input.userRef,
      participants: [{ kind: 'agent', ref: input.agentRef, displayName: input.agentDisplayName || input.agentRef }],
    });
  }

  findUserDm(userRef: string, otherUserRef: string): ChatConversationSummary | null {
    const normalizedUser = normalizeRef('user', userRef);
    const normalizedOther = normalizeRef('user', otherUserRef);
    const row = this.db
      .prepare(
        `
      SELECT c.*
        FROM chat_conversations c
        JOIN chat_participants u
          ON u.conversation_id = c.id AND u.kind = 'user' AND u.ref = ?
        JOIN chat_participants o
          ON o.conversation_id = c.id AND o.kind = 'user' AND o.ref = ?
       WHERE c.kind = 'dm'
       ORDER BY c.updated_at DESC
       LIMIT 1
    `,
      )
      .get(normalizedUser, normalizedOther) as RawConversationRow | undefined;
    if (!row) return null;
    return this.summaryFromConversation(row, normalizedUser);
  }

  findOrCreateUserDm(input: {
    userRef: string;
    otherUserRef: string;
    otherDisplayName?: string;
  }): ChatConversationSummary {
    const userRef = normalizeRef('user', input.userRef);
    const otherUserRef = normalizeRef('user', input.otherUserRef);
    if (userRef === otherUserRef) {
      throw Object.assign(new Error('self_dm_not_allowed'), { statusCode: 400 });
    }
    const existing = this.findUserDm(userRef, otherUserRef);
    if (existing) return existing;
    return this.createConversation({
      kind: 'dm',
      title: input.otherDisplayName || otherUserRef,
      createdBy: userRef,
      participants: [{ kind: 'user', ref: otherUserRef, displayName: input.otherDisplayName || otherUserRef }],
    });
  }

  searchKnownUsers(query: string, limit = 20): ChatParticipantCandidate[] {
    const q = normalizeRef('user', query);
    const capped = Math.min(Math.max(limit, 1), 50);
    if (!q) return [];
    const like = `%${q.replace(/[%_]/g, '\\$&')}%`;
    const rows = this.db
      .prepare(
        `
      SELECT ref, MAX(display_name) AS display_name
        FROM chat_participants
       WHERE kind = 'user'
         AND (ref LIKE ? ESCAPE '\\' OR display_name LIKE ? ESCAPE '\\')
       GROUP BY ref
       ORDER BY ref ASC
       LIMIT ?
    `,
      )
      .all(like, like, capped) as Array<{ ref: string; display_name: string | null }>;
    return rows.map((row) => ({
      kind: 'user',
      ref: row.ref,
      displayName: row.display_name || row.ref,
      source: 'known',
    }));
  }

  getConversationForUser(id: string, userRef: string): ChatConversationSummary {
    this.assertParticipant(id, 'user', userRef);
    const row = this.db.prepare('SELECT * FROM chat_conversations WHERE id = ?').get(id) as
      | RawConversationRow
      | undefined;
    if (!row) throw new ChatNotFoundError(id);
    return this.summaryFromConversation(row, userRef);
  }

  /**
   * `archived` filter semantics (M4 web redesign contract §B):
   *   - 'exclude' (default): active conversations only (`archived = 0`)
   *   - 'include':           both active and archived
   *   - 'only':              archived conversations only
   */
  listConversationsForUser(
    userRef: string,
    options: { archived?: 'exclude' | 'include' | 'only' } = {},
  ): ChatConversationSummary[] {
    const archived = options.archived ?? 'exclude';
    const archivedClause =
      archived === 'include' ? '' : archived === 'only' ? 'AND c.archived = 1' : 'AND c.archived = 0';
    const rows = this.db
      .prepare(
        `
      SELECT c.*
        FROM chat_conversations c
        JOIN chat_participants p ON p.conversation_id = c.id
       WHERE p.kind = 'user' AND p.ref = ?
       ${archivedClause}
       ORDER BY COALESCE(c.last_message_at, c.updated_at) DESC, c.created_at DESC
    `,
      )
      .all(userRef) as RawConversationRow[];
    return rows.map((row) => this.summaryFromConversation(row, userRef));
  }

  addParticipant(
    conversationId: string,
    actorUserRef: string,
    participant: { kind: ChatParticipantKind; ref: string; displayName?: string },
  ): ChatParticipant {
    this.assertParticipant(conversationId, 'user', actorUserRef);
    const conv = this.db.prepare('SELECT created_by FROM chat_conversations WHERE id = ?').get(conversationId) as
      | { created_by: string }
      | undefined;
    if (!conv) throw new ChatNotFoundError(conversationId);
    if (conv.created_by !== actorUserRef) {
      throw Object.assign(new Error('chat_owner_required'), { statusCode: 403 });
    }
    const now = new Date().toISOString();
    this.db
      .prepare(
        `
      INSERT OR IGNORE INTO chat_participants (conversation_id, kind, ref, display_name, added_by, added_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        conversationId,
        participant.kind,
        normalizeRef(participant.kind, participant.ref),
        participant.displayName || normalizeRef(participant.kind, participant.ref),
        actorUserRef,
        now,
      );
    this.db.prepare('UPDATE chat_conversations SET updated_at = ? WHERE id = ?').run(now, conversationId);
    return this.getParticipant(conversationId, participant.kind, participant.ref)!;
  }

  listParticipants(conversationId: string, userRef: string): ChatParticipant[] {
    this.assertParticipant(conversationId, 'user', userRef);
    return this.listParticipantsUnchecked(conversationId);
  }

  /**
   * Rename a conversation. Any participant may rename (M4 web redesign
   * contract §B: PATCH /api/chat/conversations/:id).
   */
  renameConversation(conversationId: string, actorUserRef: string, title: string): ChatConversationSummary {
    const trimmed = (title || '').trim();
    if (!trimmed) throw Object.assign(new Error('title_required'), { statusCode: 400 });
    this.assertParticipant(conversationId, 'user', actorUserRef);
    const now = new Date().toISOString();
    this.db
      .prepare('UPDATE chat_conversations SET title = ?, updated_at = ? WHERE id = ?')
      .run(trimmed.slice(0, 160), now, conversationId);
    return this.getConversationForUser(conversationId, actorUserRef);
  }

  /**
   * Archive / un-archive a conversation. Any participant may toggle (M4 web
   * redesign contract §B: POST /api/chat/conversations/:id/archive). Intentionally
   * does NOT touch updated_at/last_message_at so archiving never reshuffles the
   * active list ordering (sorted by COALESCE(last_message_at, updated_at)).
   */
  setConversationArchived(conversationId: string, actorUserRef: string, archived: boolean): ChatConversationSummary {
    this.assertParticipant(conversationId, 'user', actorUserRef);
    this.db.prepare('UPDATE chat_conversations SET archived = ? WHERE id = ?').run(archived ? 1 : 0, conversationId);
    return this.getConversationForUser(conversationId, actorUserRef);
  }

  /**
   * Hard-delete a conversation — creator only (M4 web redesign contract §B:
   * DELETE /api/chat/conversations/:id). Cascades participants / messages /
   * read state / runs / run events / run inputs / file metadata rows via the
   * schema's ON DELETE CASCADE FKs (requires `PRAGMA foreign_keys = ON`, set
   * by server.ts and tests/helpers.ts). Physical chat-file payloads on disk
   * under METABOT_CORE_CHAT_FILE_DIR are deliberately NOT removed.
   */
  deleteConversation(conversationId: string, actorUserRef: string): void {
    this.assertParticipant(conversationId, 'user', actorUserRef);
    const conv = this.db.prepare('SELECT created_by FROM chat_conversations WHERE id = ?').get(conversationId) as
      | { created_by: string }
      | undefined;
    if (!conv) throw new ChatNotFoundError(conversationId);
    if (conv.created_by !== actorUserRef) {
      throw Object.assign(new Error('chat_owner_required'), { statusCode: 403 });
    }
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM chat_conversations WHERE id = ?').run(conversationId);
    })();
    this.logger.info({ conversationId, actor: actorUserRef }, 'chat conversation deleted');
  }

  /**
   * Remove a participant (M4 web redesign contract §B:
   * DELETE /api/chat/conversations/:id/participants/:ref). Rules:
   *   - the conversation creator may remove anyone;
   *   - any other participant may only remove themselves;
   *   - the conversation creator can never be removed (no orphan owner).
   */
  removeParticipant(
    conversationId: string,
    actorUserRef: string,
    target: { kind: ChatParticipantKind; ref: string },
  ): ChatParticipant {
    this.assertParticipant(conversationId, 'user', actorUserRef);
    const conv = this.db.prepare('SELECT created_by FROM chat_conversations WHERE id = ?').get(conversationId) as
      | { created_by: string }
      | undefined;
    if (!conv) throw new ChatNotFoundError(conversationId);
    const normalizedRef = normalizeRef(target.kind, target.ref);
    const existing = this.getParticipant(conversationId, target.kind, normalizedRef);
    if (!existing) throw Object.assign(new Error('participant_not_found'), { statusCode: 404 });
    const actorIsCreator = conv.created_by === actorUserRef;
    if (target.kind === 'user' && normalizedRef === conv.created_by) {
      throw Object.assign(new Error('cannot_remove_creator'), { statusCode: 400 });
    }
    if (!actorIsCreator && normalizedRef !== actorUserRef) {
      throw Object.assign(new Error('chat_owner_required'), { statusCode: 403 });
    }
    const now = new Date().toISOString();
    this.db.transaction(() => {
      this.db
        .prepare('DELETE FROM chat_participants WHERE conversation_id = ? AND kind = ? AND ref = ?')
        .run(conversationId, target.kind, normalizedRef);
      this.db.prepare('UPDATE chat_conversations SET updated_at = ? WHERE id = ?').run(now, conversationId);
    })();
    this.logger.info(
      { conversationId, actor: actorUserRef, removedKind: target.kind, removedRef: normalizedRef },
      'chat participant removed',
    );
    return existing;
  }

  appendMessage(input: AppendMessageInput): ChatMessage {
    const content = input.content.trim();
    if (!content) {
      throw Object.assign(new Error('content_required'), { statusCode: 400 });
    }
    this.assertParticipant(input.conversationId, input.senderKind, input.senderRef);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const mentioned = dedupeStrings(input.mentionedAgentRefs || []);
    this.db
      .prepare(
        `
      INSERT INTO chat_messages (
        id, conversation_id, kind, sender_kind, sender_ref, sender_display_name,
        content, mentioned_agent_refs, run_id, reply_to, sender_session_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        id,
        input.conversationId,
        input.kind,
        input.senderKind,
        input.senderRef,
        input.senderDisplayName || input.senderRef,
        content,
        JSON.stringify(mentioned),
        input.runId || null,
        input.replyTo || null,
        input.senderSessionId || null,
        now,
      );
    this.db
      .prepare(
        `
      UPDATE chat_conversations
         SET updated_at = ?, last_message_at = ?
       WHERE id = ?
    `,
      )
      .run(now, now, input.conversationId);
    if (input.senderKind === 'user') {
      this.markReadUnchecked(input.conversationId, input.senderRef, id, now);
    }
    const message = this.getMessage(id)!;
    this.emitLive({ type: 'message.created', conversationId: input.conversationId, message });
    return message;
  }

  listMessages(
    conversationId: string,
    userRef: string,
    options: { limit?: number; before?: string } = {},
  ): ChatMessage[] {
    this.assertParticipant(conversationId, 'user', userRef);
    return this.peekMessages(conversationId, options);
  }

  /**
   * Read conversation messages without a participant check. Callers must
   * authorize access themselves — the Agent Bus session-history route gates on
   * target-Agent registry visibility instead of conversation membership.
   */
  peekMessages(conversationId: string, options: { limit?: number; before?: string } = {}): ChatMessage[] {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    const before = options.before;
    const rows = before
      ? (this.db
          .prepare(
            `
          SELECT m.*,
                 (
                   SELECT e.payload_json
                     FROM chat_run_events e
                    WHERE e.run_id = m.run_id
                      AND json_type(e.payload_json, '$.state.toolCalls') = 'array'
                    ORDER BY e.seq DESC
                    LIMIT 1
                 ) AS run_state_payload_json
            FROM chat_messages m
           WHERE m.conversation_id = ? AND m.rowid < (
             SELECT rowid FROM chat_messages WHERE id = ? AND conversation_id = ?
           )
           ORDER BY m.rowid DESC
           LIMIT ?
        `,
          )
          .all(conversationId, before, conversationId, limit) as RawMessageRow[])
      : (this.db
          .prepare(
            `
          SELECT m.*,
                 (
                   SELECT e.payload_json
                     FROM chat_run_events e
                    WHERE e.run_id = m.run_id
                      AND json_type(e.payload_json, '$.state.toolCalls') = 'array'
                    ORDER BY e.seq DESC
                    LIMIT 1
                 ) AS run_state_payload_json
            FROM chat_messages m
           WHERE m.conversation_id = ?
           ORDER BY m.rowid DESC
           LIMIT ?
        `,
          )
          .all(conversationId, limit) as RawMessageRow[]);
    return rows.map(rowToMessage).reverse();
  }

  /**
   * Content of the conversation's first message (insertion order), or null
   * when the room is empty. Same no-auth contract as peekMessages — callers
   * authorize access themselves.
   */
  firstMessageContent(conversationId: string): string | null {
    const row = this.db
      .prepare('SELECT content FROM chat_messages WHERE conversation_id = ? ORDER BY rowid ASC LIMIT 1')
      .get(conversationId) as { content: string } | undefined;
    return row?.content ?? null;
  }

  markRead(conversationId: string, userRef: string, messageId: string | null): ChatReadState {
    this.assertParticipant(conversationId, 'user', userRef);
    if (messageId !== null) {
      const row = this.db
        .prepare('SELECT id FROM chat_messages WHERE conversation_id = ? AND id = ?')
        .get(conversationId, messageId);
      if (!row) throw Object.assign(new Error('message_not_found'), { statusCode: 404 });
    }
    const now = new Date().toISOString();
    this.markReadUnchecked(conversationId, userRef, messageId, now);
    return this.getReadState(conversationId, userRef)!;
  }

  createRun(input: CreateRunInput): ChatRun {
    this.assertParticipant(input.conversationId, 'agent', input.targetAgentRef);
    const trigger = this.getMessage(input.triggerMessageId);
    if (!trigger || trigger.conversationId !== input.conversationId) {
      throw Object.assign(new Error('trigger_message_not_found'), { statusCode: 404 });
    }
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `
      INSERT INTO chat_runs (
        id, conversation_id, trigger_message_id, target_agent_ref, engine, model, idempotency_owner, idempotency_key,
        presentation_json, status,
        created_at, updated_at, completed_at, error, final_message_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, ?, NULL, NULL, NULL)
    `,
      )
      .run(
        id,
        input.conversationId,
        input.triggerMessageId,
        input.targetAgentRef,
        cleanOptional(input.engine),
        cleanOptional(input.model),
        cleanOptional(input.idempotencyOwner),
        cleanOptional(input.idempotencyKey),
        input.presentation ? JSON.stringify(input.presentation) : null,
        now,
        now,
      );
    const run = this.getRun(id)!;
    this.emitLive({ type: 'run.updated', conversationId: input.conversationId, run });
    return run;
  }

  appendMessageAndCreateRun(
    messageInput: AppendMessageInput,
    runInput: Omit<CreateRunInput, 'triggerMessageId'>,
  ): { message: ChatMessage; run: ChatRun; idempotentReplay: boolean } {
    return this.db.transaction(() => {
      if (runInput.idempotencyOwner && runInput.idempotencyKey) {
        const existing = this.getRunByIdempotency(runInput.idempotencyOwner, runInput.idempotencyKey);
        if (existing) {
          if (existing.targetAgentRef !== runInput.targetAgentRef) {
            throw Object.assign(new Error('idempotency_key_target_mismatch'), { statusCode: 409 });
          }
          if (existing.conversationId !== runInput.conversationId) {
            throw Object.assign(new Error('idempotency_key_session_mismatch'), { statusCode: 409 });
          }
          if (JSON.stringify(existing.presentation) !== JSON.stringify(runInput.presentation ?? null)) {
            throw Object.assign(new Error('idempotency_key_presentation_mismatch'), { statusCode: 409 });
          }
          const message = this.getMessage(existing.triggerMessageId);
          if (!message) throw Object.assign(new Error('trigger_message_not_found'), { statusCode: 404 });
          return { message, run: existing, idempotentReplay: true };
        }
      }
      const message = this.appendMessage(messageInput);
      const run = this.createRun({ ...runInput, triggerMessageId: message.id });
      return { message, run, idempotentReplay: false };
    })();
  }

  appendMessageAndQueueRunInput(input: AppendRunInput): { message: ChatMessage; input: ChatRunInput } {
    return this.db.transaction(() => {
      const content = input.content.trim();
      if (!content) throw Object.assign(new Error('content_required'), { statusCode: 400 });
      if (content.startsWith('/')) {
        throw Object.assign(new Error('run_input_slash_command_not_allowed'), { statusCode: 400 });
      }
      const run = this.getRun(input.runId);
      if (!run) throw Object.assign(new Error('run_not_found'), { statusCode: 404 });
      this.assertParticipant(run.conversationId, 'user', input.senderRef);
      if (isTerminalRun(run)) throw Object.assign(new Error('run_terminal'), { statusCode: 409 });
      if (
        (run.status !== 'running' && run.status !== 'waiting_user') ||
        run.attempt < 1 ||
        !run.leasedBy ||
        !run.leasedUntil ||
        run.leasedUntil <= new Date().toISOString()
      ) {
        throw Object.assign(new Error('run_not_active'), { statusCode: 409 });
      }
      this.pruneSettledRunInputAudit(run.id);
      const pending = this.db
        .prepare("SELECT COUNT(*) AS count FROM chat_run_inputs WHERE run_id = ? AND status = 'pending'")
        .get(run.id) as { count: number };
      if (pending.count >= MAX_PENDING_RUN_INPUTS) {
        throw Object.assign(new Error('run_input_queue_full'), { statusCode: 429 });
      }

      const message = this.appendMessage({
        conversationId: run.conversationId,
        kind: 'user',
        senderKind: 'user',
        senderRef: input.senderRef,
        senderDisplayName: input.senderDisplayName || input.senderRef,
        content,
        mentionedAgentRefs: [],
        runId: run.id,
      });
      const now = message.createdAt;
      const inputId = crypto.randomUUID();
      this.db
        .prepare(
          `
        INSERT INTO chat_run_inputs (
          id, run_id, message_id, status, attempt, reason, created_at, updated_at, settled_at
        ) VALUES (?, ?, ?, 'pending', ?, NULL, ?, ?, NULL)
      `,
        )
        .run(inputId, run.id, message.id, run.attempt, now, now);
      return { message, input: this.getRunInput(inputId)! };
    })();
  }

  getRunInput(inputId: string): ChatRunInput | null {
    const row = this.db
      .prepare(
        `
      SELECT i.*, m.sender_ref, m.content AS text
        FROM chat_run_inputs i
        JOIN chat_messages m ON m.id = i.message_id
       WHERE i.id = ?
    `,
      )
      .get(inputId) as RawRunInputRow | undefined;
    return row ? rowToRunInput(row) : null;
  }

  listPendingRunInputsForLease(input: {
    runId: string;
    leaseHolder: string;
    attempt: number;
    limit?: number;
  }): ChatRunInput[] {
    const requestedLimit = Number.isFinite(input.limit) ? Math.trunc(input.limit ?? 50) : 50;
    const limit = Math.min(Math.max(requestedLimit, 1), MAX_RUN_INPUT_LIST_LIMIT);
    return this.db.transaction(() => {
      const run = this.getRun(input.runId);
      if (!run) throw Object.assign(new Error('run_not_found'), { statusCode: 404 });
      this.assertActiveLease(run, input.leaseHolder, input.attempt);
      const rows = this.db
        .prepare(
          `
        SELECT id
          FROM chat_run_inputs
         WHERE run_id = ? AND status = 'pending'
         ORDER BY created_at ASC, id ASC
         LIMIT ?
      `,
        )
        .all(run.id, limit) as Array<{ id: string }>;
      if (rows.length === 0) return [];
      const now = new Date().toISOString();
      const claim = this.db.prepare(`
        UPDATE chat_run_inputs
           SET attempt = ?, updated_at = ?
         WHERE id = ? AND run_id = ? AND status = 'pending'
      `);
      const claimed: ChatRunInput[] = [];
      for (const row of rows) {
        if (claim.run(input.attempt, now, row.id, run.id).changes !== 1) continue;
        const item = this.getRunInput(row.id);
        if (item) claimed.push(item);
      }
      return claimed;
    })();
  }

  settleRunInputForLease(input: SettleRunInput): ChatRunInput {
    return this.db.transaction(() => {
      const run = this.getRun(input.runId);
      if (!run) throw Object.assign(new Error('run_not_found'), { statusCode: 404 });
      this.assertActiveLease(run, input.leaseHolder, input.attempt);
      const current = this.getRunInput(input.inputId);
      if (!current || current.runId !== run.id) {
        throw Object.assign(new Error('run_input_not_found'), { statusCode: 404 });
      }
      if (current.attempt !== input.attempt) {
        throw Object.assign(new Error('run_input_attempt_stale'), { statusCode: 409 });
      }
      if (current.status === input.disposition) return current;
      if (current.status !== 'pending') {
        throw Object.assign(new Error('run_input_already_settled'), { statusCode: 409 });
      }
      const now = new Date().toISOString();
      const reason = input.disposition === 'acked' ? null : cleanRunInputReason(input.reason);
      const result = this.db
        .prepare(
          `
        UPDATE chat_run_inputs
           SET status = ?, reason = ?, updated_at = ?, settled_at = ?
         WHERE id = ? AND run_id = ? AND status = 'pending' AND attempt = ?
      `,
        )
        .run(input.disposition, reason, now, now, current.inputId, run.id, input.attempt);
      if (result.changes !== 1) {
        throw Object.assign(new Error('run_input_settle_conflict'), { statusCode: 409 });
      }
      const settled = this.getRunInput(current.inputId)!;
      this.pruneSettledRunInputAudit(run.id);
      return settled;
    })();
  }

  getRunForUser(runId: string, userRef: string): ChatRun {
    const run = this.getRun(runId);
    if (!run) throw Object.assign(new Error('run_not_found'), { statusCode: 404 });
    this.assertParticipant(run.conversationId, 'user', userRef);
    return run;
  }

  getRun(runId: string): ChatRun | null {
    const row = this.db.prepare('SELECT * FROM chat_runs WHERE id = ?').get(runId) as RawRunRow | undefined;
    return row ? rowToRun(row) : null;
  }

  nextRunEventSeq(runId: string): number {
    const row = this.db
      .prepare('SELECT COALESCE(MAX(seq), 0) AS max_seq FROM chat_run_events WHERE run_id = ?')
      .get(runId) as { max_seq: number };
    return Math.max(1, Number(row.max_seq) + 1);
  }

  listRunEvents(runId: string): ChatRunEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM chat_run_events WHERE run_id = ? ORDER BY seq ASC')
      .all(runId) as RawRunEventRow[];
    return rows.map(rowToRunEvent);
  }

  getRunByIdempotency(owner: string, key: string): ChatRun | null {
    const row = this.db
      .prepare('SELECT * FROM chat_runs WHERE idempotency_owner = ? AND idempotency_key = ?')
      .get(owner, key) as RawRunRow | undefined;
    return row ? rowToRun(row) : null;
  }

  getRunByTriggerMessageId(messageId: string): ChatRun | null {
    const row = this.db
      .prepare('SELECT * FROM chat_runs WHERE trigger_message_id = ? ORDER BY created_at DESC, id DESC LIMIT 1')
      .get(messageId) as RawRunRow | undefined;
    return row ? rowToRun(row) : null;
  }

  getMessageForUser(messageId: string, userRef: string): ChatMessage {
    const message = this.getMessage(messageId);
    if (!message) throw Object.assign(new Error('message_not_found'), { statusCode: 404 });
    this.assertParticipant(message.conversationId, 'user', userRef);
    return message;
  }

  listRuns(conversationId: string, userRef: string): ChatRun[] {
    this.assertParticipant(conversationId, 'user', userRef);
    const rows = this.db
      .prepare(
        `
      SELECT * FROM chat_runs
       WHERE conversation_id = ?
       ORDER BY created_at ASC, id ASC
    `,
      )
      .all(conversationId) as RawRunRow[];
    return rows.map(rowToRun);
  }

  leaseRunsForAgent(input: {
    agentRef: string;
    leaseHolder: string;
    max?: number;
    leaseMs?: number;
    maxAttempts?: number;
  }): LeaseRunsResult {
    const max = Math.min(Math.max(Math.trunc(input.max ?? 1), 1), 10);
    const leaseMs = Math.min(Math.max(Math.trunc(input.leaseMs ?? 60_000), 1), 300_000);
    const maxAttempts =
      Number.isFinite(input.maxAttempts) && input.maxAttempts && input.maxAttempts > 0
        ? Math.min(Math.max(Math.trunc(input.maxAttempts), 1), 100)
        : null;
    const cleanupLimit = 500;
    const now = new Date().toISOString();
    const until = new Date(Date.now() + leaseMs).toISOString();
    const tx = this.db.transaction(() => {
      const selectEligible = this.db.prepare(`
	      SELECT *
	        FROM chat_runs
	       WHERE target_agent_ref = ?
	         AND status IN ('queued', 'running', 'waiting_user')
	         AND (
	           status = 'queued'
	           OR leased_until IS NULL
	           OR leased_until <= ?
	         )
	         AND NOT EXISTS (
	           SELECT 1
	             FROM chat_runs active
	            WHERE active.id <> chat_runs.id
	              AND active.conversation_id = chat_runs.conversation_id
	              AND active.target_agent_ref = chat_runs.target_agent_ref
	              AND active.status IN ('running', 'waiting_user')
	              AND active.leased_until > ?
	         )
	       ORDER BY created_at ASC, id ASC
	       LIMIT 50
	    `);

      const update = this.db.prepare(`
	      UPDATE chat_runs
	         SET status = 'running',
	             leased_by = ?,
	             leased_until = ?,
	             attempt = COALESCE(attempt, 0) + 1,
	             last_heartbeat_at = ?,
	             updated_at = ?
	       WHERE id = ?
	         AND status IN ('queued', 'running', 'waiting_user')
	         AND (
	           status = 'queued'
	           OR leased_until IS NULL
	           OR leased_until <= ?
	         )
	         AND NOT EXISTS (
	           SELECT 1
	             FROM chat_runs active
	            WHERE active.id <> chat_runs.id
	              AND active.conversation_id = chat_runs.conversation_id
	              AND active.target_agent_ref = chat_runs.target_agent_ref
	              AND active.status IN ('running', 'waiting_user')
	              AND active.leased_until > ?
	         )
	    `);
      const deadLetter = this.db.prepare(`
	      UPDATE chat_runs
	         SET status = 'failed',
	             updated_at = ?,
	             completed_at = ?,
	             error = 'bus_dead_letter:max_attempts',
	             leased_until = NULL
	       WHERE id = ?
	         AND status IN ('running', 'waiting_user')
	         AND leased_until IS NOT NULL
	         AND leased_until <= ?
	         AND COALESCE(attempt, 0) >= ?
	    `);
      const leased: LeasedRun[] = [];
      const changedRuns: ChatRun[] = [];
      let deadLettered = 0;
      while (leased.length < max && deadLettered < cleanupLimit) {
        const rows = selectEligible.all(input.agentRef, now, now) as RawRunRow[];
        if (rows.length === 0) break;
        let progressed = false;
        for (const row of rows) {
          if (leased.length >= max || deadLettered >= cleanupLimit) break;
          if (maxAttempts !== null && row.status !== 'queued' && (row.attempt ?? 0) >= maxAttempts) {
            const result = deadLetter.run(now, now, row.id, now, maxAttempts);
            if (result.changes === 1) {
              deadLettered++;
              progressed = true;
              const deadRun = this.getRun(row.id);
              if (deadRun) changedRuns.push(deadRun);
            }
            continue;
          }
          const result = update.run(input.leaseHolder, until, now, now, row.id, now, now);
          if (result.changes !== 1) continue;
          const run = this.getRun(row.id);
          const triggerMessage = this.getMessage(row.trigger_message_id);
          if (run && triggerMessage) {
            leased.push({ run, triggerMessage });
            changedRuns.push(run);
            progressed = true;
          }
        }
        if (!progressed) break;
      }
      return { leased, deadLettered, changedRuns };
    });
    const result = tx();
    // Leasing moves runs queued → running (or → failed via dead-letter); SSE
    // subscribers on /api/chat/conversations/:id/stream track these (M4 §C).
    for (const run of result.changedRuns) {
      this.emitLive({ type: 'run.updated', conversationId: run.conversationId, run });
    }
    return { leased: result.leased, deadLettered: result.deadLettered };
  }

  inspectRunBacklogForAgent(input: { agentRef: string; limit?: number }): AgentRunBacklog {
    const requestedLimit = Number.isFinite(input.limit) ? input.limit : 10;
    const limit = Math.min(Math.max(Math.trunc(requestedLimit ?? 10), 1), 50);
    const now = new Date().toISOString();
    const summaryRow = this.db
      .prepare(
        `
      SELECT
        SUM(CASE WHEN status = 'queued' THEN 1 ELSE 0 END) AS queued,
        SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) AS running,
        SUM(CASE WHEN status = 'running' AND leased_until IS NOT NULL AND leased_until <= ? THEN 1 ELSE 0 END)
          AS expired_leases,
        SUM(CASE WHEN status = 'failed' AND error = 'bus_dead_letter:max_attempts' THEN 1 ELSE 0 END)
          AS dead_lettered,
        MIN(created_at) AS oldest_created_at
        FROM chat_runs
       WHERE target_agent_ref = ?
         AND (
           status IN ('queued', 'running')
           OR (status = 'failed' AND error = 'bus_dead_letter:max_attempts')
         )
    `,
      )
      .get(now, input.agentRef) as
      | {
          queued: number | null;
          running: number | null;
          expired_leases: number | null;
          dead_lettered: number | null;
          oldest_created_at: string | null;
        }
      | undefined;
    const rows = this.db
      .prepare(
        `
      SELECT *
        FROM chat_runs
       WHERE target_agent_ref = ?
         AND status IN ('queued', 'running')
       ORDER BY created_at ASC, id ASC
       LIMIT ?
    `,
      )
      .all(input.agentRef, limit) as RawRunRow[];
    return {
      summary: {
        queued: Number(summaryRow?.queued ?? 0),
        running: Number(summaryRow?.running ?? 0),
        expiredLeases: Number(summaryRow?.expired_leases ?? 0),
        deadLettered: Number(summaryRow?.dead_lettered ?? 0),
        oldestCreatedAt: summaryRow?.oldest_created_at ?? null,
      },
      runs: rows.map(rowToRun),
    };
  }

  heartbeatRunLease(runId: string, leaseHolder: string, attempt: number, leaseMs?: number): ChatRun {
    const leaseMsClean = Math.min(Math.max(Math.trunc(leaseMs ?? 60_000), 1_000), 300_000);
    const run = this.getRun(runId);
    if (!run) throw Object.assign(new Error('run_not_found'), { statusCode: 404 });
    this.assertActiveLease(run, leaseHolder, attempt);
    const now = new Date().toISOString();
    const until = new Date(Date.now() + leaseMsClean).toISOString();
    this.db
      .prepare(
        `
	      UPDATE chat_runs
	         SET leased_until = ?, last_heartbeat_at = ?, updated_at = ?
	       WHERE id = ? AND leased_by = ? AND status NOT IN ('completed', 'failed', 'canceled')
	    `,
      )
      .run(until, now, now, runId, leaseHolder);
    return this.getRun(runId)!;
  }

  appendRunEventForLease(input: AppendRunEventInput, leaseHolder: string, attempt: number): ChatRunEvent {
    const run = this.getRun(input.runId);
    if (!run) throw Object.assign(new Error('run_not_found'), { statusCode: 404 });
    this.assertActiveLease(run, leaseHolder, attempt);
    return this.appendRunEvent(input);
  }

  cancelRun(runId: string): ChatRun {
    const run = this.getRun(runId);
    if (!run) throw Object.assign(new Error('run_not_found'), { statusCode: 404 });
    if (isTerminalRun(run)) return run;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `
	      UPDATE chat_runs
	         SET status = 'canceled',
	             updated_at = ?,
	             completed_at = ?,
	             cancel_requested_at = ?,
	             leased_until = NULL
	       WHERE id = ? AND status NOT IN ('completed', 'failed', 'canceled')
	    `,
      )
      .run(now, now, now, runId);
    const next = this.getRun(runId)!;
    this.emitLive({ type: 'run.updated', conversationId: next.conversationId, run: next });
    return next;
  }

  appendRunEvent(input: AppendRunEventInput): ChatRunEvent {
    if (!Number.isInteger(input.seq) || input.seq < 0) {
      throw Object.assign(new Error('seq_required'), { statusCode: 400 });
    }
    const run = this.getRun(input.runId);
    if (!run) throw Object.assign(new Error('run_not_found'), { statusCode: 404 });

    const tx = this.db.transaction((): { event: ChatRunEvent; inserted: boolean } => {
      const payloadJson = JSON.stringify(input.payload);
      const existing = this.db
        .prepare('SELECT * FROM chat_run_events WHERE run_id = ? AND seq = ?')
        .get(input.runId, input.seq) as RawRunEventRow | undefined;
      if (existing) {
        if (existing.kind !== input.kind || existing.payload_json !== payloadJson) {
          throw Object.assign(new Error('run_event_seq_conflict'), { statusCode: 409 });
        }
        return { event: rowToRunEvent(existing), inserted: false };
      }
      if (isTerminalRun(run)) {
        throw Object.assign(new Error('run_terminal'), { statusCode: 409 });
      }

      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      this.db
        .prepare(
          `
        INSERT INTO chat_run_events (id, run_id, seq, kind, payload_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
        )
        .run(id, input.runId, input.seq, input.kind, payloadJson, now);

      if (input.kind === 'state') {
        this.updateRunStatus(input.runId, payloadStatus(input.payload) || 'running', now);
      } else if (input.kind === 'question') {
        this.updateRunStatus(input.runId, 'waiting_user', now);
      } else if (input.kind === 'error') {
        this.updateRunStatus(
          input.runId,
          payloadStatus(input.payload) === 'canceled' ? 'canceled' : 'failed',
          now,
          payloadError(input.payload),
        );
      } else if (input.kind === 'complete') {
        this.completeRun(run, input.payload, now);
      } else if (input.kind === 'file') {
        this.recordFilesFromPayload(run, input.payload, now);
        this.updateRunStatus(input.runId, run.status === 'queued' ? 'running' : run.status, now);
      }

      const row = this.db.prepare('SELECT * FROM chat_run_events WHERE id = ?').get(id) as RawRunEventRow;
      return { event: rowToRunEvent(row), inserted: true };
    });
    const { event, inserted } = tx();
    // Only genuinely new rows fan out — idempotent re-POSTs of the same seq
    // must not duplicate onto SSE streams (M4 §C run.event).
    if (inserted) {
      this.emitLive({ type: 'run.event', conversationId: run.conversationId, runId: run.id, event });
    }
    return event;
  }

  listRunEventsForUser(runId: string, userRef: string): ChatRunEvent[] {
    const run = this.getRunForUser(runId, userRef);
    return this.listRunEvents(run.id);
  }

  createFile(input: CreateFileInput): ChatFile {
    this.assertParticipant(input.conversationId, 'user', input.createdBy);
    return this.createFileUnchecked(input, new Date().toISOString());
  }

  listFiles(conversationId: string, userRef: string): ChatFile[] {
    this.assertParticipant(conversationId, 'user', userRef);
    const rows = this.db
      .prepare(
        `
      SELECT * FROM chat_files
       WHERE conversation_id = ?
       ORDER BY created_at ASC, id ASC
    `,
      )
      .all(conversationId) as RawFileRow[];
    return rows.map(rowToFile);
  }

  private updateRunStatus(runId: string, status: ChatRunStatus, updatedAt: string, error?: string | null): void {
    this.db
      .prepare(
        `
      UPDATE chat_runs
         SET status = ?, updated_at = ?, error = COALESCE(?, error)
       WHERE id = ? AND status NOT IN ('completed', 'failed', 'canceled')
    `,
      )
      .run(status, updatedAt, error ?? null, runId);
    const run = this.getRun(runId);
    if (run) this.emitLive({ type: 'run.updated', conversationId: run.conversationId, run });
  }

  private assertActiveLease(run: ChatRun, leaseHolder: string, attempt: number): void {
    if (isTerminalRun(run)) throw Object.assign(new Error('run_terminal'), { statusCode: 409 });
    if (run.leasedBy !== leaseHolder) throw Object.assign(new Error('lease_required'), { statusCode: 409 });
    if (!Number.isInteger(attempt) || attempt < 1) {
      throw Object.assign(new Error('lease_attempt_required'), { statusCode: 400 });
    }
    if (run.attempt !== attempt) throw Object.assign(new Error('lease_stale'), { statusCode: 409 });
    if (!run.leasedUntil || run.leasedUntil <= new Date().toISOString()) {
      throw Object.assign(new Error('lease_expired'), { statusCode: 409 });
    }
  }

  private pruneSettledRunInputAudit(runId: string): void {
    this.db
      .prepare(
        `
      DELETE FROM chat_run_inputs
       WHERE run_id = ?
         AND id IN (
           SELECT id
             FROM chat_run_inputs
            WHERE run_id = ? AND status IN ('acked', 'rejected')
            ORDER BY updated_at DESC, id DESC
            LIMIT -1 OFFSET ?
         )
    `,
      )
      .run(runId, runId, MAX_SETTLED_RUN_INPUT_AUDIT_ROWS);
  }

  private completeRun(run: ChatRun, payload: Record<string, unknown>, at: string): void {
    const fresh = this.getRun(run.id);
    if (!fresh || fresh.finalMessageId) return;
    const content = payloadContent(payload);
    if (!content) throw Object.assign(new Error('complete_content_required'), { statusCode: 400 });
    const messageId = crypto.randomUUID();
    this.db
      .prepare(
        `
      INSERT INTO chat_messages (
        id, conversation_id, kind, sender_kind, sender_ref, sender_display_name,
        content, mentioned_agent_refs, run_id, created_at
      ) VALUES (?, ?, 'assistant', 'agent', ?, ?, ?, '[]', ?, ?)
    `,
      )
      .run(messageId, fresh.conversationId, fresh.targetAgentRef, fresh.targetAgentRef, content, fresh.id, at);
    this.db
      .prepare(
        `
      UPDATE chat_runs
         SET status = 'completed', updated_at = ?, completed_at = ?, final_message_id = ?
       WHERE id = ?
    `,
      )
      .run(at, at, messageId, fresh.id);
    this.db
      .prepare(
        `
      UPDATE chat_conversations
         SET updated_at = ?, last_message_at = ?
       WHERE id = ?
    `,
      )
      .run(at, at, fresh.conversationId);
    // Completion surfaces two live events (M4 §C): the assistant message...
    const message = this.getMessage(messageId);
    if (message) this.emitLive({ type: 'message.created', conversationId: fresh.conversationId, message });
    // ...and the terminal run state.
    const completedRun = this.getRun(fresh.id);
    if (completedRun) this.emitLive({ type: 'run.updated', conversationId: fresh.conversationId, run: completedRun });
  }

  private recordFilesFromPayload(run: ChatRun, payload: Record<string, unknown>, at: string): void {
    const rawFiles = Array.isArray(payload.files) ? payload.files : [payload];
    for (const raw of rawFiles) {
      if (!raw || typeof raw !== 'object') continue;
      const file = raw as Record<string, unknown>;
      const name = typeof file.name === 'string' ? file.name.trim() : '';
      if (!name) continue;
      const mimeType =
        typeof file.mimeType === 'string'
          ? file.mimeType
          : typeof file.mime_type === 'string'
            ? file.mime_type
            : 'application/octet-stream';
      const sizeBytes =
        typeof file.sizeBytes === 'number'
          ? file.sizeBytes
          : typeof file.size_bytes === 'number'
            ? file.size_bytes
            : null;
      const storageKey = typeof file.storageKey === 'string' ? file.storageKey : undefined;
      this.createFileUnchecked(
        {
          conversationId: run.conversationId,
          runId: run.id,
          name,
          mimeType,
          sizeBytes,
          storageKey,
          createdBy: run.targetAgentRef,
        },
        at,
      );
    }
  }

  private createFileUnchecked(input: CreateFileInput, at: string): ChatFile {
    const storageKey = normalizeStorageKey(input.storageKey);
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `
      INSERT INTO chat_files (
        id, conversation_id, message_id, run_id, name, mime_type,
        size_bytes, storage_key, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        id,
        input.conversationId,
        input.messageId || null,
        input.runId || null,
        input.name.trim(),
        input.mimeType || 'application/octet-stream',
        input.sizeBytes ?? null,
        storageKey,
        input.createdBy,
        at,
      );
    const row = this.db.prepare('SELECT * FROM chat_files WHERE id = ?').get(id) as RawFileRow;
    const file = rowToFile(row);
    this.emitLive({ type: 'file.created', conversationId: file.conversationId, file });
    return file;
  }

  private assertParticipant(conversationId: string, kind: ChatParticipantKind, ref: string): void {
    const exists = this.db
      .prepare(
        `
      SELECT 1 FROM chat_participants
       WHERE conversation_id = ? AND kind = ? AND ref = ?
    `,
      )
      .get(conversationId, kind, ref);
    if (exists) return;
    const conv = this.db.prepare('SELECT 1 FROM chat_conversations WHERE id = ?').get(conversationId);
    if (!conv) throw new ChatNotFoundError(conversationId);
    throw new ChatForbiddenError();
  }

  private getParticipant(conversationId: string, kind: ChatParticipantKind, ref: string): ChatParticipant | null {
    const row = this.db
      .prepare(
        `
      SELECT * FROM chat_participants WHERE conversation_id = ? AND kind = ? AND ref = ?
    `,
      )
      .get(conversationId, kind, ref) as RawParticipantRow | undefined;
    return row ? rowToParticipant(row) : null;
  }

  /**
   * Insert a participant row without any ownership/actor checks (INSERT OR
   * IGNORE). Callers authorize access themselves — the Agent Bus send route
   * uses it to join a sender to a session room before appending its message,
   * since room membership (not sender identity) is what appendMessage checks.
   */
  ensureParticipantUnchecked(
    conversationId: string,
    participant: { kind: ChatParticipantKind; ref: string; displayName?: string; addedBy?: string },
  ): void {
    const normalizedRef = normalizeRef(participant.kind, participant.ref);
    if (!normalizedRef.trim()) return;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `
      INSERT OR IGNORE INTO chat_participants (conversation_id, kind, ref, display_name, added_by, added_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        conversationId,
        participant.kind,
        normalizedRef,
        participant.displayName || normalizedRef,
        participant.addedBy || normalizedRef,
        now,
      );
  }

  private listParticipantsUnchecked(conversationId: string): ChatParticipant[] {
    const rows = this.db
      .prepare(
        `
      SELECT * FROM chat_participants WHERE conversation_id = ? ORDER BY kind DESC, added_at ASC
    `,
      )
      .all(conversationId) as RawParticipantRow[];
    return rows.map(rowToParticipant);
  }

  getMessage(id: string): ChatMessage | null {
    const row = this.db
      .prepare(
        `
      SELECT m.*,
             (
               SELECT e.payload_json
                 FROM chat_run_events e
                WHERE e.run_id = m.run_id
                  AND json_type(e.payload_json, '$.state.toolCalls') = 'array'
                ORDER BY e.seq DESC
                LIMIT 1
             ) AS run_state_payload_json
        FROM chat_messages m
       WHERE m.id = ?
    `,
      )
      .get(id) as RawMessageRow | undefined;
    return row ? rowToMessage(row) : null;
  }

  private getReadState(conversationId: string, userRef: string): ChatReadState | null {
    const row = this.db
      .prepare(
        `
      SELECT * FROM chat_read_state WHERE conversation_id = ? AND user_ref = ?
    `,
      )
      .get(conversationId, userRef) as RawReadStateRow | undefined;
    return row ? rowToReadState(row) : null;
  }

  private markReadUnchecked(conversationId: string, userRef: string, messageId: string | null, at: string): void {
    this.db
      .prepare(
        `
      INSERT INTO chat_read_state (conversation_id, user_ref, last_read_message_id, last_read_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(conversation_id, user_ref) DO UPDATE SET
        last_read_message_id = excluded.last_read_message_id,
        last_read_at = excluded.last_read_at
    `,
      )
      .run(conversationId, userRef, messageId, at);
  }

  private summaryFromConversation(row: RawConversationRow, userRef: string): ChatConversationSummary {
    const conversation = rowToConversation(row);
    const lastRow = this.db
      .prepare(
        `
      SELECT m.*,
             (
               SELECT e.payload_json
                 FROM chat_run_events e
                WHERE e.run_id = m.run_id
                  AND json_type(e.payload_json, '$.state.toolCalls') = 'array'
                ORDER BY e.seq DESC
                LIMIT 1
             ) AS run_state_payload_json
        FROM chat_messages m
       WHERE m.conversation_id = ?
       ORDER BY m.rowid DESC
       LIMIT 1
    `,
      )
      .get(row.id) as RawMessageRow | undefined;
    const read = this.getReadState(row.id, userRef);
    const unreadCount = countUnread(this.db, row.id, read?.lastReadMessageId || null, userRef);
    return {
      ...conversation,
      participants: this.listParticipantsUnchecked(row.id),
      lastMessage: lastRow ? rowToMessage(lastRow) : null,
      unreadCount,
    };
  }
}

function rowToConversation(row: RawConversationRow): ChatConversation {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
    archived: row.archived === 1,
  };
}

function rowToParticipant(row: RawParticipantRow): ChatParticipant {
  return {
    conversationId: row.conversation_id,
    kind: row.kind,
    ref: row.ref,
    displayName: row.display_name,
    addedBy: row.added_by,
    addedAt: row.added_at,
  };
}

function rowToMessage(row: RawMessageRow): ChatMessage {
  const toolSummary = parseToolSummary(row.run_state_payload_json);
  return {
    id: row.id,
    conversationId: row.conversation_id,
    kind: row.kind,
    senderKind: row.sender_kind,
    senderRef: row.sender_ref,
    senderDisplayName: row.sender_display_name,
    content: row.content,
    mentionedAgentRefs: parseStringArray(row.mentioned_agent_refs),
    runId: row.run_id,
    ...(row.reply_to ? { replyTo: row.reply_to } : {}),
    ...(row.sender_session_id ? { senderSessionId: row.sender_session_id } : {}),
    ...(toolSummary ? { toolSummary } : {}),
    createdAt: row.created_at,
  };
}

function parseToolSummary(payloadJson: string | null | undefined): ChatToolSummary | undefined {
  if (!payloadJson) return undefined;
  try {
    const payload = JSON.parse(payloadJson) as Record<string, unknown>;
    const state = payload.state;
    if (!state || typeof state !== 'object' || Array.isArray(state)) return undefined;
    const toolCalls = (state as Record<string, unknown>).toolCalls;
    if (!Array.isArray(toolCalls) || toolCalls.length === 0) return undefined;

    const counts = new Map<string, number>();
    for (const item of toolCalls) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const tool = item as Record<string, unknown>;
      const rawName = typeof tool.name === 'string' ? tool.name : tool.toolName;
      const name = typeof rawName === 'string' ? rawName.trim() : '';
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const items = [...counts].map(([name, count]) => ({ name, count }));
    const total = items.reduce((sum, item) => sum + item.count, 0);
    return total > 0 ? { total, items } : undefined;
  } catch {
    return undefined;
  }
}

function rowToReadState(row: RawReadStateRow): ChatReadState {
  return {
    conversationId: row.conversation_id,
    userRef: row.user_ref,
    lastReadMessageId: row.last_read_message_id,
    lastReadAt: row.last_read_at,
  };
}

function rowToRun(row: RawRunRow): ChatRun {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    triggerMessageId: row.trigger_message_id,
    targetAgentRef: row.target_agent_ref,
    engine: row.engine,
    model: row.model,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    error: row.error,
    finalMessageId: row.final_message_id,
    leasedBy: row.leased_by ?? null,
    leasedUntil: row.leased_until ?? null,
    attempt: row.attempt ?? 0,
    lastHeartbeatAt: row.last_heartbeat_at ?? null,
    cancelRequestedAt: row.cancel_requested_at ?? null,
    idempotencyOwner: row.idempotency_owner ?? null,
    idempotencyKey: row.idempotency_key ?? null,
    presentation: parseRunPresentation(row.presentation_json),
  };
}

function parseRunPresentation(raw: string | null): ChatRunPresentation | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (
      (value.mode !== 'child-direct' && value.mode !== 'origin-proxy') ||
      typeof value.chatId !== 'string' ||
      typeof value.targetAgentRef !== 'string' ||
      typeof value.requestedBy !== 'string'
    ) {
      return null;
    }
    return {
      mode: value.mode,
      chatId: value.chatId,
      targetAgentRef: value.targetAgentRef,
      requestedBy: value.requestedBy,
      ...(typeof value.originBotName === 'string' && value.originBotName ? { originBotName: value.originBotName } : {}),
      ...(value.wakeLead === true ? { wakeLead: true } : {}),
      ...(typeof value.teamName === 'string' && value.teamName ? { teamName: value.teamName } : {}),
    };
  } catch {
    return null;
  }
}

function cleanOptional(value: string | null | undefined): string | null {
  const clean = typeof value === 'string' ? value.trim() : '';
  return clean || null;
}

function cleanRunInputReason(value: string | null | undefined): string {
  const clean = typeof value === 'string' ? value.trim().slice(0, 500) : '';
  return clean || 'rejected_by_agent';
}

function rowToRunEvent(row: RawRunEventRow): ChatRunEvent {
  return {
    id: row.id,
    runId: row.run_id,
    seq: row.seq,
    kind: row.kind,
    payload: parseObject(row.payload_json),
    createdAt: row.created_at,
  };
}

function rowToRunInput(row: RawRunInputRow): ChatRunInput {
  return {
    inputId: row.id,
    runId: row.run_id,
    messageId: row.message_id,
    senderRef: row.sender_ref,
    text: row.text,
    status: row.status,
    attempt: row.attempt,
    reason: row.reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    settledAt: row.settled_at,
  };
}

function rowToFile(row: RawFileRow): ChatFile {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    messageId: row.message_id,
    runId: row.run_id,
    name: row.name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    storageKey: row.storage_key,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

function normalizeParticipants(
  input: Array<{ kind: ChatParticipantKind; ref: string; displayName?: string }>,
): Array<{ kind: ChatParticipantKind; ref: string; displayName: string }> {
  const seen = new Set<string>();
  const out: Array<{ kind: ChatParticipantKind; ref: string; displayName: string }> = [];
  for (const raw of input) {
    const ref = raw.ref.trim();
    if (!ref) continue;
    const normalizedRef = normalizeRef(raw.kind, ref);
    const key = `${raw.kind}:${normalizedRef}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      kind: raw.kind,
      ref: normalizedRef,
      displayName: (raw.displayName || normalizedRef).trim() || normalizedRef,
    });
  }
  return out;
}

function normalizeRef(kind: ChatParticipantKind, ref: string): string {
  const trimmed = ref.trim();
  return kind === 'user' ? trimmed.toLowerCase() : trimmed;
}

function normalizeTitle(
  title: string | undefined,
  kind: ChatConversationKind,
  participants: Array<{ kind: ChatParticipantKind; ref: string; displayName: string }>,
  createdBy: string,
): string {
  const trimmed = title?.trim();
  if (trimmed) return trimmed.slice(0, 160);
  const names = participants
    .filter((p) => p.ref !== createdBy)
    .map((p) => p.displayName)
    .slice(0, 4);
  if (names.length) return names.join(', ').slice(0, 160);
  return kind === 'dm' ? 'Direct message' : 'Group chat';
}

function dedupeStrings(values: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    const v = value.trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

function parseStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function parseObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function payloadStatus(payload: Record<string, unknown>): ChatRunStatus | null {
  const status = payload.status;
  if (
    status === 'queued' ||
    status === 'running' ||
    status === 'waiting_user' ||
    status === 'completed' ||
    status === 'failed' ||
    status === 'canceled'
  )
    return status;
  return null;
}

function isTerminalRun(run: ChatRun): boolean {
  return run.status === 'completed' || run.status === 'failed' || run.status === 'canceled';
}

function payloadError(payload: Record<string, unknown>): string | null {
  return typeof payload.error === 'string' ? payload.error : null;
}

function payloadContent(payload: Record<string, unknown>): string {
  for (const key of ['content', 'message', 'text', 'finalContent']) {
    const value = payload[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

function normalizeStorageKey(input: string | undefined): string {
  const key = (input || crypto.randomUUID()).trim();
  if (!key || key.includes('..') || key.startsWith('/') || key.includes('\\')) {
    throw Object.assign(new Error('bad_storage_key'), { statusCode: 400 });
  }
  return key;
}

function countUnread(
  db: Database.Database,
  conversationId: string,
  lastReadMessageId: string | null,
  userRef: string,
): number {
  if (!lastReadMessageId) {
    const row = db
      .prepare(
        `
      SELECT COUNT(*) AS count FROM chat_messages
       WHERE conversation_id = ? AND NOT (sender_kind = 'user' AND sender_ref = ?)
    `,
      )
      .get(conversationId, userRef) as { count: number };
    return row.count;
  }
  const row = db
    .prepare(
      `
    SELECT COUNT(*) AS count FROM chat_messages
     WHERE conversation_id = ?
       AND rowid > COALESCE((
         SELECT rowid FROM chat_messages WHERE conversation_id = ? AND id = ?
       ), 0)
       AND NOT (sender_kind = 'user' AND sender_ref = ?)
  `,
    )
    .get(conversationId, conversationId, lastReadMessageId, userRef) as { count: number };
  return row.count;
}
