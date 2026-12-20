import { describe, it, expect, afterEach } from 'vitest';
import { makeKit, type TestKit } from './helpers.js';
import type { Credential } from '../src/auth/credentials.js';
import { MemoryStore } from '../src/memory/memory-store.js';

let kit: TestKit | undefined;

afterEach(() => {
  kit?.cleanup();
  kit = undefined;
});

function issue(kit: TestKit, name: string, role: 'admin' | 'member', overrides: Partial<Credential> = {}): Credential {
  const { credential } = kit.credentials.issue({
    botName: name,
    ownerName: name,
    role,
  });
  const full = kit.credentials.findById(credential.id)!;
  return { ...full, ...overrides };
}

function observePreparedSql(kit: TestKit): { memory: MemoryStore; preparedSql: string[] } {
  const preparedSql: string[] = [];
  const database = new Proxy(kit.db, {
    get(target, property, receiver) {
      if (property === 'prepare') {
        return (source: string) => {
          preparedSql.push(source);
          return target.prepare(source);
        };
      }
      const value = Reflect.get(target, property, receiver) as unknown;
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const memory = new MemoryStore(database, kit.logger);
  preparedSql.length = 0;
  return { memory, preparedSql };
}

describe('MemoryStore + ACL', () => {
  it('admin can write anywhere; member is scoped', () => {
    kit = makeKit('mem-acl');
    const admin = issue(kit, 'admin-a', 'admin');
    const dkj = issue(kit, 'dkj-laptop', 'member');

    // Admin creates /shared/skills folder
    const shared = kit.memory.createFolder({ name: 'shared', parent_id: 'root' }, admin);
    kit.memory.createFolder({ path: '/shared/skills' }, admin);

    // Member writes within their own namespace via path-based create
    const doc = kit.memory.createDocument(
      {
        title: 'My Note',
        path: '/users/dkj-laptop/private/notes/my-note',
        content: '# hello',
      },
      dkj,
    );
    expect(doc.path).toBe('/users/dkj-laptop/private/notes/my-note');

    // Member cannot write to /shared
    expect(() =>
      kit!.memory.createDocument(
        {
          title: 'pwn',
          path: '/shared/skills/evil',
          content: 'x',
        },
        dkj,
      ),
    ).toThrow();

    // Member cannot write to another user's ns
    expect(() =>
      kit!.memory.createDocument(
        {
          title: 'snoop',
          path: '/users/floodsung/private/secrets/y',
          content: 'x',
        },
        dkj,
      ),
    ).toThrow();

    // Admin can read member's doc
    const adminRead = kit.memory.getDocument(doc.path, admin);
    expect(adminRead?.id).toBe(doc.id);

    // Member can read /shared
    const sharedRead = kit.memory.findFolderByPath('/shared');
    expect(sharedRead).toBeTruthy();
    expect(shared.id).toBeTruthy();
    const sharedList = kit.memory.listFolders('/shared', dkj);
    expect(sharedList.some((f) => f.path === '/shared')).toBe(true);
  });

  it('member cannot read another user namespace', () => {
    kit = makeKit('mem-isolation');
    const admin = issue(kit, 'admin', 'admin');
    const a = issue(kit, 'bot-a', 'member');
    const b = issue(kit, 'bot-b', 'member');

    const docA = kit.memory.createDocument(
      {
        title: 'note',
        path: '/users/bot-a/private/note',
        content: 'secret',
      },
      a,
    );

    // b can't get a's doc by path
    expect(kit.memory.getDocument(docA.path, b)).toBeNull();
    // admin can
    expect(kit.memory.getDocument(docA.path, admin)?.id).toBe(docA.id);
  });

  it('search results are ACL-filtered', () => {
    kit = makeKit('mem-search');
    const admin = issue(kit, 'admin', 'admin');
    const a = issue(kit, 'bot-a', 'member');
    const b = issue(kit, 'bot-b', 'member');

    kit.memory.createDocument(
      {
        title: 'alpha',
        path: '/users/bot-a/projects/x/alpha',
        content: 'lookmeup unique-token',
      },
      a,
    );
    kit.memory.createDocument(
      {
        title: 'beta',
        path: '/shared/notes/beta',
        content: 'lookmeup public',
      },
      admin,
    );

    const adminResults = kit.memory.searchDocuments('lookmeup', 20, admin);
    expect(adminResults.length).toBe(2);

    const bResults = kit.memory.searchDocuments('lookmeup', 20, b);
    // b can only see /shared, not /users/bot-a
    expect(bResults.length).toBe(1);
    expect(bResults[0].path.startsWith('/shared/')).toBe(true);
  });

  it('fills requested list results after ACL filtering newer rows', () => {
    kit = makeKit('mem-list-acl-limit');
    const admin = issue(kit, 'admin', 'admin');
    const a = issue(kit, 'bot-a', 'member');
    const b = issue(kit, 'bot-b', 'member');

    const shared = kit.memory.createDocument(
      {
        title: 'shared list target',
        path: '/shared/list/target',
        content: 'visible',
      },
      admin,
    );
    const privateDoc = kit.memory.createDocument(
      {
        title: 'newer private row',
        path: '/users/bot-a/private/newer',
        content: 'hidden',
      },
      a,
    );
    kit.db.prepare('UPDATE documents SET updated_at = ? WHERE id = ?').run('2026-01-01T00:00:00.000Z', shared.id);
    kit.db.prepare('UPDATE documents SET updated_at = ? WHERE id = ?').run('2026-01-02T00:00:00.000Z', privateDoc.id);

    const results = kit.memory.listDocuments({ limit: 1 }, b);
    expect(results.map((doc) => doc.path)).toEqual(['/shared/list/target']);
  });

  it('applies hidden/ACL filtering and logical offset in one SQL page', () => {
    kit = makeKit('mem-list-sql-page');
    const admin = issue(kit, 'admin', 'admin');
    const a = issue(kit, 'bot-a', 'member');
    const b = issue(kit, 'bot-b', 'member');

    const visible = ['newest', 'middle', 'oldest'].map((name, index) => {
      const doc = kit!.memory.createDocument(
        {
          title: name,
          path: `/shared/sql-page/${name}`,
          content: 'visible',
        },
        admin,
      );
      kit!.db
        .prepare('UPDATE documents SET updated_at = ? WHERE id = ?')
        .run(`2026-01-0${3 - index}T00:00:00.000Z`, doc.id);
      return doc;
    });

    kit.db.transaction(() => {
      for (let i = 0; i < 250; i += 1) {
        const hidden = kit!.memory.createDocument(
          { title: `hidden ${i}`, path: `/t5t/entries/sql-page-${i}`, content: 'hidden' },
          admin,
        );
        const privateDoc = kit!.memory.createDocument(
          { title: `private ${i}`, path: `/users/bot-a/sql-page-${i}`, content: 'private' },
          a,
        );
        kit!.db
          .prepare('UPDATE documents SET updated_at = ? WHERE id IN (?, ?)')
          .run('2026-02-01T00:00:00.000Z', hidden.id, privateDoc.id);
      }
    })();

    const observed = observePreparedSql(kit);
    const results = observed.memory.listDocuments({ limit: 1, offset: 1, excludePrefixes: ['/t5t'] }, b);
    expect(results.map((doc) => doc.id)).toEqual([visible[1]!.id]);

    const listQueries = observed.preparedSql.filter((sql) => sql.includes('FROM documents d'));
    expect(listQueries).toHaveLength(1);
    expect(listQueries[0]).toContain('d.path NOT LIKE');
    expect(listQueries[0]).toContain('LIMIT ? OFFSET ?');
    const plan = kit.db
      .prepare(`EXPLAIN QUERY PLAN ${listQueries[0]}`)
      // readableDocumentSql also binds the three collaborator predicates
      // (principal agent, normalized agent, principal user).  Keep the plan
      // probe aligned with the production statement so this index assertion
      // keeps testing the query shape instead of failing on arity first.
      .all(
        '/t5t',
        '/t5t/%',
        '/shared/%',
        '/users/bot-b',
        '/users/bot-b/%',
        '/shared',
        '/shared/%',
        'bot-b',
        'bot-b',
        'bot-b',
        1,
        1,
      ) as {
      detail: string;
    }[];
    // SQLite may choose either the compact ordering index or the newer
    // covering listing index. Both preserve the one-page, no-temp-sort
    // contract asserted below.
    expect(plan.some((step) =>
      step.detail.includes('documents_updated_id_idx')
      || step.detail.includes('documents_updated_listing_covering_idx'),
    )).toBe(true);
    expect(plan.some((step) => step.detail.includes('USE TEMP B-TREE FOR ORDER BY'))).toBe(false);
  });

  it('continues document listings with an updated_at + id keyset cursor', () => {
    kit = makeKit('mem-list-keyset-page');
    const admin = issue(kit, 'admin', 'admin');
    const created = ['alpha', 'beta', 'gamma', 'delta'].map((name) =>
      kit!.memory.createDocument(
        {
          title: name,
          path: `/shared/keyset/${name}`,
          content: name,
        },
        admin,
      ),
    );
    kit.db.prepare('UPDATE documents SET updated_at = ?').run('2026-08-04T00:00:00.000Z');

    const expected = kit.memory.listDocuments({ limit: 10 }, admin);
    const first = kit.memory.listDocuments({ limit: 2 }, admin);
    const cursor = first[first.length - 1]!;
    const second = kit.memory.listDocuments(
      {
        limit: 2,
        before_updated_at: cursor.updated_at,
        before_id: cursor.id,
      },
      admin,
    );

    expect([...first, ...second].map((doc) => doc.id)).toEqual(expected.map((doc) => doc.id));
    expect(new Set([...first, ...second].map((doc) => doc.id)).size).toBe(created.length);
  });

  it('lists project-related documents by exact tag or canonical user path without a global scan', () => {
    kit = makeKit('mem-list-project-docs');
    const admin = issue(kit, 'admin', 'admin');
    const tagged = kit.memory.createDocument(
      {
        title: 'tagged',
        path: '/users/a@example.com/reports/tagged',
        content: 'tagged',
        tags: ['t5t:project-alpha'],
        shared: true,
      },
      admin,
    );
    const pathOnly = kit.memory.createDocument(
      {
        title: 'path only',
        path: '/users/b@example.com/t5t/project-alpha/path-only',
        content: 'path only',
        shared: true,
      },
      admin,
    );
    kit.memory.createDocument(
      {
        title: 'other project',
        path: '/users/a@example.com/t5t/project-beta/other',
        content: 'other',
        tags: ['t5t:project-beta'],
        shared: true,
      },
      admin,
    );

    const observed = observePreparedSql(kit);
    const results = observed.memory.listDocuments(
      { project: 'project-alpha', limit: 100, excludePrefixes: ['/t5t'] },
      admin,
    );
    expect(new Set(results.map((doc) => doc.id))).toEqual(new Set([tagged.id, pathOnly.id]));

    const projectQuery = observed.preparedSql.find((sql) => sql.includes('documents_fts project_fts'));
    expect(projectQuery).toContain('documents_fts MATCH ?');
    expect(projectQuery).toContain('project_path_doc.path GLOB ?');
    expect(projectQuery).not.toContain('OR d.path LIKE');
  });

  it('fills requested results after ACL filtering keyword candidates', () => {
    kit = makeKit('mem-search-acl-limit');
    const admin = issue(kit, 'admin', 'admin');
    const a = issue(kit, 'bot-a', 'member');
    const b = issue(kit, 'bot-b', 'member');

    kit.memory.createDocument(
      {
        title: 'shared limit target',
        path: '/shared/limit/target',
        content: 'acl-limit-token',
      },
      admin,
    );
    for (let i = 0; i < 5; i += 1) {
      kit.memory.createDocument(
        {
          title: `private limit ${i}`,
          path: `/users/bot-a/private/limit-${i}`,
          content: 'acl-limit-token',
        },
        a,
      );
    }

    const results = kit.memory.searchDocuments('acl-limit-token', 1, b, { mode: 'keyword' });
    expect(results.map((r) => r.path)).toEqual(['/shared/limit/target']);
  });

  it('hybrid search recalls conceptually related token/auth setup docs', () => {
    kit = makeKit('mem-search-hybrid');
    const admin = issue(kit, 'admin', 'admin');

    const doc = kit.memory.createDocument(
      {
        title: 'CLI Access onboarding',
        path: '/shared/onboarding/metabot-cli-access',
        content: 'Open CLI Access, click Generate, and store the bearer token for standalone setup.',
        tags: ['metabot', 'onboarding'],
      },
      admin,
    );

    const keyword = kit.memory.searchDocuments('metebot cli key install', 10, admin, { mode: 'keyword' });
    expect(keyword.some((r) => r.id === doc.id)).toBe(false);

    const hybrid = kit.memory.searchDocuments('metebot cli key install', 10, admin);
    expect(hybrid[0].id).toBe(doc.id);
    expect(hybrid[0].match_type).toMatch(/semantic|hybrid/);
  });

  it('uses one native-rank FTS candidate query for hybrid search', () => {
    kit = makeKit('mem-search-one-candidate-query');
    const admin = issue(kit, 'admin', 'admin');
    kit.memory.createDocument(
      {
        title: 'common search candidate',
        path: '/shared/search/common-candidate',
        content: 'common search candidate token',
      },
      admin,
    );

    const observed = observePreparedSql(kit);
    const results = observed.memory.searchDocuments('common search', 20, admin, { mode: 'hybrid' });
    expect(results).toHaveLength(1);

    const ftsQueries = observed.preparedSql.filter((sql) => sql.includes('documents_fts MATCH'));
    expect(ftsQueries).toHaveLength(1);
    expect(ftsQueries[0]).toContain('ORDER BY rank');
    expect(ftsQueries[0]).not.toContain('d.access_count DESC');

    const plan = kit.db.prepare(`EXPLAIN QUERY PLAN ${ftsQueries[0]}`).all('"common" OR "search"', 100) as {
      detail: string;
    }[];
    expect(plan.some((step) => step.detail.includes('USE TEMP B-TREE FOR ORDER BY'))).toBe(false);
  });

  it('prioritizes frequently accessed documents for same-relevance search matches', () => {
    kit = makeKit('mem-search-priority');
    const admin = issue(kit, 'admin', 'admin');

    const cold = kit.memory.createDocument(
      {
        title: 'priority cold',
        path: '/shared/priority/cold',
        content: 'priority-token',
      },
      admin,
    );
    const hot = kit.memory.createDocument(
      {
        title: 'priority hot',
        path: '/shared/priority/hot',
        content: 'priority-token',
      },
      admin,
    );

    expect(kit.memory.getDocument(hot.id, admin)?.access_count).toBe(1);
    expect(kit.memory.getDocument(hot.id, admin)?.access_count).toBe(2);
    expect(kit.memory.getDocument(hot.id, admin)?.access_count).toBe(3);

    const results = kit.memory.searchDocuments('priority-token', 20, admin);
    expect(results.map((r) => r.path)).toEqual([hot.path, cold.path]);
    expect(results[0].access_count).toBe(3);
    expect(results[1].access_count).toBe(0);
  });

  it('search offset returns later windows of the same ranked result list', () => {
    kit = makeKit('mem-search-offset');
    const admin = issue(kit, 'admin', 'admin');

    for (let i = 0; i < 6; i++) {
      kit.memory.createDocument(
        {
          title: `offset page ${i}`,
          path: `/shared/offset/page-${i}`,
          content: 'offset-token',
        },
        admin,
      );
    }

    for (const mode of ['keyword', 'hybrid'] as const) {
      const full = kit.memory.searchDocuments('offset-token', 6, admin, { mode });
      expect(full).toHaveLength(6);
      for (const offset of [0, 2, 4]) {
        const page = kit.memory.searchDocuments('offset-token', 2, admin, { mode, offset });
        expect(page.map((r) => r.id)).toEqual(full.slice(offset, offset + 2).map((r) => r.id));
      }
      const pastEnd = kit.memory.searchDocuments('offset-token', 2, admin, { mode, offset: 6 });
      expect(pastEnd).toEqual([]);
    }
  });

  it('stores favorites per reader without changing document ACLs', () => {
    kit = makeKit('mem-favorites');
    const admin = issue(kit, 'admin', 'admin');
    const a = issue(kit, 'bot-a', 'member');
    const b = issue(kit, 'bot-b', 'member');

    const shared = kit.memory.createDocument(
      {
        title: 'shared favorite',
        path: '/shared/favorites/shared',
        content: 'shared',
        shared: true,
      },
      admin,
    );
    const privateA = kit.memory.createDocument(
      {
        title: 'private favorite',
        path: '/users/bot-a/private/favorite',
        content: 'secret',
      },
      a,
    );

    const starred = kit.memory.starDocument(shared.id, a);
    expect(starred?.starred).toBe(true);
    expect(starred?.starred_at).toBeTruthy();
    expect(kit.memory.getDocument(shared.id, a)?.starred).toBe(true);
    expect(kit.memory.getDocument(shared.id, b)?.starred).toBe(false);

    expect(kit.memory.listFavoriteDocuments({}, a).map((d) => d.id)).toEqual([shared.id]);
    expect(kit.memory.listFavoriteDocuments({}, b)).toEqual([]);
    expect(kit.memory.starDocument(privateA.id, b)).toBeNull();

    const unstarred = kit.memory.unstarDocument(shared.id, a);
    expect(unstarred?.starred).toBe(false);
    expect(kit.memory.listFavoriteDocuments({}, a)).toEqual([]);
  });

  it('keeps document paths stable when titles change and preserves the leaf on folder moves', () => {
    kit = makeKit('mem-stable-path');
    const a = issue(kit, 'bot-a', 'member');
    const doc = kit.memory.createDocument(
      {
        title: 'Original title',
        path: '/users/bot-a/notes/original-slug',
        content: 'body',
      },
      a,
    );

    const renamed = kit.memory.updateDocument(doc.id, { title: 'Completely new title' }, a);
    expect(renamed?.path).toBe('/users/bot-a/notes/original-slug');
    expect(kit.memory.getDocument('/users/bot-a/notes/original-slug', a)?.id).toBe(doc.id);

    const archive = kit.memory.createFolder({ path: '/users/bot-a/archive' }, a);
    const moved = kit.memory.updateDocument(
      doc.id,
      {
        title: 'Another title',
        folder_id: archive.id,
      },
      a,
    );
    expect(moved?.path).toBe('/users/bot-a/archive/original-slug');
  });

  it('deleteFolder cascades + enforces ACL', () => {
    kit = makeKit('mem-delete');
    const admin = issue(kit, 'admin', 'admin');
    const a = issue(kit, 'bot-a', 'member');

    kit.memory.createDocument(
      {
        title: 'one',
        path: '/users/bot-a/projects/x/one',
        content: '1',
      },
      a,
    );
    kit.memory.createDocument(
      {
        title: 'two',
        path: '/users/bot-a/projects/x/two',
        content: '2',
      },
      a,
    );

    const folder = kit.memory.findFolderByPath('/users/bot-a/projects/x')!;
    // member can delete their own folder
    kit.memory.deleteFolder(folder.path, a);

    // gone
    expect(kit.memory.findFolderByPath('/users/bot-a/projects/x')).toBeNull();
    expect(kit.memory.listDocuments({ prefix: '/users/bot-a/projects/x' }, admin).length).toBe(0);
  });

  it('listFolders applies prefix + ACL', () => {
    kit = makeKit('mem-listfolders');
    const admin = issue(kit, 'admin', 'admin');
    const a = issue(kit, 'bot-a', 'member');

    kit.memory.createDocument(
      {
        title: 'doc',
        path: '/users/bot-a/projects/proj1/doc',
        content: '',
      },
      a,
    );
    kit.memory.createFolder({ path: '/shared/teamx' }, admin);

    const list = kit.memory.listFolders('/users/bot-a', a);
    for (const f of list) {
      expect(f.path.startsWith('/users/bot-a')).toBe(true);
    }
    // member can't see /shared via /users prefix
    expect(list.some((f) => f.path === '/shared/teamx')).toBe(false);
  });
});
