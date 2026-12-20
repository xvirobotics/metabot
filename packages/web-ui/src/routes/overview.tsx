import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  Bot,
  FileText,
  KanbanSquare,
  MessageSquare,
  Star,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import { EntityRefChip } from '../command/EntityRefChip';
import {
  api,
  ApiError,
  type AgentSummary,
  type AnomalyReason,
  type ChatConversation,
  type DocumentSummary,
  type ProjectStatus,
  type ProjectSummary,
  type AnomalyItem,
} from '../lib/api';
import type { EntityKind, EntityRef } from '../lib/entityref';
import { formatRelative } from '../lib/format';
import { AsyncState, Badge, cn, EmptyState } from '../ui';
import styles from './Overview.module.css';

/* ============================================================
   Overview — `/` (redesign §5.1): one page answering "what is
   happening now". Three independently-loading sections:
     Activity    — merged timeline: recent docs + t5t entries + chats
     Roadblocks  — board anomalies + uncleared-bottleneck projects
     Mine        — starred docs, my conversations, agents I own
   Each section is its own AsyncState; a failing source degrades to an
   empty lane instead of blanking the whole section.
   ============================================================ */

function useAsyncData<T>(loader: () => Promise<T>) {
  const [state, setState] = useState<{ data?: T; loading: boolean; error: Error | null }>({
    loading: true,
    error: null,
  });
  const [seq, setSeq] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    loader().then(
      (data) => {
        if (live) setState({ data, loading: false, error: null });
      },
      (e: unknown) => {
        // 401 already clears the local Bearer token inside api.ts.
        if (e instanceof ApiError && e.status === 401) return;
        if (live) setState({ loading: false, error: e instanceof Error ? e : new Error(String(e)) });
      },
    );
    return () => {
      live = false;
    };
    // loader is section-scoped; seq is the explicit retry trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq]);
  return { ...state, retry: () => setSeq((s) => s + 1) };
}

/** Per-source fallback: one slow/broken lane never empties the merge. */
async function tryOr<T>(fallback: T, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) throw e;
    return fallback;
  }
}

function SectionHead({
  eyebrow,
  title,
  links,
}: {
  eyebrow: string;
  title: string;
  links?: { to: string; label: string }[];
}) {
  return (
    <div className={styles.sectionHead}>
      <div>
        <p className="ds-eyebrow">{eyebrow}</p>
        <h2 className={styles.sectionTitle}>{title}</h2>
      </div>
      {links?.length ? (
        <div className={styles.sectionLinks}>
          {links.map((l) => (
            <Link key={l.to} to={l.to} className={styles.sectionLink}>
              {l.label} →
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------- Activity

const KIND_ICON: Record<EntityKind | 'chat', LucideIcon> = {
  memory: FileText,
  t5t: KanbanSquare,
  chat: MessageSquare,
  skill: FileText,
  agent: Bot,
};

interface ActivityItem {
  id: string;
  at: string;
  kind: EntityKind | 'chat';
  title: string;
  /** Entity jump chip (chat has no ref kind yet — plain link instead). */
  ref?: EntityRef;
  route: string;
}

function toTime(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

interface ActivityData {
  items: ActivityItem[];
}

async function loadActivity(): Promise<ActivityData> {
  const [docs, board, convs] = await Promise.all([
    tryOr<DocumentSummary[]>([], () => api.listDocuments(20).then((r) => r.documents)),
    tryOr(null, () => api.getT5tBoard()),
    tryOr<ChatConversation[]>([], () => api.listChatConversations().then((r) => r.conversations)),
  ]);

  const items: ActivityItem[] = [];
  for (const doc of docs) {
    items.push({
      id: `doc:${doc.id}`,
      at: doc.updated_at,
      kind: 'memory',
      title: doc.title || doc.path,
      ref: { kind: 'memory', value: doc.path },
      route: `/memory${doc.path.startsWith('/') ? doc.path : `/${doc.path}`}`,
    });
  }
  for (const entry of board?.recentEntries ?? []) {
    items.push({
      id: `t5t:${entry.entryId}`,
      at: entry.createdAt,
      kind: 't5t',
      title: entry.items[0] ?? `${entry.items.length} items`,
      ref: { kind: 't5t', value: entry.project },
      route: `/t5t/${encodeURIComponent(entry.project)}`,
    });
  }
  for (const conv of convs) {
    const at = conv.lastMessageAt ?? conv.updatedAt;
    items.push({
      id: `chat:${conv.id}`,
      at,
      kind: 'chat',
      title: conv.title || conv.lastMessage?.senderDisplayName || 'Conversation',
      route: `/chat?c=${encodeURIComponent(conv.id)}`,
    });
  }
  items.sort((a, b) => toTime(b.at) - toTime(a.at));
  return { items: items.slice(0, 20) };
}

function ActivitySection() {
  const { data, loading, error, retry } = useAsyncData(loadActivity);
  return (
    <section className={styles.section}>
      <SectionHead
        eyebrow="Activity"
        title="Latest across memory, T5T and chat"
        links={[
          { to: '/chat', label: 'Open Chat' },
          { to: '/t5t', label: 'Open T5T' },
          { to: '/memory', label: 'Open Memory' },
        ]}
      />
      <AsyncState
        loading={loading}
        error={error}
        onRetry={retry}
        empty={
          !loading && !error && (data?.items.length ?? 0) === 0 ? (
            <EmptyState
              icon={<MessageSquare size={20} aria-hidden />}
              title="No activity yet"
              description="Documents, T5T entries and conversations will land here as work happens."
              action={<Link className={styles.sectionLink} to="/chat">Start a conversation →</Link>}
            />
          ) : undefined
        }
      >
        <ol className={styles.rows}>
          {data?.items.map((item) => {
            const Icon = KIND_ICON[item.kind];
            return (
              <li key={item.id} className={styles.row}>
                <span className={styles.rowIcon}>
                  <Icon size={16} aria-hidden />
                </span>
                <Link to={item.route} className={styles.rowTitle}>
                  {item.title}
                </Link>
                <span className={styles.rowMeta}>
                  {item.ref ? <EntityRefChip parsed={item.ref} /> : null}
                </span>
                <span className={cn(styles.rowTime, 'ds-mono', 'tabular-nums')} title={item.at}>
                  {item.at ? formatRelative(item.at) : ''}
                </span>
              </li>
            );
          })}
        </ol>
      </AsyncState>
    </section>
  );
}

// -------------------------------------------------------------- Roadblocks

const ANOMALY_LABEL: Record<AnomalyReason, string> = {
  no_owner: 'No owner',
  stale: 'Stale',
  kill_red: 'Red vs kill criteria',
  no_goal: 'No goal',
  no_evaluator: 'No evaluator',
  stale_bottleneck: 'Stale bottleneck',
};

const STATUS_TONE: Record<ProjectStatus, 'success' | 'warning' | 'error' | 'default'> = {
  green: 'success',
  yellow: 'warning',
  red: 'error',
  killed: 'default',
  archived: 'default',
  unknown: 'default',
};

interface RoadblockData {
  anomalies: AnomalyItem[];
  blocked: ProjectSummary[];
}

async function loadRoadblocks(): Promise<RoadblockData> {
  const board = await api.getT5tBoard();
  return {
    anomalies: board.anomalies,
    // The bottleneck signal the board used to drop (§5.1.2): surface
    // uncleared bottlenecks on live projects only — killed stays off.
    blocked: board.projects.filter((p) => p.status !== 'killed' && p.bottleneck && !p.bottleneck.cleared),
  };
}

function RoadblocksSection() {
  const { data, loading, error, retry } = useAsyncData(loadRoadblocks);
  const nothing = (data?.anomalies.length ?? 0) === 0 && (data?.blocked.length ?? 0) === 0;
  return (
    <section className={styles.section}>
      <SectionHead
        eyebrow="Roadblocks"
        title="What is stuck"
        links={[{ to: '/t5t', label: 'Open T5T' }]}
      />
      <AsyncState
        loading={loading}
        error={error}
        onRetry={retry}
        empty={
          !loading && !error && nothing ? (
            <EmptyState
              icon={<KanbanSquare size={20} aria-hidden />}
              title="Nothing is stuck"
              description="No anomalies on the T5T board and no open bottlenecks. Push an entry to keep the radar honest."
              action={<Link className={styles.sectionLink} to="/t5t">Open the board →</Link>}
            />
          ) : undefined
        }
      >
        <div className={styles.roadblocks}>
          {data?.anomalies.map((a) => (
            <Link
              key={`${a.project}:${a.reason}`}
              to={`/t5t/${encodeURIComponent(a.project)}`}
              className={styles.anomaly}
            >
              <span className={styles.anomalyIcon}>
                <TriangleAlert size={16} aria-hidden />
              </span>
              <span className={styles.anomalyBody}>
                <span className={styles.anomalyTitle}>
                  <Badge tone="warning">{ANOMALY_LABEL[a.reason] ?? a.reason}</Badge>{' '}
                  <span className={styles.anomalyProject}>{a.project}</span>
                </span>
                <span className={styles.anomalyDetail}>{a.detail}</span>
              </span>
              <span className={cn(styles.rowTime, 'ds-mono', 'tabular-nums')}>
                {a.lastPush ? formatRelative(a.lastPush) : '—'}
              </span>
            </Link>
          ))}
          {data?.blocked.map((p) => (
            <div key={p.slug} className={styles.blockedCard}>
              <div className={styles.blockedHead}>
                <Link to={`/t5t/${encodeURIComponent(p.slug)}`} className={styles.rowTitle}>
                  {p.name}
                </Link>
                <Badge tone={STATUS_TONE[p.status] ?? 'default'} dot>
                  {p.status}
                </Badge>
              </div>
              <p className={styles.blockedText}>{p.bottleneck?.text}</p>
            </div>
          ))}
        </div>
      </AsyncState>
    </section>
  );
}

// --------------------------------------------------------------------- Mine

interface MineData {
  favorites: DocumentSummary[];
  conversations: ChatConversation[];
  myAgents: AgentSummary[];
  /** false = whoami unavailable or no owner match — hide the lane quietly. */
  hasAgents: boolean;
}

async function loadMine(): Promise<MineData> {
  const [favorites, conversations, me, agents] = await Promise.all([
    tryOr<DocumentSummary[]>([], () => api.listFavoriteDocuments(8).then((r) => r.documents)),
    tryOr<ChatConversation[]>([], () => api.listChatConversations().then((r) => r.conversations)),
    tryOr(null, () => api.whoami()),
    tryOr<AgentSummary[]>([], () => api.listAgents().then((r) => r.agents)),
  ]);
  const myAgents = me ? agents.filter((a) => a.ownerName != null && a.ownerName === me.ownerName) : [];
  const convs = [...conversations]
    .sort((a, b) => toTime(b.lastMessageAt ?? b.updatedAt) - toTime(a.lastMessageAt ?? a.updatedAt))
    .slice(0, 5);
  return { favorites: favorites.slice(0, 8), conversations: convs, myAgents: myAgents.slice(0, 5), hasAgents: myAgents.length > 0 };
}

function MineSection() {
  const { data, loading, error, retry } = useAsyncData(loadMine);
  const nothing =
    (data?.favorites.length ?? 0) === 0 &&
    (data?.conversations.length ?? 0) === 0 &&
    (data?.myAgents.length ?? 0) === 0;
  return (
    <section className={styles.section}>
      <SectionHead eyebrow="Mine" title="Starred, unread and owned" />
      <AsyncState
        loading={loading}
        error={error}
        onRetry={retry}
        empty={
          !loading && !error && nothing ? (
            <EmptyState
              icon={<Star size={20} aria-hidden />}
              title="Nothing pinned to you yet"
              description="Star a document in Memory or start a conversation — this is where your half of the workspace shows up."
              action={<Link className={styles.sectionLink} to="/memory">Browse memory →</Link>}
            />
          ) : undefined
        }
      >
        <div className={styles.mineGrid}>
          <div className={styles.mineLane}>
            <h3 className={cn(styles.laneTitle, 'ds-eyebrow')}>Starred documents</h3>
            {data?.favorites.length ? (
              <ol className={styles.rows}>
                {data.favorites.map((doc) => (
                  <li key={doc.id} className={styles.row}>
                    <span className={styles.rowIcon}>
                      <Star size={16} aria-hidden />
                    </span>
                    <Link to={`/memory${doc.path.startsWith('/') ? doc.path : `/${doc.path}`}`} className={styles.rowTitle}>
                      {doc.title || doc.path}
                    </Link>
                    <span className={cn(styles.rowTime, 'ds-mono', 'tabular-nums')}>
                      {formatRelative(doc.updated_at)}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className={styles.laneEmpty}>No starred documents — the ★ in the memory reader pins here.</p>
            )}
          </div>
          <div className={styles.mineLane}>
            <h3 className={cn(styles.laneTitle, 'ds-eyebrow')}>Recent conversations</h3>
            {data?.conversations.length ? (
              <ol className={styles.rows}>
                {data.conversations.map((conv) => (
                  <li key={conv.id} className={styles.row}>
                    <span className={styles.rowIcon}>
                      <MessageSquare size={16} aria-hidden />
                    </span>
                    <Link to={`/chat?c=${encodeURIComponent(conv.id)}`} className={styles.rowTitle}>
                      {conv.title || 'Conversation'}
                    </Link>
                    {conv.unreadCount > 0 ? <Badge tone="default">{conv.unreadCount}</Badge> : null}
                    <span className={cn(styles.rowTime, 'ds-mono', 'tabular-nums')}>
                      {formatRelative(conv.lastMessageAt ?? conv.updatedAt)}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className={styles.laneEmpty}>No conversations yet.</p>
            )}
          </div>
          {data?.hasAgents ? (
            <div className={styles.mineLane}>
              <h3 className={cn(styles.laneTitle, 'ds-eyebrow')}>My agents</h3>
              <ol className={styles.rows}>
                {data.myAgents.map((agent) => (
                  <li key={agent.botName} className={styles.row}>
                    <span className={styles.rowIcon}>
                      <Bot size={16} aria-hidden />
                    </span>
                    <Link to={`/chat?agent=${encodeURIComponent(agent.botName)}`} className={styles.rowTitle}>
                      {agent.botName}
                    </Link>
                    <span className={cn(styles.rowTime, 'ds-mono', 'tabular-nums')}>
                      {formatRelative(agent.lastSeenAt)}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
      </AsyncState>
    </section>
  );
}

export function Overview() {
  return (
    <div className={styles.page}>
      <header className={styles.pageHead}>
        <p className="ds-eyebrow">What is happening now</p>
        <h1 className={styles.pageTitle}>Overview</h1>
      </header>
      <ActivitySection />
      <RoadblocksSection />
      <MineSection />
    </div>
  );
}
