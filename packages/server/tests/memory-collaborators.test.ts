import { afterEach, describe, expect, it } from 'vitest';
import { call, startTestServer, type ServerKit } from './helpers.js';

let kit: ServerKit | undefined;

afterEach(async () => {
  await kit?.cleanup();
  kit = undefined;
});

async function issueMember(server: ServerKit, botName: string): Promise<string> {
  const { token } = server.handle.credentialsStore.issue({
    botName,
    ownerName: botName,
    role: 'member',
  });
  return token;
}

async function issueMemberForOwner(server: ServerKit, botName: string, ownerName: string): Promise<string> {
  const { token } = server.handle.credentialsStore.issue({
    botName,
    ownerName,
    role: 'member',
  });
  return token;
}

describe('memory document collaborators', () => {
  it('normalizes membership and grants private read, content PATCH, search, and asset access', async () => {
    kit = await startTestServer('memory-collaborators');
    const collaborator = await issueMember(kit, 'Editor@Example.com');
    const intruder = await issueMember(kit, 'intruder@example.com');
    const created = await call(kit.baseUrl, 'POST', '/api/memory/documents', kit.adminToken, {
      path: '/users/admin/collaborative-note',
      title: 'Collaborative Note',
      content: 'private seed',
      tags: ['seed'],
      shared: false,
    });
    expect(created.status).toBe(201);
    const docPath = `/api/memory/documents/${encodeURIComponent(created.body.id)}`;

    expect(await call(kit.baseUrl, 'GET', docPath, collaborator)).toMatchObject({ status: 404 });
    const add = await call(kit.baseUrl, 'POST', `${docPath}/collaborators`, kit.adminToken, {
      agent: '  EDITOR@example.COM ',
    });
    expect(add.status).toBe(200);
    expect(add.body.collaborators).toEqual(['editor@example.com']);
    const duplicate = await call(kit.baseUrl, 'POST', `${docPath}/collaborators`, kit.adminToken, {
      agent: 'editor@example.com',
    });
    expect(duplicate.body.collaborators).toEqual(['editor@example.com']);

    const read = await call(kit.baseUrl, 'GET', docPath, collaborator);
    expect(read.status).toBe(200);
    expect(read.body.collaborators).toEqual(['editor@example.com']);
    expect(await call(kit.baseUrl, 'GET', docPath, intruder)).toMatchObject({ status: 404 });

    const patch = await call(kit.baseUrl, 'PATCH', docPath, collaborator, {
      content: 'collaborative update',
      content_type: 'text/markdown',
      tags: ['edited'],
    });
    expect(patch.status).toBe(200);
    expect(patch.body.content).toBe('collaborative update');
    expect(patch.body.tags).toEqual(['edited']);

    const listed = await call(kit.baseUrl, 'GET', '/api/memory/documents', collaborator);
    expect(listed.body.documents.map((doc: { id: string }) => doc.id)).toContain(created.body.id);
    const searched = await call(kit.baseUrl, 'GET', '/api/memory/search?q=collaborative', collaborator);
    expect(searched.body.results.map((doc: { id: string }) => doc.id)).toContain(created.body.id);

    const upload = await fetch(`${kit.baseUrl}${docPath}/assets?filename=note.txt`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${collaborator}`, 'Content-Type': 'text/plain' },
      body: 'asset body',
    });
    expect(upload.status).toBe(201);
    const asset = (await upload.json()) as { url: string };
    const served = await fetch(`${kit.baseUrl}${asset.url}`, {
      headers: { Authorization: `Bearer ${collaborator}` },
    });
    expect(served.status).toBe(200);
    expect(await served.text()).toBe('asset body');

    const table = kit.handle.memoryStore.database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'memory_document_collaborators'")
      .get() as { name: string } | undefined;
    expect(table?.name).toBe('memory_document_collaborators');
  });

  it('grants bounded edit access to every agent owned by an invited user', async () => {
    kit = await startTestServer('memory-user-collaborators');
    const userAgent = await issueMemberForOwner(kit, 'alice-worker', 'Alice@Example.com');
    const siblingAgent = await issueMemberForOwner(kit, 'alice-reviewer', 'alice@example.com');
    const intruder = await issueMemberForOwner(kit, 'mallory-worker', 'mallory@example.com');
    const created = await call(kit.baseUrl, 'POST', '/api/memory/documents', kit.adminToken, {
      path: '/users/admin/user-collaborative-note',
      title: 'User Collaborative Note',
      content: 'private seed',
      tags: ['seed'],
      shared: false,
    });
    expect(created.status).toBe(201);
    const docPath = `/api/memory/documents/${encodeURIComponent(created.body.id)}`;

    expect(await call(kit.baseUrl, 'GET', docPath, userAgent)).toMatchObject({ status: 404 });
    const add = await call(kit.baseUrl, 'POST', `${docPath}/collaborators`, kit.adminToken, {
      user: '  ALICE@example.COM ',
    });
    expect(add.status).toBe(200);
    expect(add.body.collaborators).toEqual(['user:alice@example.com']);

    const read = await call(kit.baseUrl, 'GET', docPath, userAgent);
    expect(read.status).toBe(200);
    expect(read.body.collaborators).toEqual(['user:alice@example.com']);
    expect((await call(kit.baseUrl, 'GET', docPath, siblingAgent)).status).toBe(200);
    expect(await call(kit.baseUrl, 'GET', docPath, intruder)).toMatchObject({ status: 404 });

    const patch = await call(kit.baseUrl, 'PATCH', docPath, siblingAgent, {
      content: 'user collaborator update',
      content_type: 'text/markdown',
      tags: ['edited-by-user'],
    });
    expect(patch.status).toBe(200);
    expect(patch.body.content).toBe('user collaborator update');
    expect(patch.body.tags).toEqual(['edited-by-user']);

    expect(await call(kit.baseUrl, 'PATCH', docPath, userAgent, { shared: true })).toMatchObject({ status: 403 });
    expect(await call(kit.baseUrl, 'DELETE', docPath, userAgent)).toMatchObject({ status: 403 });
    expect(
      await call(kit.baseUrl, 'POST', `${docPath}/collaborators`, userAgent, {
        agent: 'mallory-worker',
      }),
    ).toMatchObject({ status: 403 });

    const removed = await call(kit.baseUrl, 'DELETE', `${docPath}/collaborators`, kit.adminToken, {
      user: 'alice@example.com',
    });
    expect(removed.body.collaborators).toEqual([]);
    expect(await call(kit.baseUrl, 'GET', docPath, userAgent)).toMatchObject({ status: 404 });
  });

  it('keeps management owner-only and revokes access when removed', async () => {
    kit = await startTestServer('memory-collaborator-management');
    const collaborator = await issueMember(kit, 'editor@example.com');
    const created = await call(kit.baseUrl, 'POST', '/api/memory/documents', kit.adminToken, {
      path: '/users/admin/managed-note',
      title: 'Managed Note',
      content: 'seed',
      shared: false,
    });
    const docPath = `/api/memory/documents/${encodeURIComponent(created.body.id)}`;
    await call(kit.baseUrl, 'POST', `${docPath}/collaborators`, kit.adminToken, {
      agent: 'editor@example.com',
    });

    expect(await call(kit.baseUrl, 'GET', `${docPath}/collaborators`, collaborator)).toMatchObject({ status: 403 });
    expect(
      await call(kit.baseUrl, 'POST', `${docPath}/collaborators`, collaborator, {
        agent: 'other@example.com',
      }),
    ).toMatchObject({ status: 403 });
    expect(
      await call(kit.baseUrl, 'DELETE', `${docPath}/collaborators`, collaborator, {
        agent: 'editor@example.com',
      }),
    ).toMatchObject({ status: 403 });
    expect(
      await call(kit.baseUrl, 'PUT', docPath, collaborator, {
        content: 'replace',
      }),
    ).toMatchObject({ status: 403 });
    expect(
      await call(kit.baseUrl, 'PATCH', docPath, collaborator, {
        title: 'Renamed',
      }),
    ).toMatchObject({ status: 403 });
    expect(
      await call(kit.baseUrl, 'PATCH', docPath, collaborator, {
        shared: true,
      }),
    ).toMatchObject({ status: 403 });
    expect(
      await call(kit.baseUrl, 'PATCH', docPath, collaborator, {
        folder_id: 'root',
      }),
    ).toMatchObject({ status: 403 });
    expect(await call(kit.baseUrl, 'DELETE', docPath, collaborator)).toMatchObject({ status: 403 });

    const ownerList = await call(kit.baseUrl, 'GET', `${docPath}/collaborators`, kit.adminToken);
    expect(ownerList.body.collaborators).toEqual(['editor@example.com']);
    const removed = await call(kit.baseUrl, 'DELETE', `${docPath}/collaborators`, kit.adminToken, {
      agent: 'EDITOR@example.com',
    });
    expect(removed.body.collaborators).toEqual([]);
    expect(await call(kit.baseUrl, 'GET', docPath, collaborator)).toMatchObject({ status: 404 });
  });
});
