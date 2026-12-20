import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_CHAT_FILE_STORAGE_ROOT,
  MAX_PENDING_RUN_INPUTS,
  ChatForbiddenError,
  ChatStore,
  resolveChatFilePath,
} from '../src/chat/chat-store.js';
import { makeKit, type TestKit } from './helpers.js';

let kit: TestKit | undefined;

afterEach(() => {
  kit?.cleanup();
  kit = undefined;
});

describe('ChatStore', () => {
  it('migrates legacy chat_runs and installs durable run-input schema and indexes', () => {
    kit = makeKit('chat-run-idempotency-migration');
    kit.db.exec(`
      CREATE TABLE chat_runs (
        id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, trigger_message_id TEXT NOT NULL,
        target_agent_ref TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL, completed_at TEXT, error TEXT, final_message_id TEXT
      );
    `);
    new ChatStore(kit.db, kit.logger);
    const columns = new Set(
      (kit.db.prepare('PRAGMA table_info(chat_runs)').all() as Array<{ name: string }>).map((row) => row.name),
    );
    expect(columns.has('idempotency_owner')).toBe(true);
    expect(columns.has('idempotency_key')).toBe(true);
    expect(columns.has('presentation_json')).toBe(true);
    const indexes = kit.db.prepare('PRAGMA index_list(chat_runs)').all() as Array<{ name: string }>;
    expect(indexes.some((index) => index.name === 'chat_runs_idempotency_idx')).toBe(true);
    expect(indexes.some((index) => index.name === 'chat_runs_agent_session_lease_idx')).toBe(true);
    const inputColumns = new Set(
      (kit.db.prepare('PRAGMA table_info(chat_run_inputs)').all() as Array<{ name: string }>).map((row) => row.name),
    );
    expect(inputColumns).toEqual(
      new Set(['id', 'run_id', 'message_id', 'status', 'attempt', 'reason', 'created_at', 'updated_at', 'settled_at']),
    );
    const inputIndexes = kit.db.prepare('PRAGMA index_list(chat_run_inputs)').all() as Array<{ name: string }>;
    expect(inputIndexes.some((index) => index.name === 'chat_run_inputs_pending_idx')).toBe(true);
    expect(inputIndexes.some((index) => index.name === 'chat_run_inputs_status_updated_idx')).toBe(true);
    const trigger = kit.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name = 'chat_run_inputs_reject_terminal'")
      .get();
    expect(trigger).toBeTruthy();
  });
  it('resolves file storage keys under the configured /vepfs default root', () => {
    expect(resolveChatFilePath('runs/out.txt')).toBe(`${DEFAULT_CHAT_FILE_STORAGE_ROOT}/runs/out.txt`);
    expect(() => resolveChatFilePath('../secret.txt')).toThrow('bad_storage_key');
  });

  it('persists conversations, participants, messages, mentions, and read state', () => {
    kit = makeKit('chat-store');
    const store = new ChatStore(kit.db, kit.logger);

    const conv = store.createConversation({
      kind: 'group',
      title: 'Launch room',
      createdBy: 'alice@xvirobotics.com',
      participants: [
        { kind: 'user', ref: 'bob@xvirobotics.com', displayName: 'Bob' },
        { kind: 'agent', ref: 'metabot', displayName: 'MetaBot' },
      ],
    });

    expect(conv.kind).toBe('group');
    expect(conv.participants.map((p) => `${p.kind}:${p.ref}`).sort()).toEqual([
      'agent:metabot',
      'user:alice@xvirobotics.com',
      'user:bob@xvirobotics.com',
    ]);

    const msg = store.appendMessage({
      conversationId: conv.id,
      kind: 'user',
      senderKind: 'user',
      senderRef: 'alice@xvirobotics.com',
      content: 'please review',
      mentionedAgentRefs: [],
    });
    expect(msg.mentionedAgentRefs).toEqual([]);
    expect(msg.runId).toBeNull();

    const mentioned = store.appendMessage({
      conversationId: conv.id,
      kind: 'user',
      senderKind: 'user',
      senderRef: 'bob@xvirobotics.com',
      content: '@metabot review this',
      mentionedAgentRefs: ['metabot', 'metabot'],
    });
    expect(mentioned.mentionedAgentRefs).toEqual(['metabot']);

    const messages = store.listMessages(conv.id, 'alice@xvirobotics.com');
    expect(messages.map((m) => m.content)).toEqual(['please review', '@metabot review this']);

    const read = store.markRead(conv.id, 'alice@xvirobotics.com', mentioned.id);
    expect(read.lastReadMessageId).toBe(mentioned.id);
  });

  it('requires user membership for reads and user sends', () => {
    kit = makeKit('chat-store-acl');
    const store = new ChatStore(kit.db, kit.logger);
    const conv = store.createConversation({
      kind: 'dm',
      createdBy: 'alice@xvirobotics.com',
      participants: [{ kind: 'agent', ref: 'metabot' }],
    });

    expect(() => store.listMessages(conv.id, 'eve@xvirobotics.com')).toThrow(ChatForbiddenError);
    expect(() =>
      store.appendMessage({
        conversationId: conv.id,
        kind: 'user',
        senderKind: 'user',
        senderRef: 'eve@xvirobotics.com',
        content: 'spoof',
      }),
    ).toThrow(ChatForbiddenError);
  });

  it('finds or creates a stable agent DM per user and agent', () => {
    kit = makeKit('chat-store-dm');
    const store = new ChatStore(kit.db, kit.logger);

    const first = store.findOrCreateAgentDm({
      userRef: 'alice@xvirobotics.com',
      agentRef: 'metabot',
      agentDisplayName: 'MetaBot',
    });
    const second = store.findOrCreateAgentDm({
      userRef: 'alice@xvirobotics.com',
      agentRef: 'metabot',
      agentDisplayName: 'MetaBot',
    });

    expect(second.id).toBe(first.id);
    expect(first.participants.map((p) => `${p.kind}:${p.ref}`).sort()).toEqual([
      'agent:metabot',
      'user:alice@xvirobotics.com',
    ]);
  });

  it('persists idempotent run events and writes complete output as assistant message', () => {
    kit = makeKit('chat-store-runs');
    const store = new ChatStore(kit.db, kit.logger);
    const conv = store.createConversation({
      kind: 'dm',
      createdBy: 'alice@xvirobotics.com',
      participants: [{ kind: 'agent', ref: 'metabot' }],
    });
    const trigger = store.appendMessage({
      conversationId: conv.id,
      kind: 'user',
      senderKind: 'user',
      senderRef: 'alice@xvirobotics.com',
      content: 'hello',
    });
    const run = store.createRun({
      conversationId: conv.id,
      triggerMessageId: trigger.id,
      targetAgentRef: 'metabot',
    });

    const first = store.appendRunEvent({
      runId: run.id,
      seq: 1,
      kind: 'state',
      payload: {
        status: 'running',
        text: 'thinking',
        state: {
          toolCalls: [
            { name: 'ImageView', status: 'done' },
            { name: 'Bash', status: 'done' },
            { name: 'Bash', status: 'done' },
            { toolName: 'update_plan', status: 'done' },
          ],
        },
      },
    });
    const duplicate = store.appendRunEvent({
      runId: run.id,
      seq: 1,
      kind: 'state',
      payload: {
        status: 'running',
        text: 'thinking',
        state: {
          toolCalls: [
            { name: 'ImageView', status: 'done' },
            { name: 'Bash', status: 'done' },
            { name: 'Bash', status: 'done' },
            { toolName: 'update_plan', status: 'done' },
          ],
        },
      },
    });
    expect(duplicate.id).toBe(first.id);
    expect(() =>
      store.appendRunEvent({
        runId: run.id,
        seq: 1,
        kind: 'state',
        payload: { status: 'running', text: 'conflict' },
      }),
    ).toThrow('run_event_seq_conflict');

    store.appendRunEvent({
      runId: run.id,
      seq: 2,
      kind: 'complete',
      payload: { content: 'final answer' },
    });
    expect(() =>
      store.appendRunEvent({
        runId: run.id,
        seq: 3,
        kind: 'state',
        payload: { status: 'running' },
      }),
    ).toThrow('run_terminal');
    const completed = store.getRun(run.id)!;
    expect(completed.status).toBe('completed');
    expect(completed.finalMessageId).toBeTruthy();

    const messages = store.listMessages(conv.id, 'alice@xvirobotics.com');
    expect(messages.map((m) => [m.kind, m.content, m.runId])).toEqual([
      ['user', 'hello', null],
      ['assistant', 'final answer', run.id],
    ]);
    expect(messages[1].toolSummary).toEqual({
      total: 4,
      items: [
        { name: 'ImageView', count: 1 },
        { name: 'Bash', count: 2 },
        { name: 'update_plan', count: 1 },
      ],
    });
    expect(store.listRunEventsForUser(run.id, 'alice@xvirobotics.com').map((e) => e.seq)).toEqual([1, 2]);
  });

  it('atomically appends bounded run inputs and retains rejected terminal audit rows', () => {
    kit = makeKit('chat-store-run-inputs');
    const store = new ChatStore(kit.db, kit.logger);
    const conv = store.createConversation({
      kind: 'dm',
      createdBy: 'alice@xvirobotics.com',
      participants: [{ kind: 'agent', ref: 'metabot' }],
    });
    const trigger = store.appendMessage({
      conversationId: conv.id,
      kind: 'user',
      senderKind: 'user',
      senderRef: 'alice@xvirobotics.com',
      content: 'start durable input run',
    });
    const run = store.createRun({
      conversationId: conv.id,
      triggerMessageId: trigger.id,
      targetAgentRef: 'metabot',
    });
    const now = new Date().toISOString();
    const leasedUntil = new Date(Date.now() + 60_000).toISOString();
    kit.db
      .prepare(
        `UPDATE chat_runs
            SET status = 'running', leased_by = 'worker-1', leased_until = ?, attempt = 1,
                last_heartbeat_at = ?, updated_at = ?
          WHERE id = ?`,
      )
      .run(leasedUntil, now, now, run.id);

    kit.db.exec(`
      CREATE TRIGGER force_run_input_insert_failure
      BEFORE INSERT ON chat_run_inputs
      BEGIN
        SELECT RAISE(ABORT, 'forced_run_input_failure');
      END;
    `);
    expect(() =>
      store.appendMessageAndQueueRunInput({
        runId: run.id,
        senderRef: 'alice@xvirobotics.com',
        content: 'must roll back together',
      }),
    ).toThrow('forced_run_input_failure');
    expect(store.listMessages(conv.id, 'alice@xvirobotics.com').map((message) => message.content)).toEqual([
      'start durable input run',
    ]);
    kit.db.exec('DROP TRIGGER force_run_input_insert_failure');

    const inputs = Array.from(
      { length: MAX_PENDING_RUN_INPUTS },
      (_, index) =>
        store.appendMessageAndQueueRunInput({
          runId: run.id,
          senderRef: 'alice@xvirobotics.com',
          content: `durable input ${index}`,
        }).input,
    );
    expect(inputs).toHaveLength(MAX_PENDING_RUN_INPUTS);
    const messageCountAtCapacity = store.listMessages(conv.id, 'alice@xvirobotics.com', { limit: 200 }).length;
    expect(() =>
      store.appendMessageAndQueueRunInput({
        runId: run.id,
        senderRef: 'alice@xvirobotics.com',
        content: 'over capacity',
      }),
    ).toThrow('run_input_queue_full');
    expect(store.listMessages(conv.id, 'alice@xvirobotics.com', { limit: 200 })).toHaveLength(messageCountAtCapacity);

    store.cancelRun(run.id);
    expect(store.getRunInput(inputs[0]!.inputId)).toMatchObject({
      status: 'rejected',
      reason: 'run_terminal:canceled',
      runId: run.id,
      messageId: inputs[0]!.messageId,
    });
    const audit = kit.db
      .prepare('SELECT status, reason, COUNT(*) AS count FROM chat_run_inputs WHERE run_id = ? GROUP BY status, reason')
      .get(run.id) as { status: string; reason: string; count: number };
    expect(audit).toEqual({ status: 'rejected', reason: 'run_terminal:canceled', count: MAX_PENDING_RUN_INPUTS });
  });

  it('leases one active run per Agent session while allowing parallel sessions', () => {
    kit = makeKit('chat-store-session-lease');
    const store = new ChatStore(kit.db, kit.logger);
    const createRun = (conversationId: string, content: string) => {
      const trigger = store.appendMessage({
        conversationId,
        kind: 'user',
        senderKind: 'user',
        senderRef: 'alice@xvirobotics.com',
        content,
      });
      return store.createRun({
        conversationId,
        triggerMessageId: trigger.id,
        targetAgentRef: 'metabot',
      });
    };
    const firstSession = store.createConversation({
      kind: 'dm',
      title: 'MetaBot session 1',
      createdBy: 'alice@xvirobotics.com',
      participants: [{ kind: 'agent', ref: 'metabot' }],
    });
    const secondSession = store.createConversation({
      kind: 'dm',
      title: 'MetaBot session 2',
      createdBy: 'alice@xvirobotics.com',
      participants: [{ kind: 'agent', ref: 'metabot' }],
    });
    createRun(firstSession.id, 'session one, turn one');
    createRun(firstSession.id, 'session one, turn two');
    createRun(secondSession.id, 'session two, turn one');

    const leased = store.leaseRunsForAgent({
      agentRef: 'metabot',
      leaseHolder: 'bridge-1',
      max: 3,
      leaseMs: 60_000,
    }).leased;
    expect(leased).toHaveLength(2);
    expect(new Set(leased.map((item) => item.run.conversationId))).toEqual(
      new Set([firstSession.id, secondSession.id]),
    );

    const activeFirstSession = leased.find((item) => item.run.conversationId === firstSession.id)!;
    store.appendRunEventForLease(
      {
        runId: activeFirstSession.run.id,
        seq: 1,
        kind: 'complete',
        payload: { content: 'done', final: true },
      },
      'bridge-1',
      activeFirstSession.run.attempt,
    );
    const next = store.leaseRunsForAgent({
      agentRef: 'metabot',
      leaseHolder: 'bridge-1',
      max: 3,
      leaseMs: 60_000,
    }).leased;
    expect(next).toHaveLength(1);
    expect(next[0]!.run.conversationId).toBe(firstSession.id);
  });

  it('records file metadata from run file events with storage keys', () => {
    kit = makeKit('chat-store-files');
    const store = new ChatStore(kit.db, kit.logger);
    const conv = store.createConversation({
      kind: 'dm',
      createdBy: 'alice@xvirobotics.com',
      participants: [{ kind: 'agent', ref: 'metabot' }],
    });
    const trigger = store.appendMessage({
      conversationId: conv.id,
      kind: 'user',
      senderKind: 'user',
      senderRef: 'alice@xvirobotics.com',
      content: 'make a file',
    });
    const run = store.createRun({
      conversationId: conv.id,
      triggerMessageId: trigger.id,
      targetAgentRef: 'metabot',
    });

    store.appendRunEvent({
      runId: run.id,
      seq: 1,
      kind: 'file',
      payload: {
        files: [
          {
            name: 'report.txt',
            mimeType: 'text/plain',
            sizeBytes: 12,
            storageKey: 'runs/report.txt',
          },
        ],
      },
    });

    const files = store.listFiles(conv.id, 'alice@xvirobotics.com');
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({
      conversationId: conv.id,
      runId: run.id,
      name: 'report.txt',
      mimeType: 'text/plain',
      sizeBytes: 12,
      storageKey: 'runs/report.txt',
      createdBy: 'metabot',
    });
  });
});
