import { afterEach, describe, expect, it } from 'vitest';
import { call, makeKit, rawRequest, startTestServer, type ServerKit, type TestKit } from './helpers.js';
import { ChatForbiddenError, ChatNotFoundError, ChatStore } from '../src/chat/chat-store.js';

let kit: ServerKit | undefined;
let storeKit: TestKit | undefined;

afterEach(async () => {
  await kit?.cleanup();
  kit = undefined;
  storeKit?.cleanup();
  storeKit = undefined;
});

const ALICE = 'alice@xvirobotics.com';
const BOB = 'bob@xvirobotics.com';
const EVE = 'eve@xvirobotics.com';

function webJson(k: ServerKit, method: string, pathname: string, email: string, body?: unknown) {
  return rawRequest(
    k.port,
    method,
    pathname,
    {
      'X-Forwarded-Email': email,
      'Content-Type': 'application/json',
    },
    body === undefined ? undefined : JSON.stringify(body),
  );
}

async function createRoom(
  k: ServerKit,
  creator: string,
  title: string,
  participants: Array<{ kind: string; ref: string }> = [],
): Promise<string> {
  const created = await webJson(k, 'POST', '/api/chat/conversations', creator, {
    kind: 'group',
    title,
    participants,
  });
  expect(created.status).toBe(201);
  return JSON.parse(created.body).id as string;
}

/**
 * M4 web redesign §B — store-level behavior of the new ChatStore methods
 * (rename/archive/delete/removeParticipant + archived list filter).
 */
describe('ChatStore admin methods (M4 §B)', () => {
  function makeStore(): ChatStore {
    storeKit = makeKit('chat-store-admin');
    return new ChatStore(storeKit.db, storeKit.logger);
  }

  it('migrates legacy chat_conversations by adding the archived column (default 0)', () => {
    storeKit = makeKit('chat-store-archived-migration');
    storeKit.db.exec(`
      CREATE TABLE chat_conversations (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, created_by TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_message_at TEXT
      );
    `);
    new ChatStore(storeKit.db, storeKit.logger);
    const columns = new Set(
      (storeKit.db.prepare('PRAGMA table_info(chat_conversations)').all() as Array<{ name: string }>).map(
        (row) => row.name,
      ),
    );
    expect(columns.has('archived')).toBe(true);
  });

  it('renameConversation validates title and participant membership', () => {
    const store = makeStore();
    const conv = store.createConversation({ kind: 'group', title: 'old', createdBy: ALICE, participants: [] });
    const renamed = store.renameConversation(conv.id, ALICE, '  new title  ');
    expect(renamed.title).toBe('new title');
    expect(() => store.renameConversation(conv.id, ALICE, '   ')).toThrowError(/title_required/);
    expect(() => store.renameConversation(conv.id, BOB, 'nope')).toThrow(ChatForbiddenError);
    expect(() => store.renameConversation('missing', ALICE, 'nope')).toThrow(ChatNotFoundError);
  });

  it('archived list filter: exclude (default) / include / only, and archive does not bump ordering', () => {
    const store = makeStore();
    const first = store.createConversation({ kind: 'group', title: 'first', createdBy: ALICE, participants: [] });
    const second = store.createConversation({ kind: 'group', title: 'second', createdBy: ALICE, participants: [] });
    // Pin updated_at so the list ordering is deterministic (ms-precision ties
    // on fast machines would otherwise shuffle).
    storeKit!.db.prepare('UPDATE chat_conversations SET updated_at = ? WHERE id = ?').run('2026-01-01T00:00:00.000Z', first.id);
    storeKit!.db.prepare('UPDATE chat_conversations SET updated_at = ? WHERE id = ?').run('2026-01-02T00:00:00.000Z', second.id);
    // Default: archived excluded.
    expect(store.listConversationsForUser(ALICE).map((c) => c.id)).toEqual([second.id, first.id]);
    const archivedSummary = store.setConversationArchived(second.id, ALICE, true);
    expect(archivedSummary.archived).toBe(true);
    expect(store.listConversationsForUser(ALICE).map((c) => c.id)).toEqual([first.id]);
    expect(store.listConversationsForUser(ALICE, { archived: 'include' }).map((c) => c.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(store.listConversationsForUser(ALICE, { archived: 'only' }).map((c) => c.id)).toEqual([second.id]);
    // Archiving must not touch updated_at — the room keeps its list position.
    const reactivated = store.setConversationArchived(second.id, ALICE, false);
    expect(reactivated.archived).toBe(false);
    expect(store.listConversationsForUser(ALICE).map((c) => c.id)).toEqual([second.id, first.id]);
  });

  it('deleteConversation is creator-only and cascades all child rows in one transaction', () => {
    const store = makeStore();
    const conv = store.createConversation({
      kind: 'dm',
      createdBy: ALICE,
      participants: [{ kind: 'agent', ref: 'metabot' }],
    });
    const msg = store.appendMessage({
      conversationId: conv.id,
      kind: 'user',
      senderKind: 'user',
      senderRef: ALICE,
      content: 'run please',
    });
    const run = store.createRun({ conversationId: conv.id, triggerMessageId: msg.id, targetAgentRef: 'metabot' });
    store.appendRunEvent({ runId: run.id, seq: 1, kind: 'log', payload: { text: 'working' } });
    store.createFile({
      conversationId: conv.id,
      name: 'out.txt',
      mimeType: 'text/plain',
      storageKey: 'del-test/out.txt',
      createdBy: ALICE,
    });

    expect(() => store.deleteConversation(conv.id, BOB)).toThrow(ChatForbiddenError);
    // A participant who is not the creator also cannot delete.
    const other = store.createConversation({
      kind: 'group',
      title: 'other',
      createdBy: ALICE,
      participants: [{ kind: 'user', ref: BOB }],
    });
    expect(() => store.deleteConversation(other.id, BOB)).toThrowError(/chat_owner_required/);
    store.deleteConversation(other.id, ALICE);

    store.deleteConversation(conv.id, ALICE);
    const db = storeKit!.db;
    const count = (table: string) =>
      (db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE conversation_id = ?`).get(conv.id) as { c: number }).c;
    expect(count('chat_participants')).toBe(0);
    expect(count('chat_messages')).toBe(0);
    expect(count('chat_read_state')).toBe(0);
    expect(count('chat_files')).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS c FROM chat_runs WHERE id = ?').get(run.id)).toMatchObject({ c: 0 });
    expect(db.prepare('SELECT COUNT(*) AS c FROM chat_run_events WHERE run_id = ?').get(run.id)).toMatchObject({
      c: 0,
    });
    expect(db.prepare('SELECT id FROM chat_conversations WHERE id = ?').get(conv.id)).toBeUndefined();
  });

  it('removeParticipant enforces creator / self / never-creator rules', () => {
    const store = makeStore();
    const conv = store.createConversation({
      kind: 'group',
      title: 'room',
      createdBy: ALICE,
      participants: [
        { kind: 'user', ref: BOB },
        { kind: 'agent', ref: 'metabot' },
      ],
    });

    // Non-creator removing someone else → chat_owner_required.
    expect(() => store.removeParticipant(conv.id, BOB, { kind: 'agent', ref: 'metabot' })).toThrowError(
      /chat_owner_required/,
    );
    // Removing the creator is always rejected — even by the creator.
    expect(() => store.removeParticipant(conv.id, ALICE, { kind: 'user', ref: ALICE })).toThrowError(
      /cannot_remove_creator/,
    );
    // Unknown participant → 404.
    expect(() => store.removeParticipant(conv.id, ALICE, { kind: 'user', ref: EVE })).toThrowError(
      /participant_not_found/,
    );
    // Creator removes an agent.
    const removedAgent = store.removeParticipant(conv.id, ALICE, { kind: 'agent', ref: 'metabot' });
    expect(removedAgent.kind).toBe('agent');
    // Non-creator removes themselves (user ref is case-normalized).
    const removedSelf = store.removeParticipant(conv.id, BOB, { kind: 'user', ref: 'Bob@Xvirobotics.COM' });
    expect(removedSelf.ref).toBe(BOB);
    expect(store.listParticipants(conv.id, ALICE).map((p) => `${p.kind}:${p.ref}`)).toEqual([`user:${ALICE}`]);
  });
});

/**
 * M4 web redesign §B — HTTP surface: PATCH/DELETE conversation,
 * POST .../archive, ?archived= filtering, DELETE .../participants/:ref.
 */
describe('chat conversation admin routes (M4 §B)', () => {
  it('PATCH /api/chat/conversations/:id renames for participants only', async () => {
    kit = await startTestServer('chat-admin-rename', { uiAllowedEmails: ['@xvirobotics.com'] });
    const id = await createRoom(kit, ALICE, 'before', [{ kind: 'user', ref: BOB }]);

    const renamed = await webJson(kit, 'PATCH', `/api/chat/conversations/${id}`, BOB, { title: 'after' });
    expect(renamed.status).toBe(200);
    expect(JSON.parse(renamed.body).title).toBe('after');

    const outsider = await webJson(kit, 'PATCH', `/api/chat/conversations/${id}`, EVE, { title: 'hack' });
    expect(outsider.status).toBe(403);
    expect(JSON.parse(outsider.body).error).toBe('chat_participant_required');

    const emptyTitle = await webJson(kit, 'PATCH', `/api/chat/conversations/${id}`, ALICE, { title: '  ' });
    expect(emptyTitle.status).toBe(400);
    expect(JSON.parse(emptyTitle.body).error).toBe('title_required');

    // Bearer callers are not web identities.
    const bearer = await call(kit.baseUrl, 'PATCH', `/api/chat/conversations/${id}`, kit.adminToken, {
      title: 'x',
    });
    expect(bearer.status).toBe(403);
    expect(bearer.body.error).toBe('web_identity_required');

    // Not found.
    const missing = await webJson(kit, 'PATCH', '/api/chat/conversations/nope', ALICE, { title: 'x' });
    expect(missing.status).toBe(404);
    expect(JSON.parse(missing.body).error).toBe('conversation_not_found');
  });

  it('POST .../archive toggles and GET ?archived= filters (default excludes)', async () => {
    kit = await startTestServer('chat-admin-archive', { uiAllowedEmails: ['@xvirobotics.com'] });
    const keepId = await createRoom(kit, ALICE, 'keep');
    const hideId = await createRoom(kit, ALICE, 'hide');

    const badBody = await webJson(kit, 'POST', `/api/chat/conversations/${hideId}/archive`, ALICE, {
      archived: 'yes',
    });
    expect(badBody.status).toBe(400);
    expect(JSON.parse(badBody.body).error).toBe('archived_required');

    const archived = await webJson(kit, 'POST', `/api/chat/conversations/${hideId}/archive`, ALICE, {
      archived: true,
    });
    expect(archived.status).toBe(200);
    expect(JSON.parse(archived.body).archived).toBe(true);

    const listIds = (body: string) => JSON.parse(body).conversations.map((c: { id: string }) => c.id).sort();
    const def = await webJson(kit, 'GET', '/api/chat/conversations', ALICE);
    expect(listIds(def.body)).toEqual([keepId]);
    const included = await webJson(kit, 'GET', '/api/chat/conversations?archived=1', ALICE);
    expect(listIds(included.body)).toEqual([keepId, hideId].sort());
    const only = await webJson(kit, 'GET', '/api/chat/conversations?archived=only', ALICE);
    expect(listIds(only.body)).toEqual([hideId]);

    const outsider = await webJson(kit, 'POST', `/api/chat/conversations/${hideId}/archive`, BOB, {
      archived: false,
    });
    expect(outsider.status).toBe(403);

    const restored = await webJson(kit, 'POST', `/api/chat/conversations/${hideId}/archive`, ALICE, {
      archived: false,
    });
    expect(JSON.parse(restored.body).archived).toBe(false);
    const after = await webJson(kit, 'GET', '/api/chat/conversations', ALICE);
    expect(listIds(after.body)).toEqual([keepId, hideId].sort());
  });

  it('DELETE /api/chat/conversations/:id is creator-only and cascades', async () => {
    kit = await startTestServer('chat-admin-delete', { uiAllowedEmails: ['@xvirobotics.com'] });
    kit.handle.agentStore.register({
      botName: 'metabot',
      url: 'http://127.0.0.1:3000',
      visible: true,
      ownerCredentialId: 'owner',
      ownerName: ALICE,
    });
    const id = await createRoom(kit, ALICE, 'doomed', [
      { kind: 'user', ref: BOB },
      { kind: 'agent', ref: 'metabot' },
    ]);
    // Seed messages + a run so the cascade has something to wipe.
    const posted = await webJson(kit, 'POST', `/api/chat/conversations/${id}/messages`, ALICE, {
      content: '@metabot do it',
    });
    expect(posted.status).toBe(201);

    const stranger = await webJson(kit, 'DELETE', `/api/chat/conversations/${id}`, EVE);
    expect(stranger.status).toBe(403);
    expect(JSON.parse(stranger.body).error).toBe('chat_participant_required');

    const nonCreator = await webJson(kit, 'DELETE', `/api/chat/conversations/${id}`, BOB);
    expect(nonCreator.status).toBe(403);
    expect(JSON.parse(nonCreator.body).error).toBe('chat_owner_required');

    const bearer = await call(kit.baseUrl, 'DELETE', `/api/chat/conversations/${id}`, kit.adminToken);
    expect(bearer.status).toBe(403);

    const gone = await webJson(kit, 'DELETE', `/api/chat/conversations/${id}`, ALICE);
    expect(gone.status).toBe(200);
    expect(JSON.parse(gone.body)).toMatchObject({ deleted: true, id });

    const after = await webJson(kit, 'GET', `/api/chat/conversations/${id}`, ALICE);
    expect(after.status).toBe(404);
    const db = kit.handle.db;
    expect(db.prepare('SELECT COUNT(*) AS c FROM chat_messages WHERE conversation_id = ?').get(id)).toMatchObject({
      c: 0,
    });
    expect(db.prepare('SELECT COUNT(*) AS c FROM chat_runs WHERE conversation_id = ?').get(id)).toMatchObject({
      c: 0,
    });
  });

  it('DELETE .../participants/:ref honors the creator/self/never-creator rules', async () => {
    kit = await startTestServer('chat-admin-remove', { uiAllowedEmails: ['@xvirobotics.com'] });
    kit.handle.agentStore.register({
      botName: 'metabot',
      url: 'http://127.0.0.1:3000',
      visible: true,
      ownerCredentialId: 'owner',
      ownerName: ALICE,
    });
    const id = await createRoom(kit, ALICE, 'room', [
      { kind: 'user', ref: BOB },
      { kind: 'agent', ref: 'metabot' },
    ]);

    // Non-creator removing someone else → 403 chat_owner_required.
    const denied = await webJson(kit, 'DELETE', `/api/chat/conversations/${id}/participants/metabot`, BOB);
    expect(denied.status).toBe(403);
    expect(JSON.parse(denied.body).error).toBe('chat_owner_required');

    // The creator can never be removed.
    const creatorRemoval = await webJson(kit, 'DELETE', `/api/chat/conversations/${id}/participants/${ALICE}`, ALICE);
    expect(creatorRemoval.status).toBe(400);
    expect(JSON.parse(creatorRemoval.body).error).toBe('cannot_remove_creator');

    // URL-encoded email ref; non-creator removes themselves.
    const selfRemoved = await webJson(
      kit,
      'DELETE',
      `/api/chat/conversations/${id}/participants/${encodeURIComponent(BOB)}`,
      BOB,
    );
    expect(selfRemoved.status).toBe(200);
    const selfBody = JSON.parse(selfRemoved.body);
    expect(selfBody.removed).toBe(true);
    expect(selfBody.participant).toMatchObject({ kind: 'user', ref: BOB });
    const bobRead = await webJson(kit, 'GET', `/api/chat/conversations/${id}`, BOB);
    expect(bobRead.status).toBe(403);

    // Creator removes an agent by bot name.
    const agentRemoved = await webJson(kit, 'DELETE', `/api/chat/conversations/${id}/participants/metabot`, ALICE);
    expect(agentRemoved.status).toBe(200);
    expect(JSON.parse(agentRemoved.body).participant).toMatchObject({ kind: 'agent', ref: 'metabot' });

    // Removing the same ref twice → 404 participant_not_found.
    const again = await webJson(kit, 'DELETE', `/api/chat/conversations/${id}/participants/metabot`, ALICE);
    expect(again.status).toBe(404);
    expect(JSON.parse(again.body).error).toBe('participant_not_found');

    // Bearer → web_identity_required.
    const bearer = await call(kit.baseUrl, 'DELETE', `/api/chat/conversations/${id}/participants/${BOB}`, kit.adminToken);
    expect(bearer.status).toBe(403);
    expect(bearer.body.error).toBe('web_identity_required');
  });
});
