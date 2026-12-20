import { ListChecks, MoreHorizontal, OctagonX, Plus, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { canManageProject, canWriteProject, useWhoami } from '../components/t5t/access';
import { BottleneckCallout } from '../components/t5t/BottleneckCallout';
import { CollaboratorBar } from '../components/t5t/CollaboratorBar';
import { EvaluatorDialog } from '../components/t5t/EvaluatorDialog';
import { EvaluatorPanel } from '../components/t5t/EvaluatorPanel';
import { FeedbackThread } from '../components/t5t/FeedbackThread';
import { GoalBanner } from '../components/t5t/GoalBanner';
import { KillProjectDialog } from '../components/t5t/KillProjectDialog';
import styles from '../components/t5t/project.module.css';
import { PushEntryDialog } from '../components/t5t/PushEntryDialog';
import { RelatedDocs } from '../components/t5t/RelatedDocs';
import { StatusPill } from '../components/t5t/StatusPill';
import { T5TTimeline } from '../components/t5t/T5TTimeline';
import { TextEditDialog } from '../components/t5t/TextEditDialog';
import { TopFiveList } from '../components/t5t/TopFiveList';
import { WIPBoard } from '../components/t5t/WIPBoard';
import { WipDialog } from '../components/t5t/WipDialog';
import { api, ApiError, type Evaluator, type FeedbackEntry, type ProjectDetailResponse, type T5TEntry, type WipStatus, type WIPItem } from '../lib/api';
import { formatRelative } from '../lib/format';
import { t5tApi, t5tError } from '../lib/t5t-api';
import {
  AlertDialog,
  AsyncState,
  Badge,
  Button,
  DropdownMenu,
  EmptyState,
  useToast,
} from '../ui';

export function T5tProject() {
  const { slug = '' } = useParams();
  const { toast } = useToast();
  const me = useWhoami();
  const [detail, setDetail] = useState<ProjectDetailResponse | null>(null);
  const [err, setErr] = useState<{ status?: number; message: string } | null>(null);

  /* Timeline pagination: the detail read carries only the newest page
     (T5T_ENTRIES_PAGE_SIZE). Older pages are appended here as the user
     scrolls; a refresh resets them back to the fresh first page. */
  const [olderEntries, setOlderEntries] = useState<T5TEntry[]>([]);
  const [olderFeedback, setOlderFeedback] = useState<FeedbackEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const [pushOpen, setPushOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const [bottleneckOpen, setBottleneckOpen] = useState(false);
  const [killOpen, setKillOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [evaluatorOpen, setEvaluatorOpen] = useState(false);
  const [wipFor, setWipFor] = useState<string | null>(null);

  const load = useCallback(
    (live: () => boolean) => {
      api
        .getT5tProject(slug)
        .then((d) => {
          if (!live()) return;
          setDetail(d);
          setOlderEntries([]);
          setOlderFeedback([]);
          setNextCursor(d.nextEntriesCursor ?? null);
          setLoadMoreFailed(false);
        })
        .catch((e) => {
          if (e instanceof ApiError && e.status === 401) return;
          if (!live()) return;
          if (e instanceof ApiError && e.status === 404) {
            setErr({ status: 404, message: `project_not_found · ${slug}` });
            return;
          }
          setErr({ message: e instanceof Error ? e.message : 'failed' });
        });
    },
    [slug],
  );

  useEffect(() => {
    let alive = true;
    setDetail(null);
    setErr(null);
    setOlderEntries([]);
    setOlderFeedback([]);
    setNextCursor(null);
    load(() => alive);
    return () => {
      alive = false;
    };
  }, [load]);

  const refresh = useCallback(() => {
    load(() => true);
  }, [load]);

  const loadingMoreRef = useRef(false);
  const loadMore = useCallback(() => {
    const cursor = nextCursor;
    if (!cursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    api
      .getT5tProjectEntries(slug, cursor)
      .then((page) => {
        setOlderEntries((prev) => [...prev, ...page.entries]);
        setOlderFeedback((prev) => [...prev, ...page.feedback]);
        setNextCursor(page.nextCursor);
        setLoadMoreFailed(false);
      })
      .catch(() => setLoadMoreFailed(true))
      .finally(() => {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      });
  }, [slug, nextCursor]);

  /* Auto-load the next page when the sentinel scrolls into view; the button
     below stays as the manual fallback (and the retry path on failure). */
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !nextCursor || loadMoreFailed) return;
    const observer = new IntersectionObserver((observed) => {
      if (observed.some((o) => o.isIntersecting)) loadMore();
    }, { rootMargin: '200px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [nextCursor, loadMoreFailed, loadMore]);

  const entries = useMemo(
    () => (detail ? [...detail.entries, ...olderEntries] : []),
    [detail, olderEntries],
  );
  const feedback = useMemo(
    () => (detail ? [...detail.feedback, ...olderFeedback] : []),
    [detail, olderFeedback],
  );

  const project = detail?.project;
  const canWrite = project ? canWriteProject(project, me) : false;
  const canManage = project ? canManageProject(project, me) : false;
  const isKilled = project?.status === 'killed' || project?.status === 'archived';
  // Killed projects are reopened first — every other write stays off.
  const canEdit = canWrite && !isKilled;

  const failToast = useCallback(
    (e: unknown, verb: string) => {
      if (e instanceof ApiError && e.status === 401) return;
      toast({ title: t5tError(e, verb).message, variant: 'error' });
    },
    [toast],
  );

  /* ---- writes ---- */

  const saveGoal = async (text: string) => {
    await t5tApi.setGoal(slug, text);
    toast({ title: 'Goal updated', variant: 'success' });
    refresh();
  };

  const saveBottleneck = async (text: string) => {
    await t5tApi.setBottleneck(slug, text);
    toast({ title: 'Bottleneck updated', variant: 'success' });
    refresh();
  };

  const clearBottleneck = () => {
    t5tApi
      .clearBottleneck(slug)
      .then(() => {
        toast({ title: 'Bottleneck cleared' });
        refresh();
      })
      .catch((e) => failToast(e, 'Clear bottleneck'));
  };

  const addEvaluator = async (input: { evaluatorId: string; description: string }) => {
    await t5tApi.upsertEvaluator(slug, input);
    toast({ title: `Evaluator ${input.evaluatorId} added`, variant: 'success' });
    refresh();
  };

  const addWip = async (input: { title: string; status: WipStatus }) => {
    if (!wipFor) return;
    await t5tApi.createWip(slug, { evaluatorId: wipFor, ...input });
    toast({ title: 'WIP item added', variant: 'success' });
    refresh();
  };

  /* Optimistic status transition with rollback (§2.2.3). The evaluator
     column never moves — the server locks transitions to it. */
  const transitionWip = (item: WIPItem, status: WipStatus) => {
    const prev = detail;
    setDetail((d) =>
      d
        ? {
            ...d,
            wipBoard: d.wipBoard.map((col) => ({
              ...col,
              items: col.items.map((i) => (i.wipId === item.wipId ? { ...i, status } : i)),
            })),
          }
        : d,
    );
    t5tApi
      .transitionWip(slug, item.wipId, status)
      .then(() => {
        toast({ title: `WIP item moved to ${status}`, variant: 'success' });
        refresh();
      })
      .catch((e) => {
        setDetail(prev);
        failToast(e, 'Move WIP item');
      });
  };

  const toggleMet = (ev: Evaluator) => {
    const prev = detail;
    const met = !ev.met;
    setDetail((d) =>
      d
        ? {
            ...d,
            project: {
              ...d.project,
              evaluators: d.project.evaluators.map((e2) =>
                e2.evaluatorId === ev.evaluatorId ? { ...e2, met } : e2,
              ),
            },
          }
        : d,
    );
    t5tApi
      .upsertEvaluator(slug, { evaluatorId: ev.evaluatorId, met })
      .then(() => {
        toast({ title: met ? `Evaluator ${ev.evaluatorId} marked met` : `Evaluator ${ev.evaluatorId} marked unmet` });
        refresh();
      })
      .catch((e) => {
        setDetail(prev);
        failToast(e, 'Update evaluator');
      });
  };

  const changeCollaborator = async (action: 'add' | 'remove', agent: string) => {
    try {
      await t5tApi.setCollaborator(slug, action, agent);
      toast({ title: action === 'add' ? `Collaborator @${agent} added` : `Collaborator @${agent} removed` });
      refresh();
    } catch (e) {
      failToast(e, action === 'add' ? 'Add collaborator' : 'Remove collaborator');
      throw e; // the add dialog shows the same error inline
    }
  };

  const onPushed = () => {
    toast({ title: 'Entry pushed', variant: 'success' });
    refresh();
  };

  const onKilled = () => {
    toast({ title: 'Project killed' });
    refresh();
  };

  const onReopen = () => {
    t5tApi
      .reopenProject(slug)
      .then(() => {
        toast({ title: 'Project reopened', variant: 'success' });
        refresh();
      })
      .catch((e) => failToast(e, 'Reopen project'));
  };

  if (err?.status === 404) {
    return (
      <div className={styles.page}>
        <EmptyState
          icon={<OctagonX size={20} aria-hidden />}
          title="Project not found"
          description={`No project named "${slug}" — it may have been renamed, or never existed.`}
          action={
            <Link to="/t5t">
              <Button variant="secondary">Back to board</Button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.head}>
        <div className={styles.title}>
          <span className={`${styles.slug} ds-mono`}>{slug}</span>
          <h1>{project?.name || slug}</h1>
        </div>
        <div className={styles.headActions}>
          {canEdit ? (
            <Button onClick={() => setPushOpen(true)}>
              <Plus size={14} aria-hidden /> Push entry
            </Button>
          ) : null}
          {canWrite && isKilled ? (
            <Button variant="secondary" onClick={() => setReopenOpen(true)}>
              <RotateCcw size={14} aria-hidden /> Reopen project
            </Button>
          ) : null}
          {canEdit ? (
            <DropdownMenu
              align="end"
              trigger={
                <Button variant="secondary" aria-label="Project actions">
                  <MoreHorizontal size={14} aria-hidden /> Actions
                </Button>
              }
              items={[
                { label: 'Edit goal', onSelect: () => setGoalOpen(true) },
                { label: 'Edit bottleneck', onSelect: () => setBottleneckOpen(true) },
                { label: 'Add evaluator', icon: <ListChecks size={14} />, onSelect: () => setEvaluatorOpen(true) },
                { label: 'Archive project', onSelect: () => setArchiveOpen(true) },
                { label: 'Kill project', destructive: true, onSelect: () => setKillOpen(true) },
              ]}
            />
          ) : null}
        </div>
      </div>

      <AsyncState loading={!detail && !err} error={err?.message} onRetry={refresh}>
        {detail && project ? (
          <>
            <div className={styles.meta}>
              <StatusPill status={project.status} showUnknown />
              <span>
                Owner · <strong>{project.leaderEmail || 'no owner'}</strong>
              </span>
              <span>
                Last activity ·{' '}
                {project.lastPush ? formatRelative(project.lastPush) : 'never pushed'}
              </span>
              {project.archiveReason ? <span>Archive reason · {project.archiveReason}</span> : null}
              {project.killCriteria ? <span>Kill criteria · {project.killCriteria}</span> : null}
              {!canWrite ? (
                <span className={styles.readOnlyNote}>
                  Read-only — {project.leaderEmail || (project.allowedUsers ?? []).length > 0
                    ? 'only the owner can edit'
                    : 'unclaimed projects have no owner who can edit'}
                </span>
              ) : null}
            </div>

            <CollaboratorBar
              collaborators={project.collaborators ?? project.allowedUsers}
              canManage={canManage && !isKilled}
              onChange={changeCollaborator}
            />

            <div className={styles.grid}>
              <GoalBanner goal={project.goal} canWrite={canEdit} onEdit={() => setGoalOpen(true)} />
              <BottleneckCallout
                bottleneck={project.bottleneck}
                canWrite={canEdit}
                onEdit={() => setBottleneckOpen(true)}
                onClear={clearBottleneck}
              />
              <RelatedDocs slug={project.slug} />
              <TopFiveList items={detail.topFive} project={project.slug} canWrite={canEdit} onChanged={refresh} />

              <div className={styles.cols}>
                <div className={styles.col}>
                  <WIPBoard
                    columns={detail.wipBoard}
                    canWrite={canEdit}
                    onTransition={transitionWip}
                    onAddWip={(evaluatorId) => setWipFor(evaluatorId)}
                    onAddEvaluator={() => setEvaluatorOpen(true)}
                  />
                  <section className={styles.section} aria-label="Timeline">
                    <div className={styles.sectionHead}>
                      <span className="ds-eyebrow">Timeline</span>
                      <Badge tone="default">{detail.entriesTotal ?? entries.length}</Badge>
                    </div>
                    {entries.length > 0 ? (
                      <>
                        <T5TTimeline entries={entries} />
                        {nextCursor ? (
                          <div ref={sentinelRef} className={styles.loadMore}>
                            <Button
                              variant="secondary"
                              onClick={loadMore}
                              disabled={loadingMore}
                            >
                              {loadMoreFailed
                                ? 'Load failed — retry'
                                : loadingMore
                                  ? 'Loading…'
                                  : `Load older entries (${entries.length}/${detail.entriesTotal ?? entries.length})`}
                            </Button>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <EmptyState
                        title="No entries yet"
                        description="Daily entries are the project's heartbeat — push the first one."
                        action={
                          canEdit ? (
                            <Button onClick={() => setPushOpen(true)}>
                              <Plus size={14} aria-hidden /> Push entry
                            </Button>
                          ) : undefined
                        }
                      />
                    )}
                  </section>
                </div>
                <div className={styles.col}>
                  <EvaluatorPanel
                    evaluators={project.evaluators}
                    canWrite={canEdit}
                    onToggleMet={toggleMet}
                    onAdd={() => setEvaluatorOpen(true)}
                  />
                  <FeedbackThread
                    feedback={feedback}
                    entries={entries}
                    onPosted={refresh}
                    onPushEntry={canEdit ? () => setPushOpen(true) : undefined}
                  />
                </div>
              </div>
            </div>
          </>
        ) : null}
      </AsyncState>

      <PushEntryDialog
        open={pushOpen}
        onOpenChange={setPushOpen}
        projects={[slug]}
        fixedProject={slug}
        onPushed={onPushed}
      />
      <TextEditDialog
        open={goalOpen}
        onOpenChange={setGoalOpen}
        title="Edit goal"
        label="Goal"
        initial={project?.goal ?? ''}
        placeholder="One line: what this project is for"
        submitLabel="Save goal"
        onSubmit={saveGoal}
      />
      <TextEditDialog
        open={bottleneckOpen}
        onOpenChange={setBottleneckOpen}
        title="Edit bottleneck"
        label="Bottleneck"
        initial={project?.bottleneck && !project.bottleneck.cleared ? project.bottleneck.text : ''}
        placeholder="The one thing blocking this project"
        submitLabel="Save bottleneck"
        onSubmit={saveBottleneck}
      />
      <EvaluatorDialog
        open={evaluatorOpen}
        onOpenChange={setEvaluatorOpen}
        existingIds={(project?.evaluators ?? []).map((e) => e.evaluatorId)}
        onSubmit={addEvaluator}
      />
      <WipDialog
        open={wipFor !== null}
        onOpenChange={(open) => {
          if (!open) setWipFor(null);
        }}
        evaluatorId={wipFor ?? ''}
        onSubmit={addWip}
      />
      <TextEditDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title="Archive project"
        description="Remove this project from active views. History stays available and the project can be reopened. Move or archive active children first."
        label="Archive reason"
        initial=""
        submitLabel="Archive project"
        onSubmit={async (reason) => {
          await t5tApi.archiveProject(slug, reason);
          toast({ title: 'Project archived', variant: 'success' });
          refresh();
        }}
      />
      <KillProjectDialog
        open={killOpen}
        onOpenChange={setKillOpen}
        slug={slug}
        name={project?.name}
        killCriteria={project?.killCriteria}
        onKilled={onKilled}
      />
      <AlertDialog
        open={reopenOpen}
        onOpenChange={setReopenOpen}
        title="Reopen project?"
        description="Restore this project to active tracking. History is untouched."
        confirmLabel="Reopen project"
        onConfirm={onReopen}
      />
    </div>
  );
}
