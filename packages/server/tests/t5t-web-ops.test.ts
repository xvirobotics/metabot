import { afterEach, describe, expect, it } from 'vitest';
import type { Credential } from '../src/auth/credentials.js';
import { call, rawRequest, startTestServer, type ServerKit } from './helpers.js';

let kit: ServerKit | undefined;

afterEach(async () => {
  await kit?.cleanup();
  kit = undefined;
});

const WEB_EMAIL = 'flood-sung@xvirobotics.com';
const INTRUDER = 'intruder@xvirobotics.com';

function mkCred(botName: string, role: Credential['role'] = 'member'): Credential {
  return {
    id: `cred-${botName}`,
    tokenHash: '',
    botName,
    ownerName: botName,
    role,
    writableNamespaces: [],
    readableNamespaces: [],
    publishSkill: false,
    createdAt: 0,
    revokedAt: null,
    lastUsedAt: null,
    notes: '',
  };
}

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

function seedProject(
  k: ServerKit,
  opts: { slug: string; leaderEmail?: string | null; allowedUsers?: string[] },
): void {
  k.handle.t5tStore.appendProject(
    {
      slug: opts.slug,
      leaderEmail: opts.leaderEmail ?? null,
      allowedUsers: opts.allowedUsers ?? [],
    },
    mkCred('seed-bot'),
  );
}

async function startOpsServer(label: string): Promise<ServerKit> {
  return startTestServer(label, { uiAllowedEmails: [WEB_EMAIL, INTRUDER] });
}

/**
 * M4 web redesign §D — T5T web ops (web-identity only, shared cores with CLI).
 */
describe('t5t web ops (M4 §D)', () => {
  it('POST /api/t5t/web/push auto-creates the project (leader = caller) and appends the entry', async () => {
    kit = await startOpsServer('t5t-webpush-create');
    const res = await webJson(kit, 'POST', '/api/t5t/web/push', WEB_EMAIL, {
      project: 'web-proj',
      item: 'shipped the web console M4 slice',
    });
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.project).toBe('web-proj');
    expect(body.items).toEqual(['shipped the web console M4 slice']);
    expect(body.author).toBe(WEB_EMAIL);
    expect(body.docId).toBeTruthy();

    const project = kit.handle.t5tStore.getProject('web-proj');
    expect(project?.leaderEmail).toBe(WEB_EMAIL);

    const detail = await webJson(kit, 'GET', '/api/t5t/projects/web-proj', WEB_EMAIL);
    expect(detail.status).toBe(200);
    expect(JSON.parse(detail.body).entries).toHaveLength(1);
  });

  it('POST /api/t5t/web/push to a foreign project → 403 owner_required; Bearer → 403 web_identity_required', async () => {
    kit = await startOpsServer('t5t-webpush-403');
    seedProject(kit, { slug: 'foreign', leaderEmail: INTRUDER });

    const denied = await webJson(kit, 'POST', '/api/t5t/web/push', WEB_EMAIL, {
      project: 'foreign',
      item: 'nope',
    });
    expect(denied.status).toBe(403);
    expect(JSON.parse(denied.body).error).toBe('owner_required');

    const bearer = await call(kit.baseUrl, 'POST', '/api/t5t/web/push', kit.adminToken, {
      project: 'admin-proj',
      item: 'should not work',
    });
    expect(bearer.status).toBe(403);
    expect(bearer.body.error).toBe('web_identity_required');

    const missingItem = await webJson(kit, 'POST', '/api/t5t/web/push', WEB_EMAIL, { project: 'web-proj2' });
    expect(missingItem.status).toBe(400);
    expect(JSON.parse(missingItem.body).error).toBe('items_required');

    const missingProject = await webJson(kit, 'POST', '/api/t5t/web/push', WEB_EMAIL, { item: 'x' });
    expect(missingProject.status).toBe(400);
    expect(JSON.parse(missingProject.body).error).toBe('project_required');
  });

  it('POST /api/t5t/web/push accepts items[] and date for CLI parity', async () => {
    kit = await startOpsServer('t5t-webpush-items');
    const res = await webJson(kit, 'POST', '/api/t5t/web/push', WEB_EMAIL, {
      project: 'multi',
      items: ['a', 'b'],
      date: '2026-08-01',
    });
    expect(res.status).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.items).toEqual(['a', 'b']);
    expect(body.date).toBe('2026-08-01');
  });

  it('POST /api/t5t/projects/:slug/goal sets the goal as owner; non-owner → 403', async () => {
    kit = await startOpsServer('t5t-webgoal');
    seedProject(kit, { slug: 'goalproj', leaderEmail: WEB_EMAIL });

    const set = await webJson(kit, 'POST', '/api/t5t/projects/goalproj/goal', WEB_EMAIL, { text: 'ship it' });
    expect(set.status).toBe(200);
    const goal = JSON.parse(set.body);
    expect(goal.text).toBe('ship it');
    expect(goal.author).toBe(WEB_EMAIL);
    expect(goal.goalId).toMatch(/^goalproj-goal-\d+$/);

    const denied = await webJson(kit, 'POST', '/api/t5t/projects/goalproj/goal', INTRUDER, { text: 'hack' });
    expect(denied.status).toBe(403);
    expect(JSON.parse(denied.body).error).toBe('owner_required');

    const missing = await webJson(kit, 'POST', '/api/t5t/projects/nope/goal', WEB_EMAIL, { text: 'x' });
    expect(missing.status).toBe(404);
    expect(JSON.parse(missing.body).error).toBe('project_not_found');

    const empty = await webJson(kit, 'POST', '/api/t5t/projects/goalproj/goal', WEB_EMAIL, { text: '  ' });
    expect(empty.status).toBe(400);
    expect(JSON.parse(empty.body).error).toBe('text_required');
  });

  it('POST /api/t5t/projects/:slug/bottleneck sets/clears as owner; non-owner → 403', async () => {
    kit = await startOpsServer('t5t-webbottleneck');
    seedProject(kit, { slug: 'bnproj', leaderEmail: WEB_EMAIL });

    const set = await webJson(kit, 'POST', '/api/t5t/projects/bnproj/bottleneck', WEB_EMAIL, {
      text: 'waiting on GPU quota',
    });
    expect(set.status).toBe(200);
    const bn = JSON.parse(set.body);
    expect(bn.text).toBe('waiting on GPU quota');
    expect(bn.cleared).toBe(false);
    expect(bn.author).toBe(WEB_EMAIL);

    const denied = await webJson(kit, 'POST', '/api/t5t/projects/bnproj/bottleneck', INTRUDER, { text: 'x' });
    expect(denied.status).toBe(403);
    expect(JSON.parse(denied.body).error).toBe('owner_required');

    const missing = await webJson(kit, 'POST', '/api/t5t/projects/nope/bottleneck', WEB_EMAIL, { text: 'x' });
    expect(missing.status).toBe(404);

    const cleared = await webJson(kit, 'POST', '/api/t5t/projects/bnproj/bottleneck', WEB_EMAIL, { clear: true });
    expect(cleared.status).toBe(200);
    expect(JSON.parse(cleared.body).cleared).toBe(true);

    const noText = await webJson(kit, 'POST', '/api/t5t/projects/bnproj/bottleneck', WEB_EMAIL, {});
    expect(noText.status).toBe(400);
    expect(JSON.parse(noText.body).error).toBe('text_required_when_not_clearing');
  });

  it('POST /api/t5t/projects/:slug/wip creates a WIP item (title → description); non-owner → 403', async () => {
    kit = await startOpsServer('t5t-webwip');
    seedProject(kit, { slug: 'wipproj', leaderEmail: WEB_EMAIL });

    const res = await webJson(kit, 'POST', '/api/t5t/projects/wipproj/wip', WEB_EMAIL, {
      evaluatorId: 'eval-1',
      title: 'wire the SSE client',
    });
    expect(res.status).toBe(200);
    const wip = JSON.parse(res.body);
    expect(wip.project).toBe('wipproj');
    expect(wip.evaluatorId).toBe('eval-1');
    expect(wip.description).toBe('wire the SSE client');
    expect(wip.status).toBe('queued');
    expect(wip.wipId).toMatch(/^wipproj-wip-\d+$/);
    expect(wip.author).toBe(WEB_EMAIL);

    const denied = await webJson(kit, 'POST', '/api/t5t/projects/wipproj/wip', INTRUDER, {
      evaluatorId: 'eval-1',
      title: 'nope',
    });
    expect(denied.status).toBe(403);
    expect(JSON.parse(denied.body).error).toBe('owner_required');

    const noEvaluator = await webJson(kit, 'POST', '/api/t5t/projects/wipproj/wip', WEB_EMAIL, { title: 'x' });
    expect(noEvaluator.status).toBe(400);
    expect(JSON.parse(noEvaluator.body).error).toBe('evaluatorId_required');

    const noTitle = await webJson(kit, 'POST', '/api/t5t/projects/wipproj/wip', WEB_EMAIL, { evaluatorId: 'e' });
    expect(noTitle.status).toBe(400);
    expect(JSON.parse(noTitle.body).error).toBe('description_required');
  });

  it('POST /api/t5t/projects/:slug/wip/:wipId transitions status; guards bad input', async () => {
    kit = await startOpsServer('t5t-webwip-transition');
    seedProject(kit, { slug: 'trproj', leaderEmail: WEB_EMAIL });
    const created = kit.handle.t5tStore.appendWipItem(
      { project: 'trproj', evaluatorId: 'eval-1', description: 'do the thing' },
      mkCred(WEB_EMAIL),
    );

    const moved = await webJson(kit, 'POST', `/api/t5t/projects/trproj/wip/${created.wipId}`, WEB_EMAIL, {
      status: 'doing',
    });
    expect(moved.status).toBe(200);
    const body = JSON.parse(moved.body);
    expect(body.status).toBe('doing');
    expect(body.wipId).toBe(created.wipId);
    // Column locked to the original evaluator; description kept by default.
    expect(body.evaluatorId).toBe('eval-1');
    expect(body.description).toBe('do the thing');
    expect(kit.handle.t5tStore.getWipById(created.wipId)?.status).toBe('doing');

    const rename = await webJson(kit, 'POST', `/api/t5t/projects/trproj/wip/${created.wipId}`, WEB_EMAIL, {
      status: 'done',
      text: 'renamed text',
    });
    expect(rename.status).toBe(200);
    expect(JSON.parse(rename.body).description).toBe('renamed text');

    const noStatus = await webJson(kit, 'POST', `/api/t5t/projects/trproj/wip/${created.wipId}`, WEB_EMAIL, {});
    expect(noStatus.status).toBe(400);
    expect(JSON.parse(noStatus.body).error).toBe('status_required');

    const badStatus = await webJson(kit, 'POST', `/api/t5t/projects/trproj/wip/${created.wipId}`, WEB_EMAIL, {
      status: 'blocked',
    });
    expect(badStatus.status).toBe(400);
    expect(JSON.parse(badStatus.body).error).toBe('invalid_wip_status');

    const wrongId = await webJson(kit, 'POST', '/api/t5t/projects/trproj/wip/nope-1', WEB_EMAIL, { status: 'doing' });
    expect(wrongId.status).toBe(404);
    expect(JSON.parse(wrongId.body).error).toBe('wip_not_found');

    const denied = await webJson(kit, 'POST', `/api/t5t/projects/trproj/wip/${created.wipId}`, INTRUDER, {
      status: 'done',
    });
    expect(denied.status).toBe(403);
    expect(JSON.parse(denied.body).error).toBe('owner_required');
  });

  it('POST /api/t5t/projects/:slug/reopen reopens a killed project as owner', async () => {
    kit = await startOpsServer('t5t-webreopen');
    seedProject(kit, { slug: 'zombie', leaderEmail: WEB_EMAIL });

    const killed = await webJson(kit, 'POST', '/api/t5t/projects/zombie/kill', WEB_EMAIL, {});
    expect(killed.status).toBe(200);
    expect(JSON.parse(killed.body).status).toBe('killed');

    const denied = await webJson(kit, 'POST', '/api/t5t/projects/zombie/reopen', INTRUDER, {});
    expect(denied.status).toBe(403);
    expect(JSON.parse(denied.body).error).toBe('owner_required');

    const reopened = await webJson(kit, 'POST', '/api/t5t/projects/zombie/reopen', WEB_EMAIL, {});
    expect(reopened.status).toBe(200);
    expect(JSON.parse(reopened.body).status).toBe('unknown');

    const missing = await webJson(kit, 'POST', '/api/t5t/projects/nope/reopen', WEB_EMAIL, {});
    expect(missing.status).toBe(404);
    expect(JSON.parse(missing.body).error).toBe('project_not_found');

    const bearer = await call(kit.baseUrl, 'POST', '/api/t5t/projects/zombie/reopen', kit.adminToken, {});
    expect(bearer.status).toBe(403);
    expect(bearer.body.error).toBe('web_identity_required');
  });

  it('POST /api/t5t/projects/:slug/evaluators registers an evaluator as owner', async () => {
    kit = await startOpsServer('t5t-webeval');
    seedProject(kit, { slug: 'evalproj', leaderEmail: WEB_EMAIL });

    const res = await webJson(kit, 'POST', '/api/t5t/projects/evalproj/evaluators', WEB_EMAIL, {
      evaluatorId: 'perf',
      description: 'p95 latency under 200ms',
    });
    expect(res.status).toBe(200);
    const ev = JSON.parse(res.body);
    expect(ev.evaluatorId).toBe('perf');
    expect(ev.description).toBe('p95 latency under 200ms');
    expect(ev.author).toBe(WEB_EMAIL);

    const denied = await webJson(kit, 'POST', '/api/t5t/projects/evalproj/evaluators', INTRUDER, {
      evaluatorId: 'x',
      description: 'y',
    });
    expect(denied.status).toBe(403);
    expect(JSON.parse(denied.body).error).toBe('owner_required');

    const noId = await webJson(kit, 'POST', '/api/t5t/projects/evalproj/evaluators', WEB_EMAIL, {
      description: 'y',
    });
    expect(noId.status).toBe(400);
    expect(JSON.parse(noId.body).error).toBe('evaluatorId_required');
  });

  it('POST /api/t5t/projects/:slug/collaborators manages the ACL as manager only', async () => {
    kit = await startOpsServer('t5t-webcollab');
    seedProject(kit, { slug: 'collabproj', leaderEmail: WEB_EMAIL, allowedUsers: [] });

    const added = await webJson(kit, 'POST', '/api/t5t/projects/collabproj/collaborators', WEB_EMAIL, {
      action: 'add',
      agent: INTRUDER,
    });
    expect(added.status).toBe(200);
    expect(kit.handle.t5tStore.getProject('collabproj')?.allowedUsers).toContain(INTRUDER);

    // A collaborator (allowed user) is NOT the manager/leader → manager_required.
    const denied = await webJson(kit, 'POST', '/api/t5t/projects/collabproj/collaborators', INTRUDER, {
      action: 'remove',
      agent: INTRUDER,
    });
    expect(denied.status).toBe(403);
    expect(JSON.parse(denied.body).error).toBe('manager_required');

    const badAction = await webJson(kit, 'POST', '/api/t5t/projects/collabproj/collaborators', WEB_EMAIL, {
      action: 'promote',
      agent: INTRUDER,
    });
    expect(badAction.status).toBe(400);
    expect(JSON.parse(badAction.body).error).toBe('invalid_collaborator_action');

    const noAgent = await webJson(kit, 'POST', '/api/t5t/projects/collabproj/collaborators', WEB_EMAIL, {
      action: 'add',
    });
    expect(noAgent.status).toBe(400);
    expect(JSON.parse(noAgent.body).error).toBe('agent_required');

    const removed = await webJson(kit, 'POST', '/api/t5t/projects/collabproj/collaborators', WEB_EMAIL, {
      action: 'remove',
      agent: INTRUDER,
    });
    expect(removed.status).toBe(200);
    expect(kit.handle.t5tStore.getProject('collabproj')?.allowedUsers).not.toContain(INTRUDER);
  });

  it('CLI push semantics are unchanged after the shared-core extraction (regression)', async () => {
    kit = await startOpsServer('t5t-webops-cli-parity');
    // Same web email pushes through the CLI surface with a Bearer token to
    // prove CLI routes still work untouched (token issued via /api/web/issue-token).
    const issued = await webJson(kit, 'POST', '/api/web/issue-token', WEB_EMAIL);
    expect(issued.status).toBe(200);
    const token = JSON.parse(issued.body).token as string;

    const pushed = await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'cli-proj',
      items: ['from cli'],
    });
    expect(pushed.status).toBe(200);
    expect(pushed.body.author).toBe(WEB_EMAIL);
    expect(kit.handle.t5tStore.getProject('cli-proj')?.leaderEmail).toBe(WEB_EMAIL);

    const denied = await call(kit.baseUrl, 'POST', '/api/t5t/cli/reopen', token, { project: 'nope' });
    expect(denied.status).toBe(404);
  });
});
