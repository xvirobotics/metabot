import { FolderPlus, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { AnomalyZone } from '../components/t5t/AnomalyZone';
import {
  DEFAULT_FILTER,
  corePortfolioProjects,
  filterProjects,
  ownerOptions,
  type BoardFilter,
} from '../components/t5t/board-utils';
import styles from '../components/t5t/board.module.css';
import { NewProjectDialog } from '../components/t5t/NewProjectDialog';
import { FlatTable, OwnerGroups } from '../components/t5t/ProjectLists';
import { filterProjectTree, onlyLinkedTree, ProjectTree } from '../components/t5t/ProjectTree';
import { PushEntryDialog } from '../components/t5t/PushEntryDialog';
import { T5TTimeline } from '../components/t5t/T5TTimeline';
import { api, ApiError, type BoardResponse, type ProjectTreeResponse } from '../lib/api';
import { formatRelative } from '../lib/format';
import { t5tApi } from '../lib/t5t-api';
import { AsyncState, Badge, Button, EmptyState, useToast } from '../ui';

type ViewMode = 'core' | 'tree' | 'user' | 'flat';

export function T5tBoard() {
  const { toast } = useToast();
  const [board, setBoard] = useState<BoardResponse | null>(null);
  const [tree, setTree] = useState<ProjectTreeResponse | null>(null);
  const [boardErr, setBoardErr] = useState<string | null>(null);
  const [treeErr, setTreeErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<BoardFilter>(DEFAULT_FILTER);
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const [pushFixed, setPushFixed] = useState<string | undefined>(undefined);
  const loc = useLocation();
  const nav = useNavigate();

  /* First paint: the tree payload already carries every project, so it wins
     the race; the larger board/timeline payload follows (unchanged from the
     legacy route). Post-write refreshes bypass the 15s memo cache via
     t5t-api's direct reads. */
  useEffect(() => {
    let live = true;
    const loadBoard = () =>
      api
        .getT5tBoard()
        .then((b) => {
          if (live) setBoard(b);
        })
        .catch((e) => {
          if (e instanceof ApiError && e.status === 401) return;
          if (live) setBoardErr(e instanceof Error ? e.message : 'failed');
        });

    api
      .getT5tTree()
      .then((t) => {
        if (live) setTree(t);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (live) setTreeErr(e instanceof Error ? e.message : 'failed');
      })
      .finally(loadBoard);
    return () => {
      live = false;
    };
  }, []);

  const refreshSummaries = useCallback(async () => {
    const [t, b] = await Promise.all([t5tApi.fetchTree(), t5tApi.fetchBoard()]);
    setTree(t);
    setBoard(b);
    setTreeErr(null);
    setBoardErr(null);
  }, []);

  const viewParam = new URLSearchParams(loc.search).get('view');
  const view: ViewMode = viewParam === 'tree'
    ? 'tree'
    : viewParam === 'flat'
      ? 'flat'
      : viewParam === 'user'
        ? 'user'
        : 'core';

  const allProjects = useMemo(() => tree?.projects ?? board?.projects ?? [], [tree?.projects, board?.projects]);
  const visibleProjects = useMemo(() => filterProjects(allProjects, filter), [allProjects, filter]);
  const visibleCoreProjects = useMemo(
    () => filterProjects(corePortfolioProjects(allProjects), filter),
    [allProjects, filter],
  );
  const visibleTree = useMemo(() => {
    if (!tree) return [];
    return onlyLinkedTree(filterProjectTree(tree.roots, filter));
  }, [tree, filter]);
  const owners = useMemo(() => ownerOptions(allProjects), [allProjects]);
  const killedCount = useMemo(
    () => allProjects.filter((p) => p.status === 'killed' || p.status === 'archived').length,
    [allProjects],
  );
  const filtersActive =
    filter.showKilled || filter.owner !== 'all' || filter.query.trim().length > 0;

  const setView = (v: ViewMode) => {
    const params = new URLSearchParams(loc.search);
    if (v === 'core') params.delete('view');
    else params.set('view', v);
    const qs = params.toString();
    nav(qs ? `/t5t?${qs}` : '/t5t', { replace: true });
  };

  const openPush = (slug?: string) => {
    setPushFixed(slug);
    setPushOpen(true);
  };

  const onPushed = (project: string) => {
    toast({ title: `Entry pushed to ${project}`, variant: 'success' });
    void refreshSummaries().catch(() => {});
  };

  const onCreated = (slug: string) => {
    toast({ title: `Project ${slug} created`, variant: 'success' });
    void refreshSummaries().catch(() => {});
  };

  const noProjectsYet = allProjects.length === 0;
  const emptyForView = noProjectsYet ? (
    <EmptyState
      title="No projects yet"
      description="Create the first project, or push an entry to a new slug — it creates the project with you as owner."
      action={
        <Button onClick={() => setNewProjectOpen(true)}>
          <FolderPlus size={14} aria-hidden /> New project
        </Button>
      }
    />
  ) : view === 'tree' && visibleTree.length === 0 ? (
    <EmptyState
      title="No linked projects"
      description={
        filtersActive
          ? 'No linked projects match the current filters — the flat view lists everything that matches.'
          : 'Nothing has a parent/child link yet — flat and by-owner views list everything.'
      }
      action={
        <>
          <Button variant="secondary" onClick={() => setView('flat')}>
            Open flat view
          </Button>{' '}
          <Button onClick={() => setNewProjectOpen(true)}>
            <FolderPlus size={14} aria-hidden /> New project
          </Button>
        </>
      }
    />
  ) : (view === 'core' ? visibleCoreProjects : visibleProjects).length === 0 ? (
    <EmptyState
      title="No projects match the current filters"
      description="Loosen the search or owner filter to see more."
      action={
        <Button variant="secondary" onClick={() => setFilter(DEFAULT_FILTER)}>
          Clear filters
        </Button>
      }
    />
  ) : null;

  const loading = !tree && !board && !treeErr;
  const fatalErr = !tree && !board ? treeErr : null;

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div className={styles.title}>
          <span className="ds-eyebrow">Tracking</span>
          <h1>T5T board</h1>
        </div>
        <div className={styles.headActions}>
          <Button variant="secondary" onClick={() => setNewProjectOpen(true)}>
            <FolderPlus size={14} aria-hidden /> New project
          </Button>
          <Button onClick={() => openPush()}>
            <Plus size={14} aria-hidden /> Push entry
          </Button>
        </div>
      </div>

      {board ? <AnomalyZone items={board.anomalies} /> : null}

      <div className={styles.toolbar} role="search">
        <div className={styles.viewToggle} role="group" aria-label="Board view">
          {(
            [
              ['core', 'Company core'],
              ['tree', 'Tree'],
              ['user', 'By owner'],
              ['flat', 'Flat'],
            ] as [ViewMode, string][]
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              className={styles.viewToggleBtn}
              aria-pressed={view === v}
              onClick={() => setView(v)}
            >
              {label}
            </button>
          ))}
        </div>
        <input
          type="search"
          className={styles.search}
          placeholder="Filter by slug, name, goal…"
          aria-label="Filter projects"
          value={filter.query}
          onChange={(e) => setFilter((f) => ({ ...f, query: e.target.value }))}
        />
        <select
          className={styles.ownerSelect}
          aria-label="Filter by owner"
          value={filter.owner}
          onChange={(e) => setFilter((f) => ({ ...f, owner: e.target.value }))}
        >
          <option value="all">All owners</option>
          {owners.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Button
          variant="ghost"
          size="sm"
          className={styles.killedToggle}
          aria-pressed={filter.showKilled}
          onClick={() => setFilter((f) => ({ ...f, showKilled: !f.showKilled }))}
          disabled={killedCount === 0 && !filter.showKilled}
        >
          {filter.showKilled ? `Hide archived / killed (${killedCount})` : `Show archived / killed (${killedCount})`}
        </Button>
      </div>

      <AsyncState loading={loading} error={fatalErr} onRetry={() => location.reload()}>
        <section className={styles.section} aria-label="Projects">
          <div className={styles.sectionHead}>
            <span className="ds-eyebrow">{view === 'core' ? 'Company core' : 'Projects'}</span>
            <Badge tone="default">{view === 'core' ? visibleCoreProjects.length : visibleProjects.length}</Badge>
          </div>
          {emptyForView ? (
            emptyForView
          ) : view === 'core' ? (
            <FlatTable projects={visibleCoreProjects} onPushEntry={openPush} />
          ) : view === 'tree' ? (
            tree ? (
              <ProjectTree nodes={visibleTree} />
            ) : (
              <AsyncState loading={!treeErr} error={treeErr}>
                {null}
              </AsyncState>
            )
          ) : view === 'flat' ? (
            <FlatTable projects={visibleProjects} onPushEntry={openPush} />
          ) : (
            <OwnerGroups projects={visibleProjects} />
          )}
        </section>

        <section className={styles.section} aria-label="Recent entries">
          <div className={styles.sectionHead}>
            <span className="ds-eyebrow">Recent entries</span>
            <Badge tone="default">{board?.recentEntries.length ?? '—'}</Badge>
          </div>
          {board ? (
            board.recentEntries.length > 0 ? (
              <T5TTimeline entries={board.recentEntries} />
            ) : (
              <EmptyState
                title="No entries yet"
                description="Entries pushed to any project land here."
                action={
                  <Button variant="secondary" onClick={() => openPush()}>
                    <Plus size={14} aria-hidden /> Push entry
                  </Button>
                }
              />
            )
          ) : (
            <AsyncState loading={!boardErr} error={boardErr}>
              {null}
            </AsyncState>
          )}
        </section>

        {(board || tree) && (
          <div className={styles.footer}>generated {formatRelative((board || tree)!.generatedAt)}</div>
        )}
      </AsyncState>

      <NewProjectDialog
        open={newProjectOpen}
        onOpenChange={setNewProjectOpen}
        projects={allProjects}
        onCreated={onCreated}
      />
      <PushEntryDialog
        open={pushOpen}
        onOpenChange={setPushOpen}
        projects={allProjects.map((p) => p.slug)}
        fixedProject={pushFixed}
        onPushed={onPushed}
      />
    </div>
  );
}
