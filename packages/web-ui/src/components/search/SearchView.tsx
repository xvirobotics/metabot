/* ============================================================
   SearchView — /search (redesign §5.8 + §4.3).
   Four independently-loaded sections (memory · skills · t5t ·
   agents). Each section owns its AsyncState: a failure shows
   what/why/how + Retry in place, never a fake "no matches".
   Result rows: type icon + title + meta + snippet; score is not
   surfaced (the API ranking is the ordering).
   Memory paginates with a "Load more" button (full page = maybe
   more); a failed page fetch shows an inline error + Retry below
   the list without touching the loaded rows.
   ============================================================ */

import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Bot, FileText, Puzzle, Search as SearchIcon, Target } from 'lucide-react';
import type { AgentSummary, ProjectSummary, SkillSearchResult } from '../../lib/api';
import { formatAbsolute, formatRelative } from '../../lib/format';
import { renderSafeSnippet } from '../../lib/render-markdown';
import { Badge, Button, EmptyState, Skeleton, type BadgeTone } from '../../ui';
import {
  CLIENT_SIDE_SECTIONS,
  type LoadMoreState,
  type MemorySectionState,
  type SearchSectionKey,
  type SectionState,
} from './search-sections';
import styles from './SearchView.module.css';

const PROJECT_STATUS_TONE: Record<ProjectSummary['status'], BadgeTone> = {
  green: 'success',
  yellow: 'warning',
  red: 'error',
  killed: 'error',
  archived: 'outline',
  unknown: 'outline',
};

function SectionShell({
  icon,
  title,
  count,
  clientSide,
  children,
}: {
  icon: ReactNode;
  title: string;
  count: number | null;
  clientSide: boolean;
  children: ReactNode;
}) {
  return (
    <section className={styles.section} aria-label={title}>
      <h2 className={styles.sectionTitle}>
        <span className={styles.sectionIcon} aria-hidden>
          {icon}
        </span>
        {title}
        <span className={styles.sectionCount}>{count === null ? '—' : count}</span>
        {clientSide ? <span className={styles.clientNote}>client-side match</span> : null}
      </h2>
      {children}
    </section>
  );
}

function SectionError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <div className={styles.error} role="alert">
      <p className={styles.errorWhat}>{error.message}</p>
      <p className={styles.errorText}>
        This section failed to load; the other sections are unaffected.
      </p>
      <p className={styles.errorText}>Check your connection, then try again.</p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

function NoMatches({ label }: { label: string }) {
  return <p className={styles.noMatches}>No {label} matches</p>;
}

function Row({
  to,
  title,
  meta,
  snippet,
  badge,
}: {
  to: string;
  title: string;
  meta?: ReactNode;
  snippet?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <li>
      <Link to={to} className={styles.row}>
        <span className={styles.rowHead}>
          {badge}
          <span className={styles.rowTitle}>{title}</span>
          {meta ? <span className={styles.rowMeta}>{meta}</span> : null}
        </span>
        {snippet ? <span className={styles.rowSnippet}>{snippet}</span> : null}
      </Link>
    </li>
  );
}

function MemoryResults({
  section,
  loadMore,
  onLoadMore,
}: {
  section: MemorySectionState;
  loadMore: LoadMoreState;
  onLoadMore: () => void;
}) {
  if (section.data!.length === 0) return <NoMatches label="memory" />;
  return (
    <>
      <ul className={styles.results}>
        {section.data!.map((r) => (
          <Row
            key={r.id}
            to={`/memory${r.path}`}
            title={r.title}
            badge={<Badge tone="outline">{r.path}</Badge>}
            meta={<span title={formatAbsolute(r.updated_at)}>{formatRelative(r.updated_at)}</span>}
            snippet={
              r.snippet ? (
                <span dangerouslySetInnerHTML={{ __html: renderSafeSnippet(r.snippet) }} />
              ) : undefined
            }
          />
        ))}
      </ul>
      {loadMore.error ? (
        <div className={styles.error} role="alert">
          <p className={styles.errorWhat}>{loadMore.error.message}</p>
          <p className={styles.errorText}>
            Loading the next page failed; the results above are unaffected.
          </p>
          <Button variant="secondary" size="sm" onClick={onLoadMore}>
            Retry
          </Button>
        </div>
      ) : section.hasMore ? (
        <div className={styles.loadMore}>
          <Button
            variant="secondary"
            size="sm"
            disabled={loadMore.pending}
            onClick={onLoadMore}
          >
            {loadMore.pending ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function SkillResults({ section }: { section: SectionState<SkillSearchResult> }) {
  if (section.data!.length === 0) return <NoMatches label="skill" />;
  return (
    <ul className={styles.results}>
      {section.data!.map((s) => (
        <Row
          key={s.id}
          to={`/skills/${encodeURIComponent(s.name)}`}
          title={s.name}
          badge={<Badge tone="outline">v{s.version}</Badge>}
          meta={<span title={formatAbsolute(s.updatedAt)}>{formatRelative(s.updatedAt)}</span>}
          snippet={
            s.snippet || s.description ? (
              <span
                dangerouslySetInnerHTML={{
                  __html: renderSafeSnippet(s.snippet || s.description || ''),
                }}
              />
            ) : undefined
          }
        />
      ))}
    </ul>
  );
}

function T5tResults({ section }: { section: SectionState<ProjectSummary> }) {
  if (section.data!.length === 0) return <NoMatches label="project" />;
  return (
    <ul className={styles.results}>
      {section.data!.map((p) => (
        <Row
          key={p.slug}
          to={`/t5t/${encodeURIComponent(p.slug)}`}
          title={p.name}
          badge={<Badge tone={PROJECT_STATUS_TONE[p.status]}>{p.status}</Badge>}
          meta={
            p.lastPush ? (
              <span title={formatAbsolute(p.lastPush)}>{formatRelative(p.lastPush)}</span>
            ) : undefined
          }
          snippet={p.goal ?? undefined}
        />
      ))}
    </ul>
  );
}

function AgentResults({ section }: { section: SectionState<AgentSummary> }) {
  if (section.data!.length === 0) return <NoMatches label="agent" />;
  return (
    <ul className={styles.results}>
      {section.data!.map((a) => (
        <Row
          key={a.botName}
          to={`/chat?agent=${encodeURIComponent(a.botName)}`}
          title={`@${a.botName}`}
          badge={
            <Badge tone={a.visible ? 'success' : 'outline'} dot>
              {a.visible ? 'visible' : 'hidden'}
            </Badge>
          }
          meta={<span title={formatAbsolute(a.lastSeenAt)}>{formatRelative(a.lastSeenAt)}</span>}
          snippet={a.ownerName ? `owner · ${a.ownerName}` : a.host}
        />
      ))}
    </ul>
  );
}

export interface SearchViewProps {
  q: string;
  sections: {
    memory: MemorySectionState;
    skills: SectionState<SkillSearchResult>;
    t5t: SectionState<ProjectSummary>;
    agents: SectionState<AgentSummary>;
  };
  onRetry: (key: SearchSectionKey) => void;
  onSearch: (q: string) => void;
  loadMoreMemoryState: LoadMoreState;
  onLoadMoreMemory: () => void;
}

export function SearchView({
  q,
  sections,
  onRetry,
  onSearch,
  loadMoreMemoryState,
  onLoadMoreMemory,
}: SearchViewProps) {
  const [draft, setDraft] = useState(q);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (trimmed) onSearch(trimmed);
  };

  const renderSection = <T, S extends SectionState<T>>(
    key: SearchSectionKey,
    icon: ReactNode,
    title: string,
    section: S,
    render: (section: S) => ReactNode,
  ) => (
    <SectionShell
      icon={icon}
      title={title}
      count={section.data ? section.data.length : null}
      clientSide={CLIENT_SIDE_SECTIONS.has(key)}
    >
      {section.error ? (
        <SectionError error={section.error} onRetry={() => onRetry(key)} />
      ) : section.data === null ? (
        <Skeleton lines={3} />
      ) : (
        render(section)
      )}
    </SectionShell>
  );

  return (
    <div className={styles.view}>
      <form className={styles.queryForm} onSubmit={submit} role="search">
        <label className={styles.queryField}>
          <span className="ds-eyebrow">Query</span>
          <input
            type="search"
            className={styles.queryInput}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Search memory, skills, projects and agents…"
            spellCheck={false}
            autoComplete="off"
            aria-label="Search query"
          />
        </label>
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>

      {!q ? (
        <EmptyState
          icon={<SearchIcon size={24} aria-hidden />}
          title="Search everything"
          description="Full-text search across memory and skills, plus a live client-side match over t5t projects and agents. The ⌘K palette is the other entry point."
          action={
            <Button
              variant="secondary"
              onClick={() => {
                const el = document.querySelector<HTMLInputElement>('input[type="search"]');
                el?.focus();
              }}
            >
              Focus the query box
            </Button>
          }
        />
      ) : (
        <div className={styles.sections}>
          {renderSection('memory', <FileText size={16} />, 'Memory', sections.memory, (s) => (
            <MemoryResults
              section={s}
              loadMore={loadMoreMemoryState}
              onLoadMore={onLoadMoreMemory}
            />
          ))}
          {renderSection('skills', <Puzzle size={16} />, 'Skills', sections.skills, (s) => (
            <SkillResults section={s} />
          ))}
          {renderSection('t5t', <Target size={16} />, 'T5T', sections.t5t, (s) => (
            <T5tResults section={s} />
          ))}
          {renderSection('agents', <Bot size={16} />, 'Agents', sections.agents, (s) => (
            <AgentResults section={s} />
          ))}
        </div>
      )}
    </div>
  );
}
