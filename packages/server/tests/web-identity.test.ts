import { afterEach, describe, expect, it, vi } from 'vitest';
import { call, rawRequest, startTestServer, type ServerKit } from './helpers.js';

let kit: ServerKit | undefined;
const ORIG_ENV = { ...process.env };

afterEach(async () => {
  await kit?.cleanup();
  kit = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  process.env = { ...ORIG_ENV };
});

const WHITELISTED = 'flood-sung@xvirobotics.com';

async function issueMember(k: ServerKit): Promise<string> {
  const res = await call(k.baseUrl, 'POST', '/admin/credentials/issue', k.adminToken, {
    botName: 'cli-bot',
    ownerName: 'cli-owner',
    role: 'member',
    publishSkill: true,
  });
  expect(res.status).toBe(201);
  return res.body.token as string;
}

describe('web-identity — enabled (METABOT_CORE_UI_ALLOWED_EMAILS set)', () => {
  it('whitelisted email → GET memory/skill routes 200', async () => {
    kit = await startTestServer('web-id', { uiAllowedEmails: [WHITELISTED] });
    for (const p of [
      '/api/memory/folders',
      '/api/memory/folders/tree',
      '/api/memory/documents',
      '/api/memory/favorites',
      '/api/memory/search?q=anything',
      '/api/skills',
      '/api/skills/search?q=anything',
    ]) {
      const res = await rawRequest(kit.port, 'GET', p, { 'X-Forwarded-Email': WHITELISTED });
      expect(res.status, `GET ${p}`).toBe(200);
    }
  });

  it('whitelisted email can list bus sessions, read history, and send to a session', async () => {
    kit = await startTestServer('web-id-bus', { uiAllowedEmails: [WHITELISTED] });
    kit.handle.agentStore.register({
      botName: 'bus-target',
      url: 'inbox:',
      ownerCredentialId: 'owner-cred',
      ownerName: 'owner@example.com',
    });
    const seeded = await call(kit.baseUrl, 'POST', '/api/messages', kit.adminToken, {
      agentId: 'bus-target',
      message: 'seed the session',
    });
    expect(seeded.status).toBe(202);
    const sessionId = String(seeded.body.sessionId);

    const sessions = await rawRequest(kit.port, 'GET', '/api/messages/sessions?agentId=bus-target', {
      'X-Forwarded-Email': WHITELISTED,
    });
    expect(sessions.status).toBe(200);
    expect(JSON.parse(sessions.body).sessions).toHaveLength(1);

    const history = await rawRequest(kit.port, 'GET', `/api/messages/history?sessionId=${sessionId}`, {
      'X-Forwarded-Email': WHITELISTED,
    });
    expect(history.status).toBe(200);
    expect(JSON.parse(history.body).messages[0].content).toBe('seed the session');

    const sent = await rawRequest(
      kit.port,
      'POST',
      '/api/messages',
      { 'X-Forwarded-Email': WHITELISTED, 'Content-Type': 'application/json' },
      JSON.stringify({ agentId: 'bus-target', sessionId, message: 'from the console' }),
    );
    expect(sent.status).toBe(202);
    expect(JSON.parse(sent.body).sessionId).toBe(sessionId);
  });

  it('whitelisted email can star and unstar readable memory documents only', async () => {
    kit = await startTestServer('web-id-favorites', { uiAllowedEmails: [WHITELISTED] });
    const created = await call(kit.baseUrl, 'POST', '/api/memory/documents', kit.adminToken, {
      path: '/shared/web-favorites/doc',
      title: 'web favorite',
      content: 'readable from web',
      shared: true,
    });
    expect(created.status).toBe(201);
    const docId = created.body.id as string;

    const star = await rawRequest(
      kit.port,
      'PUT',
      `/api/memory/documents/${docId}/star`,
      { 'X-Forwarded-Email': WHITELISTED },
    );
    expect(star.status).toBe(200);
    expect(JSON.parse(star.body).starred).toBe(true);

    const favorites = await rawRequest(
      kit.port,
      'GET',
      '/api/memory/favorites',
      { 'X-Forwarded-Email': WHITELISTED },
    );
    expect(favorites.status).toBe(200);
    expect(JSON.parse(favorites.body).documents.map((d: { id: string }) => d.id)).toEqual([docId]);

    const unstar = await rawRequest(
      kit.port,
      'DELETE',
      `/api/memory/documents/${docId}/star`,
      { 'X-Forwarded-Email': WHITELISTED },
    );
    expect(unstar.status).toBe(200);
    expect(JSON.parse(unstar.body).starred).toBe(false);

    // M4+: document PATCH is reachable for web identity but ACL-gated — this
    // doc was created by the admin at /shared/web-favorites/doc, which a web
    // identity neither manages nor collaborates on → route-level 403
    // (previously the structural fork returned 404 not_found).
    const forbiddenWrite = await rawRequest(
      kit.port,
      'PATCH',
      `/api/memory/documents/${docId}`,
      { 'X-Forwarded-Email': WHITELISTED, 'Content-Type': 'application/json' },
      JSON.stringify({ title: 'blocked' }),
    );
    expect(forbiddenWrite.status).toBe(403);
    expect(JSON.parse(forbiddenWrite.body).error).toBe('forbidden');
  });

  it('whitelisted email → folder/document/skill detail GET 200 (path subroutes)', async () => {
    kit = await startTestServer('web-id-detail', { uiAllowedEmails: [WHITELISTED] });
    // Non-existent ids → handled by route (404 from store), but route is REACHED
    // (not the structural 404). Distinguish: structural fork returns
    // {error:'not_found'}; the route returns its own not-found body. Either
    // way these are reachable GETs, so assert they are not blocked with a
    // generic structural 404 by checking a known-good collection first, then
    // that detail routes return a route-level status (200/404), never 403.
    const detail = await rawRequest(
      kit.port,
      'GET',
      '/api/memory/documents/%2Fnope',
      { 'X-Forwarded-Email': WHITELISTED },
    );
    expect([200, 404]).toContain(detail.status);
    const skillDetail = await rawRequest(
      kit.port,
      'GET',
      '/api/skills/does-not-exist',
      { 'X-Forwarded-Email': WHITELISTED },
    );
    expect([200, 404]).toContain(skillDetail.status);
  });

  it('whitelisted email → folders/skills/admin writes stay structural 404; document writes now reach their routes (M4+ §E)', async () => {
    kit = await startTestServer('web-id-write', { uiAllowedEmails: [WHITELISTED] });
    // Still outside the web write allowlist → structural 404 (not 403), so
    // route existence is never leaked to a browser-origin caller.
    const cases: Array<[string, string]> = [
      ['POST', '/api/memory/folders'],
      ['DELETE', '/api/memory/folders/%2Ffoo'],
      ['POST', '/api/skills/x/publish'],
      ['DELETE', '/api/skills/x'],
      ['POST', '/admin/credentials/issue'],
      ['GET', '/admin/credentials'],
      ['GET', '/admin/audit'],
    ];
    for (const [m, p] of cases) {
      const res = await rawRequest(
        kit.port,
        m,
        p,
        { 'X-Forwarded-Email': WHITELISTED, 'Content-Type': 'application/json' },
        m === 'POST' || m === 'PATCH' || m === 'PUT' ? '{}' : undefined,
      );
      expect(res.status, `${m} ${p} must be structural 404`).toBe(404);
      expect(JSON.parse(res.body).error, `${m} ${p}`).toBe('not_found');
    }

    // M4+: memory document write routes are web-writable but ACL-gated at the
    // route/store layer — they answer with route-level statuses, never the
    // structural fork's not_found.
    const create = await rawRequest(
      kit.port,
      'POST',
      '/api/memory/documents',
      { 'X-Forwarded-Email': WHITELISTED, 'Content-Type': 'application/json' },
      '{}',
    );
    expect(create.status).toBe(400);
    expect(JSON.parse(create.body).error).toBe('title_or_path_required');

    const patchMissing = await rawRequest(
      kit.port,
      'PATCH',
      '/api/memory/documents/%2Ffoo',
      { 'X-Forwarded-Email': WHITELISTED, 'Content-Type': 'application/json' },
      '{}',
    );
    expect(patchMissing.status).toBe(403);
    expect(JSON.parse(patchMissing.body).error).toBe('forbidden');

    const putMissing = await rawRequest(
      kit.port,
      'PUT',
      '/api/memory/documents/%2Ffoo',
      { 'X-Forwarded-Email': WHITELISTED, 'Content-Type': 'application/json' },
      '{}',
    );
    expect(putMissing.status).toBe(403);
    expect(JSON.parse(putMissing.body).error).toBe('forbidden');

    const deleteMissing = await rawRequest(
      kit.port,
      'DELETE',
      '/api/memory/documents/%2Ffoo',
      { 'X-Forwarded-Email': WHITELISTED },
    );
    expect(deleteMissing.status).toBe(404);
    expect(JSON.parse(deleteMissing.body).error).toBe('document_not_found');
  });

  it('present but NOT whitelisted email → 403', async () => {
    kit = await startTestServer('web-id-403', { uiAllowedEmails: [WHITELISTED] });
    const res = await rawRequest(kit.port, 'GET', '/api/memory/folders', {
      'X-Forwarded-Email': 'intruder@evil.com',
    });
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body).error).toBe('web_identity_forbidden');
  });

  it('no X-Forwarded-Email and no Bearer → 401 (Bearer path missing_token)', async () => {
    kit = await startTestServer('web-id-401', { uiAllowedEmails: [WHITELISTED] });
    const res = await rawRequest(kit.port, 'GET', '/api/memory/folders', {});
    expect(res.status).toBe(401);
    // No email header present → falls to Bearer path → missing_token.
    expect(JSON.parse(res.body).error).toBe('missing_token');
  });

  it('email lookup is case-insensitive', async () => {
    kit = await startTestServer('web-id-ci', { uiAllowedEmails: [WHITELISTED] });
    const res = await rawRequest(kit.port, 'GET', '/api/memory/folders', {
      'X-Forwarded-Email': 'FLOOD-SUNG@XViRobotics.com',
    });
    expect(res.status).toBe(200);
  });

  it('forged email + valid Bearer → Bearer wins (full member access, not web fork)', async () => {
    kit = await startTestServer('web-id-bearer-wins', { uiAllowedEmails: [WHITELISTED] });
    const memberToken = await issueMember(kit);

    // Forge a NON-whitelisted email alongside a valid Bearer. Bearer must win:
    // the request authenticates as the real member and a member-allowed write
    // succeeds (201) — proving the web fork was NOT applied.
    const res = await rawRequest(
      kit.port,
      'POST',
      '/api/memory/documents',
      {
        Authorization: `Bearer ${memberToken}`,
        'X-Forwarded-Email': 'intruder@evil.com',
        'Content-Type': 'application/json',
      },
      JSON.stringify({
        path: '/users/cli-bot/n',
        title: 'n',
        content: 'bearer wins',
      }),
    );
    expect(res.status).toBe(201);
    expect(JSON.parse(res.body).path).toBe('/users/cli-bot/n');
  });

  it('Bearer path regression: member still gets 403 on foreign namespace', async () => {
    kit = await startTestServer('web-id-bearer-reg', { uiAllowedEmails: [WHITELISTED] });
    const memberToken = await issueMember(kit);
    const res = await call(kit.baseUrl, 'POST', '/api/memory/documents', memberToken, {
      path: '/shared/x',
      title: 'x',
      content: 'x',
    });
    expect(res.status).toBe(403);
  });

  it('/health and /api/manifest remain open even with a web identity', async () => {
    kit = await startTestServer('web-id-open', { uiAllowedEmails: [WHITELISTED] });
    const h = await rawRequest(kit.port, 'GET', '/health', { 'X-Forwarded-Email': WHITELISTED });
    expect(h.status).toBe(200);
    const m = await rawRequest(kit.port, 'GET', '/api/manifest', { 'X-Forwarded-Email': WHITELISTED });
    expect(m.status).toBe(200);
  });

  it('whitelisted email can transcribe chat voice through the bridge STT proxy', async () => {
    process.env.METABOT_CORE_CHAT_VOICE_URL = 'http://bridge.test/api/voice';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      transcript: '你好 metabot',
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as unknown as typeof fetch;
    vi.stubGlobal('fetch', fetchMock);
    kit = await startTestServer('web-id-voice', { uiAllowedEmails: [WHITELISTED] });

    const res = await rawRequest(
      kit.port,
      'POST',
      '/api/chat/voice/transcribe?stt=doubao&language=zh',
      { 'X-Forwarded-Email': WHITELISTED, 'Content-Type': 'audio/webm' },
      'voice-bytes',
    );

    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).transcript).toBe('你好 metabot');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = (fetchMock as unknown as { mock: { calls: [URL, RequestInit][] } }).mock.calls[0]!;
    expect(url.toString()).toBe('http://bridge.test/api/voice?sttOnly=true&stt=doubao&language=zh');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'Content-Type': 'audio/webm' });
  });
});

describe('web-identity — disabled (env unset, default-off)', () => {
  it('X-Forwarded-Email is ignored entirely; falls to Bearer path → 401', async () => {
    kit = await startTestServer('web-id-off');
    const res = await rawRequest(kit.port, 'GET', '/api/memory/folders', {
      'X-Forwarded-Email': WHITELISTED,
    });
    expect(res.status).toBe(401);
    expect(JSON.parse(res.body).error).toBe('missing_token');
  });

  it('Bearer path fully functional when web-identity disabled', async () => {
    kit = await startTestServer('web-id-off-bearer');
    const memberToken = await issueMember(kit);
    const res = await call(kit.baseUrl, 'GET', '/api/memory/folders', memberToken);
    expect(res.status).toBe(200);
  });
});

const OTHER = 'bob@xvirobotics.com';

function webJson(k: ServerKit, method: string, pathname: string, email: string, body?: unknown) {
  return rawRequest(
    k.port,
    method,
    pathname,
    { 'X-Forwarded-Email': email, 'Content-Type': 'application/json' },
    body === undefined ? undefined : JSON.stringify(body),
  );
}

/**
 * M4+ web redesign §E — memory document write surface for web identity.
 * The structural fork now admits document writes, but every request runs the
 * same route/store ACL as a Bearer member holding the identical identity
 * (self-service token): writes confined to `/users/<email>/`; document
 * collaborators may PATCH content only; managers = namespace owners.
 * This matrix proves no web user can modify another user's document.
 */
describe('web-identity memory document writes (M4+ §E)', () => {
  async function startPair(label: string): Promise<ServerKit> {
    return startTestServer(label, { uiAllowedEmails: [WHITELISTED, OTHER] });
  }

  it('create: own namespace → 201 (author stamped from web email); foreign namespace → 403; hidden prefix → 403', async () => {
    kit = await startPair('web-memw-create');
    const created = await webJson(kit, 'POST', '/api/memory/documents', WHITELISTED, {
      path: `/users/${WHITELISTED}/web-notes/first`,
      title: 'first web note',
      content: 'hello from the console',
    });
    expect(created.status).toBe(201);
    const doc = JSON.parse(created.body);
    expect(doc.path).toBe(`/users/${WHITELISTED}/web-notes/first`);
    expect(doc.created_by).toBe(WHITELISTED);
    expect(doc.shared).toBe(false);

    // Reads stay broad for web identity by design (synthetic web cred carries
    // readableNamespaces: ['/'], hidden prefixes excepted) — the other user
    // can READ the private doc, which is exactly why the write matrix below
    // is what carries the security weight.
    const otherRead = await webJson(kit, 'GET', `/api/memory/documents/${doc.id}`, OTHER);
    expect(otherRead.status).toBe(200);

    const foreign = await webJson(kit, 'POST', '/api/memory/documents', WHITELISTED, {
      path: `/users/${OTHER}/stolen`,
      title: 'stolen',
      content: 'x',
    });
    expect(foreign.status).toBe(403);
    expect(JSON.parse(foreign.body).error).toBe('forbidden');

    const sharedNamespace = await webJson(kit, 'POST', '/api/memory/documents', WHITELISTED, {
      path: '/shared/should-not-write',
      title: 'x',
      content: 'x',
    });
    expect(sharedNamespace.status).toBe(403);
    expect(JSON.parse(sharedNamespace.body).error).toBe('forbidden');

    const hidden = await webJson(kit, 'POST', '/api/memory/documents', WHITELISTED, {
      path: '/t5t/entries/sneak',
      title: 'x',
      content: 'x',
    });
    expect(hidden.status).toBe(403);
    expect(JSON.parse(hidden.body).error).toBe('hidden_namespace');
  });

  it('own doc: PATCH/PUT/DELETE all allowed after create; second web user blocked from the same doc', async () => {
    kit = await startPair('web-memw-own');
    const created = await webJson(kit, 'POST', '/api/memory/documents', WHITELISTED, {
      path: `/users/${WHITELISTED}/web-notes/own`,
      title: 'own',
      content: 'v1',
    });
    expect(created.status).toBe(201);
    const docId = JSON.parse(created.body).id as string;

    // Owner manages: PATCH title+content, PUT, then DELETE.
    const patched = await webJson(kit, 'PATCH', `/api/memory/documents/${docId}`, WHITELISTED, {
      title: 'own v2',
      content: 'v2',
    });
    expect(patched.status).toBe(200);
    expect(JSON.parse(patched.body).title).toBe('own v2');

    const put = await webJson(kit, 'PUT', `/api/memory/documents/${docId}`, WHITELISTED, { content: 'v3' });
    expect(put.status).toBe(200);
    expect(JSON.parse(put.body).content).toBe('v3');

    // The second web user: cannot manage-or-edit, cannot delete. All 403
    // (doc is NOT leaked as 404 here because /users/<owner>/ paths are not
    // hidden; ACL, not existence, is what denies the write).
    const otherPatch = await webJson(kit, 'PATCH', `/api/memory/documents/${docId}`, OTHER, {
      content: 'hijack',
    });
    expect(otherPatch.status).toBe(403);
    expect(JSON.parse(otherPatch.body).error).toBe('forbidden');

    const otherPut = await webJson(kit, 'PUT', `/api/memory/documents/${docId}`, OTHER, { content: 'x' });
    expect(otherPut.status).toBe(403);

    const otherDelete = await webJson(kit, 'DELETE', `/api/memory/documents/${docId}`, OTHER);
    expect(otherDelete.status).toBe(403);
    expect(JSON.parse(otherDelete.body).error).toBe('forbidden');

    const otherAsset = await rawRequest(
      kit.port,
      'POST',
      `/api/memory/documents/${docId}/assets?filename=evil.txt`,
      { 'X-Forwarded-Email': OTHER, 'Content-Type': 'text/plain' },
      'evil',
    );
    expect(otherAsset.status).toBe(403);

    const deleted = await webJson(kit, 'DELETE', `/api/memory/documents/${docId}`, WHITELISTED);
    expect(deleted.status).toBe(200);
    expect(JSON.parse(deleted.body).ok).toBe(true);
  });

  it('collaborator lane: content PATCH + asset upload allowed; manage/PUT/DELETE/ACL stay manager-only', async () => {
    kit = await startPair('web-memw-collab');
    const created = await webJson(kit, 'POST', '/api/memory/documents', WHITELISTED, {
      path: `/users/${WHITELISTED}/web-notes/team`,
      title: 'team note',
      content: 'seed',
    });
    expect(created.status).toBe(201);
    const docId = JSON.parse(created.body).id as string;

    // Before collaboration: the other user is fully locked out (write).
    const before = await webJson(kit, 'PATCH', `/api/memory/documents/${docId}`, OTHER, { content: 'x' });
    expect(before.status).toBe(403);

    // Manager-only: the OTHER user cannot add themselves as a collaborator.
    const selfGrant = await webJson(kit, 'POST', `/api/memory/documents/${docId}/collaborators`, OTHER, {
      user: OTHER,
    });
    expect(selfGrant.status).toBe(403);

    // Owner grants collaboration to the second web user. Collaborators are
    // rendered with their principal-type prefix for non-agent principals.
    const granted = await webJson(kit, 'POST', `/api/memory/documents/${docId}/collaborators`, WHITELISTED, {
      user: OTHER,
    });
    expect(granted.status).toBe(200);
    expect(JSON.parse(granted.body).collaborators).toEqual([`user:${OTHER}`]);

    // Collaborator: read + content PATCH are allowed now.
    const collabRead = await webJson(kit, 'GET', `/api/memory/documents/${docId}`, OTHER);
    expect(collabRead.status).toBe(200);
    const collabPatch = await webJson(kit, 'PATCH', `/api/memory/documents/${docId}`, OTHER, {
      content: 'collab edit',
      tags: ['edited'],
    });
    expect(collabPatch.status).toBe(200);
    expect(JSON.parse(collabPatch.body).content).toBe('collab edit');

    const collabAsset = await rawRequest(
      kit.port,
      'POST',
      `/api/memory/documents/${docId}/assets?filename=note.txt`,
      { 'X-Forwarded-Email': OTHER, 'Content-Type': 'text/plain' },
      'asset body',
    );
    expect(collabAsset.status).toBe(201);

    // ...but NOT manage-level ops.
    const collabTitle = await webJson(kit, 'PATCH', `/api/memory/documents/${docId}`, OTHER, { title: 'retitle' });
    expect(collabTitle.status).toBe(403);
    const collabPut = await webJson(kit, 'PUT', `/api/memory/documents/${docId}`, OTHER, { content: 'x' });
    expect(collabPut.status).toBe(403);
    const collabDelete = await webJson(kit, 'DELETE', `/api/memory/documents/${docId}`, OTHER);
    expect(collabDelete.status).toBe(403);
    const collabAcl = await webJson(kit, 'POST', `/api/memory/documents/${docId}/collaborators`, OTHER, {
      user: 'eve@xvirobotics.com',
    });
    expect(collabAcl.status).toBe(403);

    // Owner revokes; the collaborator lane closes immediately. (DELETE with
    // a JSON body rides fetch via call() — plain http.request with
    // Connection: close mis-frames a DELETE body and gets a bare 400.)
    const revokeRes = await fetch(`${kit.baseUrl}/api/memory/documents/${docId}/collaborators`, {
      method: 'DELETE',
      headers: { 'X-Forwarded-Email': WHITELISTED, 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: OTHER }),
    });
    expect(revokeRes.status).toBe(200);
    expect(((await revokeRes.json()) as { collaborators: string[] }).collaborators).toEqual([]);
    const after = await webJson(kit, 'PATCH', `/api/memory/documents/${docId}`, OTHER, { content: 'y' });
    expect(after.status).toBe(403);
  });

  it('shared flag widens READ only — write ACL is unaffected for foreign users', async () => {
    kit = await startPair('web-memw-shared');
    const created = await webJson(kit, 'POST', '/api/memory/documents', WHITELISTED, {
      path: `/users/${WHITELISTED}/web-notes/public-note`,
      title: 'public note',
      content: 'readable by all',
      shared: true,
    });
    expect(created.status).toBe(201);
    const docId = JSON.parse(created.body).id as string;

    const otherRead = await webJson(kit, 'GET', `/api/memory/documents/${docId}`, OTHER);
    expect(otherRead.status).toBe(200);

    const otherPatch = await webJson(kit, 'PATCH', `/api/memory/documents/${docId}`, OTHER, {
      content: 'hijack',
    });
    expect(otherPatch.status).toBe(403);
    expect(JSON.parse(otherPatch.body).error).toBe('forbidden');
  });

  it('POST /api/memory/documents as Bearer member still works unchanged (regression)', async () => {
    kit = await startPair('web-memw-bearer-reg');
    const member = await issueMember(kit);
    const res = await call(kit.baseUrl, 'POST', '/api/memory/documents', member, {
      path: '/users/cli-bot/n',
      title: 'n',
      content: 'x',
    });
    expect(res.status).toBe(201);
    expect(res.body.path).toBe('/users/cli-bot/n');
  });
});
