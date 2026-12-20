/* ============================================================
   OwnersView — hub view ?view=owners (&owner=<groupKey>), the merged-in
   replacement for the orphaned /users route (redesign §4.2).

   Pure client-side bucket: walk the top-level children of the folder tree
   and split into `/users/<name>` per-user groups + one synthetic
   "Shared / Public" group that aggregates everything else. NEVER narrows
   readableNamespaces — the server's read response is shown verbatim,
   just re-arranged by topic.
   ============================================================ */

import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Folder } from 'lucide-react';
import { api, ApiError, type DocumentSummary, type FolderTreeNode } from '../../lib/api';
import { DocRow } from '../DocRow';
import { AsyncState, cn } from '../../ui';
import styles from './OwnersView.module.css';
import tableStyles from './DocTable.module.css';

export interface UserGroup {
  key: string;
  label: string;
  folders: FolderTreeNode[];
  docCount: number;
  kind: 'user' | 'shared';
}

// Hoist the children of any `agents/` subfolder so bot folders render directly
// under the user. Mirrors the server-side self-namespace model: writes land at
// `/users/<owner>/agents/<bot>/...` but the `agents/` segment is plumbing — the
// tree should show each bot as a peer of the user-level docs, not buried one
// level deeper. Non-`agents` siblings (user-level docs / folders) pass through.
export function flattenAgentsLayer(userNode: FolderTreeNode): FolderTreeNode {
  const out: FolderTreeNode = { ...userNode, children: [] };
  for (const child of userNode.children) {
    if (child.name === 'agents' && child.path.endsWith('/agents') && child.children.length > 0) {
      out.children.push(...child.children);
    } else {
      out.children.push(child);
    }
  }
  return out;
}

export function totalDocs(n: FolderTreeNode): number {
  return n.document_count + n.children.reduce((s, c) => s + totalDocs(c), 0);
}

export function bucketTree(root: FolderTreeNode): UserGroup[] {
  const users: UserGroup[] = [];
  const sharedFolders: FolderTreeNode[] = [];

  // Look for `/users` at depth-1; its children are the per-user roots.
  const usersFolder = root.children.find((c) => c.name === 'users' && c.path === '/users');
  if (usersFolder) {
    for (const rawUserNode of usersFolder.children) {
      const userNode = flattenAgentsLayer(rawUserNode);
      users.push({
        key: userNode.path,
        label: userNode.name,
        folders: [userNode],
        docCount: totalDocs(userNode),
        kind: 'user',
      });
    }
  }

  // Everything else at depth-1 (besides `/users`) goes into Shared / Public.
  for (const child of root.children) {
    if (child === usersFolder) continue;
    sharedFolders.push(child);
  }

  users.sort((a, b) => a.label.localeCompare(b.label));

  const sharedDocCount = sharedFolders.reduce((sum, f) => sum + totalDocs(f), 0);
  const shared: UserGroup = {
    key: '__shared__',
    label: 'Shared / Public',
    folders: sharedFolders,
    docCount: sharedDocCount,
    kind: 'shared',
  };

  return [shared, ...users];
}

export function OwnersView() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tree, setTree] = useState<FolderTreeNode | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .folderTree()
      .then((t) => {
        if (live) {
          setTree(t);
          setErr(null);
        }
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (live) setErr(e instanceof Error ? e.message : 'failed');
      });
    return () => {
      live = false;
    };
  }, [nonce]);

  const groups = useMemo(() => (tree ? bucketTree(tree) : []), [tree]);

  // The selected group lives in the URL (?owner=<groupKey>). Default: first.
  const selectedKey = searchParams.get('owner') || groups[0]?.key || null;
  const selectedGroup = groups.find((g) => g.key === selectedKey) ?? groups[0] ?? null;

  return (
    <section aria-label="Documents by owner" className={styles.layout}>
      <div className={styles.groups}>
        <h2 className="ds-eyebrow">Owners</h2>
        <AsyncState loading={!tree && !err} error={err} onRetry={() => setNonce((n) => n + 1)}>
          <ul className={styles.groupList}>
            {groups.map((g) => {
              const active = g.key === selectedGroup?.key;
              return (
                <li key={g.key}>
                  <button
                    type="button"
                    className={cn(styles.groupRow, active && styles.groupRowActive)}
                    aria-pressed={active}
                    onClick={() => setSearchParams({ view: 'owners', owner: g.key })}
                  >
                    <span className={styles.groupName}>{g.label}</span>
                    <span className={cn(styles.groupCount, 'tabular-nums')}>{g.docCount}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className={styles.note}>
            Presentation-only grouping. Every @xvi user sees the full set — server-side authorization is unchanged.
          </p>
        </AsyncState>
      </div>
      <div className={styles.groupContent}>
        {tree && selectedGroup ? <GroupView group={selectedGroup} /> : null}
      </div>
    </section>
  );
}

function GroupView({ group }: { group: UserGroup }) {
  if (group.folders.length === 0) {
    return <p className={styles.emptyGroup}>No folders in this group.</p>;
  }

  return (
    <>
      <ul className={styles.folderList}>
        {group.folders.map((f) => (
          <li key={f.id} className={styles.folder}>
            <Link to={`/memory${f.path}`} className={styles.folderLink}>
              <Folder size={13} aria-hidden="true" className={styles.folderIcon} />
              <span className={cn(styles.folderPath, 'ds-mono')}>{f.path}</span>
              <span className={cn(styles.folderCount, 'tabular-nums')}>{totalDocs(f)}</span>
            </Link>
            {f.children.length > 0 && (
              <ul className={styles.folderChildren}>
                {f.children.map((c) => (
                  <li key={c.id}>
                    <Link to={`/memory${c.path}`} className={cn(styles.folderLink, styles.folderLinkSub)}>
                      <span className={styles.folderName}>{c.name}</span>
                      <span className={cn(styles.folderCount, 'tabular-nums')}>{totalDocs(c)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <RecentDocsForGroup group={group} />
    </>
  );
}

// Eagerly fetch the first folder's documents so the view has content for
// power-users who want to skim before drilling in.
function RecentDocsForGroup({ group }: { group: UserGroup }) {
  const [docs, setDocs] = useState<DocumentSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const first = group.folders[0];

  useEffect(() => {
    if (!first) {
      setDocs([]);
      return;
    }
    let live = true;
    setDocs(null);
    setErr(null);
    api
      .listDocumentsByFolder(first.id, 50)
      .then(({ documents }) => {
        if (live) setDocs(documents);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (live) setErr(e instanceof Error ? e.message : 'failed');
      });
    return () => {
      live = false;
    };
  }, [first, group.key, nonce]);

  if (!first) return null;
  return (
    <div className={styles.recent}>
      <h3 className="ds-eyebrow">Recent in {first.path}</h3>
      <AsyncState
        loading={!docs && !err}
        error={err}
        onRetry={() => setNonce((n) => n + 1)}
        empty={docs?.length === 0 ? true : undefined}
      >
        <ul className={tableStyles.list}>
          {(docs ?? []).map((d) => (
            <li key={d.id}>
              <DocRow doc={d} />
            </li>
          ))}
        </ul>
      </AsyncState>
    </div>
  );
}
