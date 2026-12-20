import type { CredentialsStore } from '../auth/credentials-store.js';
import type { Credential, CredentialPublic } from '../auth/credentials.js';
import type { AgentStore } from '../agents/agent-store.js';
import type { WebTokenStore } from './web-token-store.js';

export interface RouteResult {
  status: number;
  body: unknown;
}

function err(status: number, error: string): RouteResult {
  return { status, body: { error } };
}

/**
 * Stable per-identity marker for self-service web-issued tokens. The email is
 * baked in so list/reveal/revoke scope to EXACTLY this caller's credentials
 * and never an admin- or CLI-issued credential (matched by full equality).
 */
export function selfServiceNotes(email: string): string {
  return `self-service web token for ${email}`;
}

function webEmail(cred: Credential): string | null {
  if (cred.authSource !== 'web') return null;
  return (cred.botName || '').trim().toLowerCase() || null;
}

function ownedCredential(store: CredentialsStore, email: string, credentialId: string): CredentialPublic | undefined {
  const marker = selfServiceNotes(email);
  return store
    .list()
    .find(
      (credential) =>
        credential.id === credentialId &&
        credential.botName === email &&
        credential.ownerName === email &&
        credential.notes === marker,
    );
}

function tokenSummary(credential: CredentialPublic, tokenStore: WebTokenStore, email: string) {
  const metadata = tokenStore.list(email).find((row) => row.credentialId === credential.id);
  return {
    credentialId: credential.id,
    maskedToken: metadata?.maskedToken ?? 'mt_••••••••',
    note: metadata?.note ?? '',
    createdAt: credential.createdAt,
    lastUsedAt: credential.lastUsedAt,
    revokedAt: credential.revokedAt,
    revealable: credential.revokedAt === null && metadata?.hasSecret === true,
  };
}

/**
 * POST /api/web/issue-token — self-service onboarding.
 *
 * Web-identity ONLY. Bearer callers are rejected so token management stays
 * scoped to an explicit browser identity.
 *
 * Identity is server-derived from the authenticated web credential
 * (`cred.botName` = the oauth2-proxy `X-Forwarded-Email`); any `botName` in
 * the request body is ignored (anti-squat, mirrors the `/api/agents` rule).
 *
 * Tokens accumulate: issuing a new token never revokes an existing one. Each
 * credential is revoked independently by its owner. New tokens are encrypted
 * for later owner-only reveal; legacy hash-only tokens remain non-revealable.
 */
export function issueWebToken(
  store: CredentialsStore,
  tokenStore: WebTokenStore,
  cred: Credential,
  note?: unknown,
): RouteResult {
  const email = webEmail(cred);
  if (!email) return err(400, cred.authSource === 'web' ? 'identity_unresolved' : 'bearer_already_authenticated');
  if (note !== undefined && typeof note !== 'string') return err(400, 'invalid_note');
  const displayNote = typeof note === 'string' ? note.trim() : '';
  if (displayNote.length > 80) return err(400, 'note_too_long');

  const { credential, token } = store.issue({
    botName: email,
    ownerName: email,
    role: 'member',
    notes: selfServiceNotes(email),
  });
  try {
    tokenStore.record({
      credentialId: credential.id,
      email,
      token,
      note: displayNote,
      createdAt: credential.createdAt,
    });
  } catch (error) {
    store.revoke(credential.id);
    throw error;
  }

  return {
    status: 200,
    body: {
      token,
      botName: credential.botName,
      credentialId: credential.id,
      rotatedFrom: 0,
    },
  };
}

export function listWebTokens(store: CredentialsStore, tokenStore: WebTokenStore, cred: Credential): RouteResult {
  const email = webEmail(cred);
  if (!email) return err(400, cred.authSource === 'web' ? 'identity_unresolved' : 'bearer_already_authenticated');
  const marker = selfServiceNotes(email);
  const credentials = store
    .list()
    .filter(
      (credential) => credential.botName === email && credential.ownerName === email && credential.notes === marker,
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  return {
    status: 200,
    body: { tokens: credentials.map((credential) => tokenSummary(credential, tokenStore, email)) },
  };
}

export function revealWebToken(
  store: CredentialsStore,
  tokenStore: WebTokenStore,
  cred: Credential,
  credentialId: string,
): RouteResult {
  const email = webEmail(cred);
  if (!email) return err(400, cred.authSource === 'web' ? 'identity_unresolved' : 'bearer_already_authenticated');
  const credential = ownedCredential(store, email, credentialId);
  if (!credential) return err(404, 'not_found');
  if (credential.revokedAt !== null) return err(409, 'token_revoked');
  const token = tokenStore.reveal(email, credentialId);
  if (!token) return err(404, 'token_not_revealable');
  if (store.lookupByToken(token)?.id !== credentialId) return err(409, 'token_secret_mismatch');
  return { status: 200, body: { token } };
}

export function revokeWebToken(
  store: CredentialsStore,
  tokenStore: WebTokenStore,
  cred: Credential,
  credentialId: string,
): RouteResult {
  const email = webEmail(cred);
  if (!email) return err(400, cred.authSource === 'web' ? 'identity_unresolved' : 'bearer_already_authenticated');
  const credential = ownedCredential(store, email, credentialId);
  if (!credential) return err(404, 'not_found');
  if (credential.revokedAt !== null) {
    return { status: 200, body: { credentialId, revokedAt: credential.revokedAt } };
  }
  const revoked = store.revoke(credentialId);
  if (!revoked) return err(404, 'not_found');
  tokenStore.clearSecret(email, credentialId);
  return { status: 200, body: { credentialId, revokedAt: revoked } };
}

/**
 * GET /api/whoami — token verification + identity introspection.
 *
 * The bridge calls this with the caller's `METABOT_CORE_TOKEN` to verify a
 * cross-bridge `/api/talk` request: if 200, the token is valid; the response
 * also surfaces the caller's botName/role/authSource for caller-stamping.
 * The CLI surfaces the same data through `metabot agents whoami`.
 *
 * Open to both Bearer and web-identity (it does nothing beyond echoing
 * already-authenticated metadata — no DB writes, no token issuance).
 *
 * Also returns `memoryPublic` (when the caller is a member bot with an
 * agent-registry row): the metamemory CLI consumes it to decide whether
 * default writes auto-prefix into `/shared/<botName>/` or `/users/<botName>/`.
 * Returns `false` when no agent row exists (bots that haven't bulk-registered
 * yet, or admins) — that's the safe private default.
 */
export function getWhoami(cred: Credential, agentStore?: AgentStore): RouteResult {
  let memoryPublic = false;
  if (agentStore && cred.role !== 'admin') {
    const rec = agentStore.getByName(cred.botName);
    if (rec) memoryPublic = rec.memoryPublic;
  }
  return {
    status: 200,
    body: {
      botName: cred.botName,
      ownerName: cred.ownerName,
      role: cred.role,
      authSource: cred.authSource ?? 'bearer',
      credentialId: cred.id,
      memoryPublic,
    },
  };
}
