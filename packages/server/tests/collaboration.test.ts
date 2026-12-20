import { afterEach, describe, expect, it } from 'vitest';
import { call, startTestServer, type ServerKit } from './helpers.js';

let kit: ServerKit | undefined;

afterEach(async () => {
  await kit?.cleanup();
  kit = undefined;
});

async function issueMember(k: ServerKit, botName: string): Promise<string> {
  const res = await call(k.baseUrl, 'POST', '/admin/credentials/issue', k.adminToken, {
    botName,
    ownerName: botName,
    role: 'member',
  });
  expect(res.status).toBe(201);
  return res.body.token as string;
}

describe('MetaMemory document collaborators', () => {
  it('grants bounded edit access without management or delegation rights', async () => {
    kit = await startTestServer('memory-collaborators');
    const owner = await issueMember(kit, 'owner-agent');
    const editor = await issueMember(kit, 'editor-agent');
    const intruder = await issueMember(kit, 'intruder-agent');

    const created = await call(kit.baseUrl, 'POST', '/api/memory/documents', owner, {
      title: 'Private plan',
      path: '/users/owner-agent/private-plan',
      content: 'v1',
      shared: false,
    });
    expect(created.status).toBe(201);
    const docId = created.body.id as string;

    const invited = await call(
      kit.baseUrl,
      'POST',
      `/api/memory/documents/${docId}/collaborators`,
      owner,
      { agent: 'Editor-Agent' },
    );
    expect(invited.status, JSON.stringify(invited.body)).toBe(200);
    expect(invited.body.collaborators).toEqual(['editor-agent']);

    const readable = await call(kit.baseUrl, 'GET', `/api/memory/documents/${docId}`, editor);
    expect(readable.status).toBe(200);
    expect(readable.body.collaborators).toEqual(['editor-agent']);

    const edited = await call(kit.baseUrl, 'PATCH', `/api/memory/documents/${docId}`, editor, {
      content: 'v2',
      tags: ['reviewed'],
    });
    expect(edited.status).toBe(200);
    expect(edited.body.content).toBe('v2');

    for (const patch of [{ shared: true }, { title: 'Hijacked' }, { folder_id: 'root' }]) {
      const denied = await call(kit.baseUrl, 'PATCH', `/api/memory/documents/${docId}`, editor, patch);
      expect(denied.status).toBe(403);
      expect(['forbidden', 'collaborator_cannot_manage_document']).toContain(denied.body.error);
    }
    const delegated = await call(
      kit.baseUrl,
      'POST',
      `/api/memory/documents/${docId}/collaborators`,
      editor,
      { agent: 'intruder-agent' },
    );
    expect(delegated.status).toBe(403);

    const deleted = await call(kit.baseUrl, 'DELETE', `/api/memory/documents/${docId}`, editor);
    expect(deleted.status).toBe(403);
    const hidden = await call(kit.baseUrl, 'GET', `/api/memory/documents/${docId}`, intruder);
    expect(hidden.status).toBe(404);

    const removed = await call(
      kit.baseUrl,
      'DELETE',
      `/api/memory/documents/${docId}/collaborators`,
      owner,
      { agent: 'editor-agent' },
    );
    expect(removed.status).toBe(200);
    expect(removed.body.collaborators).toEqual([]);
    const revoked = await call(kit.baseUrl, 'GET', `/api/memory/documents/${docId}`, editor);
    expect(revoked.status).toBe(404);
  });
});

describe('T5T project collaborators', () => {
  it('lets invited agents edit while only the leader manages membership', async () => {
    kit = await startTestServer('t5t-collaborators');
    const leader = await issueMember(kit, 'leader-agent');
    const collaborator = await issueMember(kit, 'collab-agent');
    const intruder = await issueMember(kit, 'intruder-agent');

    const initial = await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', leader, {
      project: 'shared-project',
      date: '2026-07-13',
      items: ['started'],
    });
    expect(initial.status).toBe(200);

    const added = await call(kit.baseUrl, 'POST', '/api/t5t/cli/collaborators', leader, {
      project: 'shared-project',
      action: 'add',
      agent: 'Collab-Agent',
    });
    expect(added.status).toBe(200);
    expect(added.body.collaborators).toEqual(['collab-agent']);
    expect(added.body.allowedUsers).toEqual(['collab-agent']);

    const collabPush = await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', collaborator, {
      project: 'shared-project',
      date: '2026-07-13',
      items: ['collaborated'],
    });
    expect(collabPush.status).toBe(200);

    const deniedPush = await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', intruder, {
      project: 'shared-project',
      date: '2026-07-13',
      items: ['unauthorized'],
    });
    expect(deniedPush.status).toBe(403);
    expect(deniedPush.body.error).toBe('owner_required');

    const delegated = await call(kit.baseUrl, 'POST', '/api/t5t/cli/collaborators', collaborator, {
      project: 'shared-project',
      action: 'add',
      agent: 'intruder-agent',
    });
    expect(delegated.status).toBe(403);
    expect(delegated.body.error).toBe('manager_required');

    const removed = await call(kit.baseUrl, 'POST', '/api/t5t/cli/collaborators', leader, {
      project: 'shared-project',
      action: 'remove',
      agent: 'collab-agent',
    });
    expect(removed.status).toBe(200);
    expect(removed.body.collaborators).toEqual([]);
    const revokedPush = await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', collaborator, {
      project: 'shared-project',
      items: ['after removal'],
    });
    expect(revokedPush.status).toBe(403);
  });
});
