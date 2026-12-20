import { afterEach, describe, expect, it } from 'vitest';
import { call, rawRequest, startTestServer, type ServerKit } from './helpers.js';

let kit: ServerKit | undefined;

afterEach(async () => {
  await kit?.cleanup();
  kit = undefined;
});

const WEB_EMAIL = 'flood-sung@xvirobotics.com';

/** POST /api/web/issue-token as a web identity (oauth2-proxy header). */
function issueWeb(port: number, email = WEB_EMAIL, extraBody?: string) {
  return rawRequest(
    port,
    'POST',
    '/api/web/issue-token',
    { 'X-Forwarded-Email': email, 'Content-Type': 'application/json' },
    extraBody ?? '{}',
  );
}

describe('self-service web token issuance — P4-MR1', () => {
  it('web-identity issues a usable member token', async () => {
    kit = await startTestServer('web-token-issue', { uiAllowedEmails: [WEB_EMAIL] });
    const res = await issueWeb(kit.port);
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.botName).toBe(WEB_EMAIL);
    expect(typeof body.token).toBe('string');
    expect(body.token.startsWith('mt_')).toBe(true);
    expect(body.token.startsWith('mt_admin_')).toBe(false);
    expect(body.rotatedFrom).toBe(0);

    // The fresh token authenticates as a real Bearer member.
    const whoami = await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', body.token);
    expect(whoami.status).toBe(200);
    expect(whoami.body.canonicalEmail).toBe(WEB_EMAIL);
    expect(whoami.body.role).toBe('member');
    expect(whoami.body.source).toBe('cli');
  });

  it('second call accumulates: both tokens authenticate independently', async () => {
    kit = await startTestServer('web-token-accumulate', { uiAllowedEmails: [WEB_EMAIL] });
    const first = JSON.parse((await issueWeb(kit.port)).body);
    const second = JSON.parse((await issueWeb(kit.port)).body);
    expect(second.token).not.toBe(first.token);
    expect(second.rotatedFrom).toBe(0);

    expect((await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', first.token)).status).toBe(200);
    expect((await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', second.token)).status).toBe(200);
  });

  it('admin Bearer is untouched by self-service issuance', async () => {
    kit = await startTestServer('web-token-admin-safe', { uiAllowedEmails: [WEB_EMAIL] });
    await issueWeb(kit.port);
    await issueWeb(kit.port);
    await issueWeb(kit.port);
    // The admin bootstrap token must still authenticate after all issuances.
    const adminCheck = await call(kit.baseUrl, 'GET', '/admin/credentials', kit.adminToken);
    expect(adminCheck.status).toBe(200);
    // And the admin cred was never revoked.
    const creds = adminCheck.body.credentials as Array<{
      role: string;
      revokedAt: number | null;
      notes: string;
    }>;
    const admin = creds.find((c) => c.role === 'admin');
    expect(admin).toBeDefined();
    expect(admin!.revokedAt).toBe(null);
    expect(admin!.notes).not.toContain('self-service');
  });

  it('Bearer caller is rejected (they already have a token)', async () => {
    kit = await startTestServer('web-token-bearer-reject', { uiAllowedEmails: [WEB_EMAIL] });
    // A real member Bearer hitting the self-service route → 4xx, no issue.
    const member = await call(kit.baseUrl, 'POST', '/admin/credentials/issue', kit.adminToken, {
      botName: 'cli-bot',
      ownerName: 'cli-owner',
      role: 'member',
    });
    expect(member.status).toBe(201);
    const memberToken = member.body.token as string;

    const res = await call(kit.baseUrl, 'POST', '/api/web/issue-token', memberToken, {});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('bearer_already_authenticated');

    // Admin Bearer is likewise rejected — it never issues a self-service token.
    const adminRes = await call(kit.baseUrl, 'POST', '/api/web/issue-token', kit.adminToken, {});
    expect(adminRes.status).toBe(400);
    expect(adminRes.body.error).toBe('bearer_already_authenticated');
  });

  it('body-supplied botName is ignored (anti-squat)', async () => {
    kit = await startTestServer('web-token-antisquat', { uiAllowedEmails: [WEB_EMAIL] });
    const res = await issueWeb(
      kit.port,
      WEB_EMAIL,
      JSON.stringify({ botName: 'attacker@evil.com', ownerName: 'attacker', role: 'admin' }),
    );
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.botName).toBe(WEB_EMAIL);
    // Crafted role:'admin' must NOT have been honored.
    expect(body.token.startsWith('mt_admin_')).toBe(false);
    const whoami = await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', body.token);
    expect(whoami.body.canonicalEmail).toBe(WEB_EMAIL);
    expect(whoami.body.role).toBe('member');
  });

  it('revoking one self-service token does not touch sibling or CLI credentials', async () => {
    kit = await startTestServer('web-token-scope', { uiAllowedEmails: [WEB_EMAIL] });
    const cli = await call(kit.baseUrl, 'POST', '/admin/credentials/issue', kit.adminToken, {
      botName: WEB_EMAIL,
      ownerName: WEB_EMAIL,
      role: 'member',
      notes: 'hand-issued CLI token for flood',
    });
    expect(cli.status).toBe(201);
    const cliToken = cli.body.token as string;
    const cliCredId = cli.body.credential.id as string;

    const first = JSON.parse((await issueWeb(kit.port)).body);
    const second = JSON.parse((await issueWeb(kit.port)).body);
    expect(second.rotatedFrom).toBe(0);
    const revoked = await rawRequest(
      kit.port,
      'POST',
      `/api/web/tokens/${first.credentialId}/revoke`,
      { 'X-Forwarded-Email': WEB_EMAIL, 'Content-Type': 'application/json' },
      '{}',
    );
    expect(revoked.status).toBe(200);

    expect((await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', first.token)).status).toBe(401);
    expect((await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', second.token)).status).toBe(200);
    expect((await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', cliToken)).status).toBe(200);
    const list = await call(kit.baseUrl, 'GET', '/admin/credentials', kit.adminToken);
    const cliRow = (list.body.credentials as Array<{ id: string; revokedAt: number | null }>).find(
      (c) => c.id === cliCredId,
    );
    expect(cliRow).toBeDefined();
    expect(cliRow!.revokedAt).toBe(null);
  });

  it('web-identity disabled (env unset) → route not reachable, falls to Bearer 401', async () => {
    kit = await startTestServer('web-token-off');
    const res = await issueWeb(kit.port);
    // No uiAllowedEmails → X-Forwarded-Email ignored → Bearer path → 401.
    expect(res.status).toBe(401);
    expect(JSON.parse(res.body).error).toBe('missing_token');
  });
});

describe('self-service web token management', () => {
  it('lists only own tokens with a persistent mask and reveals new tokens without caching', async () => {
    kit = await startTestServer('web-token-list-reveal', { uiAllowedEmails: [WEB_EMAIL] });
    const issued = JSON.parse((await issueWeb(kit.port, WEB_EMAIL, JSON.stringify({ note: 'work laptop' }))).body);

    const list = await rawRequest(kit.port, 'GET', '/api/web/tokens', { 'X-Forwarded-Email': WEB_EMAIL });
    expect(list.status).toBe(200);
    expect(list.headers['cache-control']).toBe('no-store');
    const tokens = JSON.parse(list.body).tokens;
    expect(tokens).toHaveLength(1);
    expect(tokens[0]).toMatchObject({
      credentialId: issued.credentialId,
      maskedToken: `${issued.token.slice(0, 8)}…${issued.token.slice(-4)}`,
      note: 'work laptop',
      revokedAt: null,
      revealable: true,
    });
    expect(JSON.stringify(tokens[0])).not.toContain(issued.token);
    expect(tokens[0].tokenHash).toBeUndefined();
    expect(tokens[0].tokenCipher).toBeUndefined();

    const revealed = await rawRequest(
      kit.port,
      'POST',
      `/api/web/tokens/${issued.credentialId}/reveal`,
      { 'X-Forwarded-Email': WEB_EMAIL, 'Content-Type': 'application/json' },
      '{}',
    );
    expect(revealed.status).toBe(200);
    expect(revealed.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(revealed.body).token).toBe(issued.token);
  });

  it('revokes authentication and erases reveal capability idempotently', async () => {
    kit = await startTestServer('web-token-revoke-self', { uiAllowedEmails: [WEB_EMAIL] });
    const issued = JSON.parse((await issueWeb(kit.port)).body);
    const revoked = await rawRequest(
      kit.port,
      'POST',
      `/api/web/tokens/${issued.credentialId}/revoke`,
      { 'X-Forwarded-Email': WEB_EMAIL, 'Content-Type': 'application/json' },
      '{}',
    );
    expect(revoked.status).toBe(200);
    expect(revoked.headers['cache-control']).toBe('no-store');
    expect(typeof JSON.parse(revoked.body).revokedAt).toBe('number');

    const revealAfter = await rawRequest(
      kit.port,
      'POST',
      `/api/web/tokens/${issued.credentialId}/reveal`,
      { 'X-Forwarded-Email': WEB_EMAIL, 'Content-Type': 'application/json' },
      '{}',
    );
    expect(revealAfter.status).toBe(409);
    expect(JSON.parse(revealAfter.body).error).toBe('token_revoked');
    const oldAuth = await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', issued.token);
    expect(oldAuth.status).toBe(401);
    expect(oldAuth.body.error).toBe('credential_revoked');

    const list = await rawRequest(kit.port, 'GET', '/api/web/tokens', { 'X-Forwarded-Email': WEB_EMAIL });
    expect(JSON.parse(list.body).tokens[0].revealable).toBe(false);
    expect(JSON.parse(list.body).tokens[0].revokedAt).not.toBeNull();
    const revokedAgain = await rawRequest(
      kit.port,
      'POST',
      `/api/web/tokens/${issued.credentialId}/revoke`,
      { 'X-Forwarded-Email': WEB_EMAIL, 'Content-Type': 'application/json' },
      '{}',
    );
    expect(revokedAgain.status).toBe(200);
  });

  it('keeps multiple new tokens active and revealable while legacy tokens stay unrecoverable', async () => {
    kit = await startTestServer('web-token-legacy-accumulate', { uiAllowedEmails: [WEB_EMAIL] });
    const first = JSON.parse((await issueWeb(kit.port)).body);
    const second = JSON.parse((await issueWeb(kit.port)).body);
    expect(second.rotatedFrom).toBe(0);
    const legacy = kit.handle.credentialsStore.issue({
      botName: WEB_EMAIL,
      ownerName: WEB_EMAIL,
      role: 'member',
      notes: `self-service web token for ${WEB_EMAIL}`,
    });

    const list = await rawRequest(kit.port, 'GET', '/api/web/tokens', { 'X-Forwarded-Email': WEB_EMAIL });
    const tokens = JSON.parse(list.body).tokens as Array<{
      credentialId: string;
      maskedToken: string;
      revealable: boolean;
      revokedAt: number | null;
    }>;
    const legacyRow = tokens.find((row) => row.credentialId === legacy.credential.id);
    const firstRow = tokens.find((row) => row.credentialId === first.credentialId);
    const secondRow = tokens.find((row) => row.credentialId === second.credentialId);
    expect(legacyRow).toMatchObject({ maskedToken: 'mt_••••••••', revealable: false, revokedAt: null });
    expect(firstRow).toMatchObject({ revealable: true, revokedAt: null });
    expect(secondRow).toMatchObject({ revealable: true, revokedAt: null });

    for (const [credentialId, expectedStatus] of [
      [legacy.credential.id, 404],
      [first.credentialId, 200],
      [second.credentialId, 200],
    ] as const) {
      const response = await rawRequest(
        kit.port,
        'POST',
        `/api/web/tokens/${credentialId}/reveal`,
        { 'X-Forwarded-Email': WEB_EMAIL, 'Content-Type': 'application/json' },
        '{}',
      );
      expect(response.status).toBe(expectedStatus);
      if (expectedStatus === 200) {
        const expectedToken = credentialId === first.credentialId ? first.token : second.token;
        expect(JSON.parse(response.body).token).toBe(expectedToken);
      }
    }
  });

  it('blocks cross-user, non-self-service and Bearer access without changing credentials', async () => {
    const otherEmail = 'other@xvirobotics.com';
    kit = await startTestServer('web-token-access-scope', { uiAllowedEmails: [WEB_EMAIL, otherEmail] });
    const issued = JSON.parse((await issueWeb(kit.port)).body);
    const cli = kit.handle.credentialsStore.issue({
      botName: WEB_EMAIL,
      ownerName: WEB_EMAIL,
      role: 'member',
      notes: 'hand-issued CLI token',
    });

    const otherList = await rawRequest(kit.port, 'GET', '/api/web/tokens', { 'X-Forwarded-Email': otherEmail });
    expect(JSON.parse(otherList.body).tokens).toEqual([]);
    const ownList = await rawRequest(kit.port, 'GET', '/api/web/tokens', { 'X-Forwarded-Email': WEB_EMAIL });
    expect(JSON.parse(ownList.body).tokens.map((row: { credentialId: string }) => row.credentialId)).toEqual([
      issued.credentialId,
    ]);

    for (const [email, credentialId, action] of [
      [otherEmail, issued.credentialId, 'reveal'],
      [otherEmail, issued.credentialId, 'revoke'],
      [WEB_EMAIL, cli.credential.id, 'reveal'],
      [WEB_EMAIL, cli.credential.id, 'revoke'],
    ] as const) {
      const response = await rawRequest(
        kit.port,
        'POST',
        `/api/web/tokens/${credentialId}/${action}`,
        { 'X-Forwarded-Email': email, 'Content-Type': 'application/json' },
        '{}',
      );
      expect(response.status).toBe(404);
      expect(JSON.parse(response.body).error).toBe('not_found');
    }
    expect((await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', issued.token)).status).toBe(200);
    expect((await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', cli.token)).status).toBe(200);

    const bearerList = await rawRequest(kit.port, 'GET', '/api/web/tokens', {
      Authorization: `Bearer ${kit.adminToken}`,
    });
    expect(bearerList.status).toBe(400);
    expect(JSON.parse(bearerList.body).error).toBe('bearer_already_authenticated');
  });
});
