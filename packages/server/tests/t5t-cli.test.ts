import { afterEach, describe, expect, it } from 'vitest';
import { call, rawRequest, startTestServer, type ServerKit } from './helpers.js';

let kit: ServerKit | undefined;

afterEach(async () => {
  await kit?.cleanup();
  kit = undefined;
});

const WEB_EMAIL = 'flood-sung@xvirobotics.com';

/**
 * Issue a member credential whose botName is email-shaped — that's how
 * trunks mints the t5t-replacement token, and `requireOwner` compares
 * lowercased email-equality against `leaderEmail` / `allowedUsers`.
 */
async function issueMember(k: ServerKit, email: string): Promise<string> {
  const res = await call(k.baseUrl, 'POST', '/admin/credentials/issue', k.adminToken, {
    botName: email,
    ownerName: email,
    role: 'member',
  });
  expect(res.status).toBe(201);
  return res.body.token as string;
}

describe('t5t CLI routes — MR3', () => {
  it('POST /cli/goal as leader Bearer → 200, new Goal appended', async () => {
    kit = await startTestServer('t5t-cli-goal-ok');
    const leader = 'leader@xvirobotics.com';
    const token = await issueMember(kit, leader);
    kit.handle.t5tStore.appendProject(
      { slug: 'proj-a', name: 'A', leaderEmail: leader },
      { botName: 'seed', role: 'admin' } as never,
    );
    const res = await call(kit.baseUrl, 'POST', '/api/t5t/cli/goal', token, {
      project: 'proj-a',
      text: 'ship the thing',
    });
    expect(res.status).toBe(200);
    expect(res.body.project).toBe('proj-a');
    expect(res.body.text).toBe('ship the thing');
    expect(typeof res.body.goalId).toBe('string');

    const detail = await call(kit.baseUrl, 'GET', '/api/t5t/cli/project/proj-a', token);
    expect(detail.status).toBe(200);
    expect(detail.body.project.goal).toBe('ship the thing');
  });

  it('POST /cli/goal as non-leader Bearer → 403 owner_required', async () => {
    kit = await startTestServer('t5t-cli-goal-403');
    const leader = 'leader@xvirobotics.com';
    kit.handle.t5tStore.appendProject(
      { slug: 'proj-b', name: 'B', leaderEmail: leader },
      { botName: 'seed', role: 'admin' } as never,
    );
    const intruderToken = await issueMember(kit, 'intruder@xvirobotics.com');
    const res = await call(kit.baseUrl, 'POST', '/api/t5t/cli/goal', intruderToken, {
      project: 'proj-b',
      text: 'sneaky goal',
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('owner_required');
  });

  it('POST /cli/push with new project slug → auto-creates with caller as leader', async () => {
    kit = await startTestServer('t5t-cli-push-autocreate');
    const me = 'pusher@xvirobotics.com';
    const token = await issueMember(kit, me);
    const res = await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'fresh-proj',
      items: ['first ever push'],
    });
    expect(res.status).toBe(200);
    expect(res.body.project).toBe('fresh-proj');
    expect(res.body.items).toEqual(['first ever push']);

    // Project now exists with caller as leader → caller can set a goal.
    const goal = await call(kit.baseUrl, 'POST', '/api/t5t/cli/goal', token, {
      project: 'fresh-proj',
      text: 'auto-created so I own it',
    });
    expect(goal.status).toBe(200);
    const detail = await call(kit.baseUrl, 'GET', '/api/t5t/cli/project/fresh-proj', token);
    expect(detail.body.project.leaderEmail).toBe(me);
  });

  it('CLI project hierarchy routes create, move, and read tree', async () => {
    kit = await startTestServer('t5t-cli-tree');
    const me = 'tree-owner@xvirobotics.com';
    const token = await issueMember(kit, me);
    const root = await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-create', token, {
      slug: 'foundation',
      name: 'Foundation',
      leaderEmail: me,
    });
    expect(root.status).toBe(200);
    const child = await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-create', token, {
      slug: 'data',
      leaderEmail: me,
    });
    expect(child.status).toBe(200);
    const moved = await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-move', token, {
      slug: 'data',
      parentSlug: 'foundation',
      order: 7,
    });
    expect(moved.status).toBe(200);
    expect(moved.body.parentSlug).toBe('foundation');
    expect(moved.body.order).toBe(7);

    // ?all=1 is the full-corpus escape preserving the legacy tree shape.
    const tree = await call(kit.baseUrl, 'GET', '/api/t5t/cli/tree?all=1', token);
    expect(tree.status).toBe(200);
    expect(tree.body.scope).toBe('all');
    expect(tree.body.projectsTotal).toBe(2);
    expect(tree.body.roots[0].slug).toBe('foundation');
    expect(tree.body.roots[0].children[0].slug).toBe('data');
  });

  it('GET /cli/tree preserves dormant parents and hides historical projects', async () => {
    kit = await startTestServer('t5t-cli-tree-scope');
    const me = 'tree-scope@xvirobotics.com';
    const token = await issueMember(kit, me);
    // Dormant parent (never pushed) with an active child + a killed project
    // with a recent push: only the active child survives the default scope.
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-create', token, {
      slug: 'dormant-parent',
      leaderEmail: me,
    });
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'active-child',
      items: ['fresh work'],
    });
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-move', token, {
      slug: 'active-child',
      parentSlug: 'dormant-parent',
    });
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'killed-proj',
      items: ['last gasp'],
    });
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/kill', token, { project: 'killed-proj' });

    const scoped = await call(kit.baseUrl, 'GET', '/api/t5t/cli/tree', token);
    expect(scoped.status).toBe(200);
    expect(scoped.body.scope).toBe('active');
    expect(scoped.body.projectsTotal).toBe(3);
    expect(scoped.body.activeWindowDays).toBe(14);
    expect(scoped.body.projectsTruncated).toBe(false);
    const slugs = (scoped.body.projects as Array<{ slug: string }>).map((p) => p.slug);
    expect(slugs.sort()).toEqual(['active-child', 'dormant-parent']);
    expect(scoped.body.roots).toHaveLength(1);
    expect(scoped.body.roots[0].slug).toBe('dormant-parent');
    expect(scoped.body.roots[0].depth).toBe(0);
    expect(scoped.body.roots[0].path).toEqual(['dormant-parent']);
    expect(scoped.body.roots[0].children[0].slug).toBe('active-child');

    const all = await call(kit.baseUrl, 'GET', '/api/t5t/cli/tree?all=1', token);
    expect(all.body.scope).toBe('all');
    expect((all.body.projects as Array<{ slug: string }>).map((p) => p.slug)).toEqual(
      expect.arrayContaining(['dormant-parent', 'active-child', 'killed-proj']),
    );
    const parent = (all.body.roots as Array<{ slug: string; children: Array<{ slug: string }> }>)
      .find((n) => n.slug === 'dormant-parent');
    expect(parent?.children.map((c) => c.slug)).toEqual(['active-child']);
  });

  it('GET /cli/tree keeps a complete hierarchy beyond the board cap', async () => {
    kit = await startTestServer('t5t-cli-tree-truncated');
    const me = 'tree-cap@xvirobotics.com';
    const token = await issueMember(kit, me);
    const cred = { botName: me, role: 'member' } as never;
    // Seed 101 active projects directly through the store (HTTP push per
    // project would make the test needlessly slow).
    for (let i = 0; i < 101; i++) {
      const slug = `cap-proj-${String(i).padStart(3, '0')}`;
      kit.handle.t5tStore.appendProject({ slug, leaderEmail: me }, cred);
      kit.handle.t5tStore.appendEntry({ project: slug, items: ['seed push'] }, cred);
    }

    const scoped = await call(kit.baseUrl, 'GET', '/api/t5t/cli/tree', token);
    expect(scoped.status).toBe(200);
    expect(scoped.body.scope).toBe('active');
    expect(scoped.body.projectsTotal).toBe(101);
    expect(scoped.body.projectsTruncated).toBe(false);
    expect(scoped.body.projects).toHaveLength(101);
    // Every tree node comes from the capped projects list.
    const listed = new Set((scoped.body.projects as Array<{ slug: string }>).map((p) => p.slug));
    const walk = (nodes: Array<{ slug: string; children: unknown[] }>): string[] =>
      nodes.flatMap((n) => [n.slug, ...walk(n.children as typeof nodes)]);
    for (const slug of walk(scoped.body.roots as Array<{ slug: string; children: unknown[] }>)) {
      expect(listed.has(slug)).toBe(true);
    }

    // The escape hatch still returns the full corpus, untruncated.
    const all = await call(kit.baseUrl, 'GET', '/api/t5t/cli/tree?all=1', token);
    expect(all.body.projectsTruncated).toBe(false);
    expect(all.body.projects).toHaveLength(101);
    expect(all.body.roots).toHaveLength(101);
  });

  it('POST /cli/wip then GET /cli/wip/:slug/:id → roundtrip the WIPItem', async () => {
    kit = await startTestServer('t5t-cli-wip-roundtrip');
    const me = 'wip-owner@xvirobotics.com';
    const token = await issueMember(kit, me);
    // Auto-create via push so caller owns the project.
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'wip-proj',
      items: ['bootstrap'],
    });
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/evaluator', token, {
      project: 'wip-proj',
      evaluatorId: 'e1',
      description: 'first evaluator',
    });
    const created = await call(kit.baseUrl, 'POST', '/api/t5t/cli/wip', token, {
      project: 'wip-proj',
      evaluatorId: 'e1',
      description: 'do the work',
      status: 'doing',
    });
    expect(created.status).toBe(200);
    const wipId = created.body.wipId as string;
    expect(typeof wipId).toBe('string');

    const fetched = await call(
      kit.baseUrl,
      'GET',
      `/api/t5t/cli/wip/wip-proj/${encodeURIComponent(wipId)}`,
      token,
    );
    expect(fetched.status).toBe(200);
    expect(fetched.body.wipId).toBe(wipId);
    expect(fetched.body.description).toBe('do the work');
    expect(fetched.body.status).toBe('doing');

    // Cross-project guess must not leak: wrong slug → 404.
    const wrong = await call(
      kit.baseUrl,
      'GET',
      `/api/t5t/cli/wip/other-proj/${encodeURIComponent(wipId)}`,
      token,
    );
    expect(wrong.status).toBe(404);
  });

  it('owner-auth deny-by-default: empty leader + empty allowedUsers → 403 even for the project author', async () => {
    kit = await startTestServer('t5t-cli-denybydefault');
    const author = 'author@xvirobotics.com';
    const token = await issueMember(kit, author);
    // Author creates an UNOWNED project directly (no leader, no allowedUsers).
    kit.handle.t5tStore.appendProject(
      { slug: 'orphan', name: 'Orphan', leaderEmail: null, allowedUsers: [] },
      { botName: author, role: 'member' } as never,
    );
    const res = await call(kit.baseUrl, 'POST', '/api/t5t/cli/goal', token, {
      project: 'orphan',
      text: 'I made it so surely I can edit it',
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('owner_required');
  });

  it('GET /cli/whoami → caller identity (Bearer member)', async () => {
    kit = await startTestServer('t5t-cli-whoami');
    const me = 'who@xvirobotics.com';
    const token = await issueMember(kit, me);
    const res = await call(kit.baseUrl, 'GET', '/api/t5t/cli/whoami', token);
    expect(res.status).toBe(200);
    expect(res.body.canonicalEmail).toBe(me);
    expect(res.body.botName).toBe(me);
    expect(res.body.role).toBe('member');
    expect(res.body.source).toBe('cli');
  });

  it('web-identity is rejected on /api/t5t/cli/* (structural 404, machine-only)', async () => {
    kit = await startTestServer('t5t-cli-web-blocked', { uiAllowedEmails: [WEB_EMAIL] });
    const cases: Array<[string, string, string | undefined]> = [
      ['GET', '/api/t5t/cli/whoami', undefined],
      ['GET', '/api/t5t/cli/board', undefined],
      ['POST', '/api/t5t/cli/push', '{"project":"x","items":["a"]}'],
      ['POST', '/api/t5t/cli/goal', '{"project":"x","text":"y"}'],
    ];
    for (const [m, p, payload] of cases) {
      const res = await rawRequest(
        kit.port,
        m,
        p,
        { 'X-Forwarded-Email': WEB_EMAIL, 'Content-Type': 'application/json' },
        payload,
      );
      expect(res.status, `${m} ${p} must be structural 404`).toBe(404);
      expect(JSON.parse(res.body).error, `${m} ${p}`).toBe('not_found');
    }
  });

  it('POST /cli/kill as leader → 200, project surfaces status=killed; non-leader → 403', async () => {
    kit = await startTestServer('t5t-cli-kill');
    const leader = 'killer@xvirobotics.com';
    const token = await issueMember(kit, leader);
    kit.handle.t5tStore.appendProject(
      { slug: 'doomed', name: 'Doomed', leaderEmail: leader, status: 'yellow' },
      { botName: 'seed', role: 'admin' } as never,
    );

    // Non-leader cannot kill.
    const intruderToken = await issueMember(kit, 'intruder@xvirobotics.com');
    const denied = await call(kit.baseUrl, 'POST', '/api/t5t/cli/kill', intruderToken, {
      project: 'doomed',
    });
    expect(denied.status).toBe(403);
    expect(denied.body.error).toBe('owner_required');

    // Leader can kill.
    const ok = await call(kit.baseUrl, 'POST', '/api/t5t/cli/kill', token, {
      project: 'doomed',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('killed');

    // Detail surfaces the killed status.
    const detail = await call(kit.baseUrl, 'GET', '/api/t5t/cli/project/doomed', token);
    expect(detail.status).toBe(200);
    expect(detail.body.project.status).toBe('killed');
  });

  it('POST /cli/kill on unknown project → 404 project_not_found', async () => {
    kit = await startTestServer('t5t-cli-kill-404');
    const token = await issueMember(kit, 'whoever@xvirobotics.com');
    const res = await call(kit.baseUrl, 'POST', '/api/t5t/cli/kill', token, {
      project: 'no-such-thing',
    });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('project_not_found');
  });

  it('POST /cli/kill missing body.project → 400 project_required', async () => {
    kit = await startTestServer('t5t-cli-kill-validation');
    const token = await issueMember(kit, 'whoever@xvirobotics.com');
    const res = await call(kit.baseUrl, 'POST', '/api/t5t/cli/kill', token, {});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('project_required');
  });

  it('POST /cli/reopen as leader → 200, project surfaces status=unknown; non-leader → 403', async () => {
    kit = await startTestServer('t5t-cli-reopen');
    const leader = 'owner@xvirobotics.com';
    const token = await issueMember(kit, leader);
    kit.handle.t5tStore.appendProject(
      { slug: 'paused', name: 'Paused', leaderEmail: leader, status: 'yellow' },
      { botName: 'seed', role: 'admin' } as never,
    );
    kit.handle.t5tStore.killProject('paused', { botName: 'seed', role: 'admin' } as never);

    const intruderToken = await issueMember(kit, 'intruder@xvirobotics.com');
    const denied = await call(kit.baseUrl, 'POST', '/api/t5t/cli/reopen', intruderToken, {
      project: 'paused',
    });
    expect(denied.status).toBe(403);
    expect(denied.body.error).toBe('owner_required');

    const ok = await call(kit.baseUrl, 'POST', '/api/t5t/cli/reopen', token, {
      project: 'paused',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('unknown');

    const detail = await call(kit.baseUrl, 'GET', '/api/t5t/cli/project/paused', token);
    expect(detail.status).toBe(200);
    expect(detail.body.project.status).toBe('unknown');
  });

  it('POST /cli/delete only hard-deletes owner smoke projects', async () => {
    kit = await startTestServer('t5t-cli-delete-smoke');
    const owner = 'smoke-owner@xvirobotics.com';
    const ownerToken = await issueMember(kit, owner);
    const intruderToken = await issueMember(kit, 'intruder@xvirobotics.com');
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', ownerToken, {
      project: 'smoke-test-proj',
      date: '2026-06-01',
      items: ['temporary smoke entry'],
    });

    const denied = await call(kit.baseUrl, 'POST', '/api/t5t/cli/delete', intruderToken, {
      project: 'smoke-test-proj',
    });
    expect(denied.status).toBe(403);
    expect(denied.body.error).toBe('owner_required');

    const ok = await call(kit.baseUrl, 'POST', '/api/t5t/cli/delete', ownerToken, {
      project: 'smoke-test-proj',
    });
    expect(ok.status).toBe(200);
    expect(ok.body.slug).toBe('smoke-test-proj');
    expect(ok.body.removed.projects).toBe(1);
    expect(ok.body.removed.entries).toBe(1);

    const detail = await call(kit.baseUrl, 'GET', '/api/t5t/cli/project/smoke-test-proj', ownerToken);
    expect(detail.status).toBe(404);
    expect(detail.body.error).toBe('project_not_found');
  });

  it('POST /cli/delete rejects non-smoke projects before deleting anything', async () => {
    kit = await startTestServer('t5t-cli-delete-real');
    const owner = 'real-owner@xvirobotics.com';
    const token = await issueMember(kit, owner);
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'real-proj',
      items: ['real entry'],
    });

    const res = await call(kit.baseUrl, 'POST', '/api/t5t/cli/delete', token, {
      project: 'real-proj',
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('only_smoke_projects_can_be_deleted');

    const detail = await call(kit.baseUrl, 'GET', '/api/t5t/cli/project/real-proj', token);
    expect(detail.status).toBe(200);
  });

  it('POST /cli/topfive as leader Bearer → 200; flip status=done by itemId → done', async () => {
    kit = await startTestServer('t5t-cli-topfive');
    const me = 'tf-owner@xvirobotics.com';
    const token = await issueMember(kit, me);
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'tf-cli', items: ['boot'],
    });
    const add = await call(kit.baseUrl, 'POST', '/api/t5t/cli/topfive', token, {
      project: 'tf-cli', text: 'fix the deploy script',
    });
    expect(add.status).toBe(200);
    expect(add.body.itemId).toBe('tf-cli-tf-1');
    expect(add.body.status).toBe('open');

    const flip = await call(kit.baseUrl, 'POST', '/api/t5t/cli/topfive', token, {
      project: 'tf-cli', itemId: add.body.itemId, status: 'done',
    });
    expect(flip.status).toBe(200);
    expect(flip.body.status).toBe('done');

    const detail = await call(kit.baseUrl, 'GET', '/api/t5t/cli/project/tf-cli', token);
    expect(detail.status).toBe(200);
    expect(detail.body.topFive[0].status).toBe('done');
  });

  it('POST /cli/topfive as non-leader → 403 owner_required', async () => {
    kit = await startTestServer('t5t-cli-topfive-403');
    const leader = 'leader@xvirobotics.com';
    kit.handle.t5tStore.appendProject(
      { slug: 'tf-prot', name: 'P', leaderEmail: leader },
      { botName: 'seed', role: 'admin' } as never,
    );
    const intruderToken = await issueMember(kit, 'intruder@xvirobotics.com');
    const res = await call(kit.baseUrl, 'POST', '/api/t5t/cli/topfive', intruderToken, {
      project: 'tf-prot', text: 'sneaky',
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('owner_required');
  });

  it('contract validation: missing required field → 400 before any store write', async () => {
    kit = await startTestServer('t5t-cli-validation');
    const token = await issueMember(kit, 'val@xvirobotics.com');
    const noItems = await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'p',
    });
    expect(noItems.status).toBe(400);
    expect(noItems.body.error).toBe('items_required');
    const noText = await call(kit.baseUrl, 'POST', '/api/t5t/cli/goal', token, {
      project: 'p',
    });
    expect(noText.status).toBe(400);
    expect(noText.body.error).toBe('text_required');
  });

  it('leader manages collaborators append-only; collaborator writes but cannot manage ACL', async () => {
    kit = await startTestServer('t5t-cli-collaborators');
    const leader = 'leader@example.com';
    const collaborator = 'editor@example.com';
    const leaderToken = await issueMember(kit, leader);
    const collaboratorToken = await issueMember(kit, collaborator);
    const intruderToken = await issueMember(kit, 'intruder@example.com');
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', leaderToken, {
      project: 'collab-project',
      items: ['bootstrap'],
    });
    const before = kit.handle.memoryStore.database.prepare(
      "SELECT COUNT(*) AS count FROM documents WHERE path LIKE '/t5t/projects/%'",
    ).get() as { count: number };

    const add = await call(kit.baseUrl, 'POST', '/api/t5t/cli/collaborators', leaderToken, {
      project: 'collab-project',
      action: 'add',
      agent: '  EDITOR@EXAMPLE.COM ',
    });
    expect(add.status).toBe(200);
    expect(add.body.allowedUsers).toEqual([collaborator]);
    expect(add.body.collaborators).toEqual([collaborator]);
    const after = kit.handle.memoryStore.database.prepare(
      "SELECT COUNT(*) AS count FROM documents WHERE path LIKE '/t5t/projects/%'",
    ).get() as { count: number };
    expect(after.count).toBe(before.count + 1);

    const push = await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', collaboratorToken, {
      project: 'collab-project',
      items: ['collaborator update'],
    });
    expect(push.status).toBe(200);
    const goal = await call(kit.baseUrl, 'POST', '/api/t5t/cli/goal', collaboratorToken, {
      project: 'collab-project',
      text: 'collaborative goal',
    });
    expect(goal.status).toBe(200);
    const meta = await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-meta', collaboratorToken, {
      slug: 'collab-project',
      status: 'green',
    });
    expect(meta.status).toBe(200);

    expect(await call(kit.baseUrl, 'POST', '/api/t5t/cli/collaborators', collaboratorToken, {
      project: 'collab-project', action: 'add', agent: 'other@example.com',
    })).toMatchObject({ status: 403, body: { error: 'manager_required' } });
    expect(await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-meta', collaboratorToken, {
      slug: 'collab-project', allowedUsers: ['other@example.com'],
    })).toMatchObject({ status: 403, body: { error: 'manager_required' } });
    expect(await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-meta', collaboratorToken, {
      slug: 'collab-project', leaderEmail: collaborator,
    })).toMatchObject({ status: 403, body: { error: 'manager_required' } });
    expect(await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-create', intruderToken, {
      slug: 'collab-project', leaderEmail: 'intruder@example.com',
    })).toMatchObject({ status: 409, body: { error: 'project_already_exists' } });
    expect(await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', intruderToken, {
      project: 'collab-project', items: ['unauthorized'],
    })).toMatchObject({ status: 403, body: { error: 'owner_required' } });

    const remove = await call(kit.baseUrl, 'POST', '/api/t5t/cli/collaborators', leaderToken, {
      project: 'collab-project', action: 'remove', agent: 'EDITOR@example.com',
    });
    expect(remove.status).toBe(200);
    expect(remove.body.allowedUsers).toEqual([]);
    expect(remove.body.collaborators).toEqual([]);
    expect(await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', collaboratorToken, {
      project: 'collab-project', items: ['revoked'],
    })).toMatchObject({ status: 403, body: { error: 'owner_required' } });
  });
});


describe('t5t CLI read scoping — active window + pagination', () => {
  it('GET /cli/status returns a summary (counts + recent projects), never the full list', async () => {
    kit = await startTestServer('t5t-cli-status-scope');
    const me = 'scope@xvirobotics.com';
    const token = await issueMember(kit, me);
    // Active: recent push.
    const push = await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'active-proj',
      items: ['fresh work'],
    });
    expect(push.status).toBe(200);
    // Dormant: created but never pushed (lastPush null).
    const created = await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-create', token, {
      slug: 'dormant-proj',
      leaderEmail: me,
    });
    expect(created.status).toBe(200);
    // Killed: pushed, then killed.
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'killed-proj',
      items: ['about to die'],
    });
    const kill = await call(kit.baseUrl, 'POST', '/api/t5t/cli/kill', token, { project: 'killed-proj' });
    expect(kill.status).toBe(200);

    const scoped = await call(kit.baseUrl, 'GET', '/api/t5t/cli/status', token);
    expect(scoped.status).toBe(200);
    expect(scoped.body.scope).toBe('summary');
    expect(scoped.body.activeWindowDays).toBe(14);
    expect(scoped.body.projectsTotal).toBe(3);
    expect(scoped.body.activeTotal).toBe(1);
    expect(scoped.body.statusCounts).toEqual({ unknown: 1 });
    // Only the active project surfaces, inside recentProjects.
    expect(scoped.body.projects).toBeUndefined();
    const recentSlugs = (scoped.body.recentProjects as Array<{ slug: string }>).map((p) => p.slug);
    expect(recentSlugs).toEqual(['active-proj']);
    expect(typeof scoped.body.anomaliesTotal).toBe('number');
    expect(scoped.body.hint).toContain('/api/t5t/cli/search');
  });

  it('GET /cli/search finds projects by slug/name/goal and entries by content', async () => {
    kit = await startTestServer('t5t-cli-search');
    const me = 'searcher@xvirobotics.com';
    const token = await issueMember(kit, me);
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'grail-training',
      items: ['GRAIL v2 policy run converged'],
    });
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'grail-eval',
      items: ['unrelated eval entry'],
    });
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'other-proj',
      items: ['nothing here'],
    });

    const res = await call(kit.baseUrl, 'GET', '/api/t5t/cli/search?q=grail', token);
    expect(res.status).toBe(200);
    expect(res.body.query).toBe('grail');
    const slugs = (res.body.projects as Array<{ slug: string }>).map((p) => p.slug);
    expect(slugs).toEqual(expect.arrayContaining(['grail-training', 'grail-eval']));
    expect(slugs).not.toContain('other-proj');
    // Entry search runs over the raw entry JSON, so the embedded
    // `"project":"grail-*"` field also matches — both grail-* entries hit.
    const entries = res.body.entries as Array<{ project: string; items: string[] }>;
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.project).sort()).toEqual(['grail-eval', 'grail-training']);

    // Case-insensitive + entry-only hit.
    const byContent = await call(kit.baseUrl, 'GET', '/api/t5t/cli/search?q=CONVERGED', token);
    expect(byContent.body.projects).toHaveLength(0);
    expect((byContent.body.entries as unknown[]).length).toBe(1);

    // Missing query → 400.
    const bad = await call(kit.baseUrl, 'GET', '/api/t5t/cli/search', token);
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('query_required');

    // Limit clamps project hits.
    const limited = await call(kit.baseUrl, 'GET', '/api/t5t/cli/search?q=grail&limit=1', token);
    expect(limited.body.projects).toHaveLength(1);
  });

  it('GET /cli/board scopes projects the same way and reports scope metadata', async () => {
    kit = await startTestServer('t5t-cli-board-scope');
    const me = 'board-scope@xvirobotics.com';
    const token = await issueMember(kit, me);
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
      project: 'board-active',
      items: ['recent entry'],
    });
    await call(kit.baseUrl, 'POST', '/api/t5t/cli/project-create', token, {
      slug: 'board-dormant',
      leaderEmail: me,
    });

    const scoped = await call(kit.baseUrl, 'GET', '/api/t5t/cli/board', token);
    expect(scoped.status).toBe(200);
    expect(scoped.body.scope).toBe('active');
    expect(scoped.body.projectsTotal).toBe(2);
    const slugs = (scoped.body.projects as Array<{ slug: string }>).map((p) => p.slug);
    expect(slugs).toEqual(['board-active']);
    // The recent-entries feed is global and unaffected by project scoping.
    expect(
      (scoped.body.recentEntries as Array<{ project: string }>).some((e) => e.project === 'board-active'),
    ).toBe(true);

    const all = await call(kit.baseUrl, 'GET', '/api/t5t/cli/board?all=1', token);
    expect(all.body.scope).toBe('all');
    expect((all.body.projects as Array<{ slug: string }>).map((p) => p.slug)).toEqual(
      expect.arrayContaining(['board-active', 'board-dormant']),
    );
  });

  it('GET /cli/project/:slug paginates entries by default with a keyset cursor', async () => {
    kit = await startTestServer('t5t-cli-project-pagination');
    const me = 'pager@xvirobotics.com';
    const token = await issueMember(kit, me);
    for (let i = 1; i <= 25; i++) {
      const res = await call(kit.baseUrl, 'POST', '/api/t5t/cli/push', token, {
        project: 'paged-proj',
        items: [`entry ${i}`],
      });
      expect(res.status).toBe(200);
    }

    // Default: newest page of 20 with total + cursor.
    const page1 = await call(kit.baseUrl, 'GET', '/api/t5t/cli/project/paged-proj', token);
    expect(page1.status).toBe(200);
    expect(page1.body.entriesTotal).toBe(25);
    expect(page1.body.entries).toHaveLength(20);
    expect(typeof page1.body.nextEntriesCursor).toBe('string');

    // Page backwards via the cursor: the remaining 5 older entries.
    const cursor = encodeURIComponent(page1.body.nextEntriesCursor as string);
    const page2 = await call(
      kit.baseUrl,
      'GET',
      `/api/t5t/cli/project/paged-proj?before=${cursor}`,
      token,
    );
    expect(page2.status).toBe(200);
    expect(page2.body.entries).toHaveLength(5);
    expect(page2.body.entriesTotal).toBe(25);
    expect(page2.body.nextEntriesCursor).toBeNull();

    // Pages don't overlap.
    const ids1 = new Set((page1.body.entries as Array<{ docId: string }>).map((e) => e.docId));
    for (const entry of page2.body.entries as Array<{ docId: string }>) {
      expect(ids1.has(entry.docId)).toBe(false);
    }

    // limit=0 is the explicit escape hatch back to the full corpus.
    const full = await call(kit.baseUrl, 'GET', '/api/t5t/cli/project/paged-proj?limit=0', token);
    expect(full.status).toBe(200);
    expect(full.body.entries).toHaveLength(25);
    expect(full.body.entriesTotal).toBeUndefined();
    expect(full.body.nextEntriesCursor).toBeUndefined();

    // An explicit small limit wins over the default.
    const small = await call(kit.baseUrl, 'GET', '/api/t5t/cli/project/paged-proj?limit=3', token);
    expect(small.body.entries).toHaveLength(3);
    expect(small.body.entriesTotal).toBe(25);
  });
});
