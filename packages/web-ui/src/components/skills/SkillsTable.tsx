/* ============================================================
   SkillsTable — registry table for /skills (redesign §5.5).
   Presentational: the route owns fetching; this component owns
   text filter, tag filter and column sort (name / usage / recent).
   ============================================================ */

import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { SkillSummary } from '../../lib/api';
import { formatAbsolute, formatRelative } from '../../lib/format';
import { Badge, Button, EmptyState, cn, type BadgeTone } from '../../ui';
import {
  allTags,
  defaultDirection,
  filterSkills,
  sortSkills,
  type SkillSortKey,
  type SortDirection,
} from './skill-utils';
import styles from './SkillsTable.module.css';

const VISIBILITY_TONE: Record<SkillSummary['visibility'], BadgeTone> = {
  published: 'success',
  shared: 'info',
  private: 'outline',
};

interface SortHeaderProps {
  label: string;
  sortKey: SkillSortKey;
  activeKey: SkillSortKey;
  direction: SortDirection;
  onSort: (key: SkillSortKey) => void;
}

function SortHeader({ label, sortKey, activeKey, direction, onSort }: SortHeaderProps) {
  const active = sortKey === activeKey;
  return (
    <th aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        className={cn(styles.thButton, active && styles.thButtonActive)}
        onClick={() => onSort(sortKey)}
        aria-label={`Sort by ${label}`}
      >
        {label}
        {active ? (
          direction === 'asc' ? (
            <ArrowUp size={12} aria-hidden />
          ) : (
            <ArrowDown size={12} aria-hidden />
          )
        ) : (
          <ArrowUpDown size={12} aria-hidden className={styles.thButtonIdleIcon} />
        )}
      </button>
    </th>
  );
}

export function SkillsTable({ skills }: { skills: SkillSummary[] }) {
  const nav = useNavigate();
  const [text, setText] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SkillSortKey>('name');
  const [direction, setDirection] = useState<SortDirection>('asc');

  const tags = useMemo(() => allTags(skills), [skills]);
  const visible = useMemo(
    () => sortSkills(filterSkills(skills, text, tag), sortKey, direction),
    [skills, text, tag, sortKey, direction],
  );
  const filtered = visible.length !== skills.length;

  const onSort = (key: SkillSortKey) => {
    if (key === sortKey) {
      setDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setDirection(defaultDirection(key));
    }
  };

  const clearFilters = () => {
    setText('');
    setTag(null);
  };

  const detailHref = (name: string) => `/skills/${encodeURIComponent(name)}`;

  return (
    <div className={styles.wrap}>
      <div className={styles.toolbar}>
        <label className={styles.filterField}>
          <span className="ds-eyebrow">Filter</span>
          <input
            type="search"
            className={styles.filterInput}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Name or description…"
            spellCheck={false}
          />
        </label>
        {tags.length > 0 ? (
          <div className={styles.tagRow} role="group" aria-label="Filter by tag">
            <button
              type="button"
              className={styles.tagChip}
              aria-pressed={tag === null}
              onClick={() => setTag(null)}
            >
              All
            </button>
            {tags.map((t) => (
              <button
                key={t}
                type="button"
                className={styles.tagChip}
                aria-pressed={tag === t}
                onClick={() => setTag((cur) => (cur === t ? null : t))}
              >
                #{t}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          title="No skills match these filters"
          description={`${skills.length} skill${skills.length === 1 ? '' : 's'} in the registry — none match the current text or tag filter.`}
          action={
            <Button variant="secondary" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <SortHeader label="Name" sortKey="name" activeKey={sortKey} direction={direction} onSort={onSort} />
                <th>Description</th>
                <th>Author</th>
                <th>Owner bot</th>
                <th>Ver</th>
                <th>Visibility</th>
                <SortHeader
                  label="Uses"
                  sortKey="usage"
                  activeKey={sortKey}
                  direction={direction}
                  onSort={onSort}
                />
                <SortHeader
                  label="Last used"
                  sortKey="recent"
                  activeKey={sortKey}
                  direction={direction}
                  onSort={onSort}
                />
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => (
                <tr
                  key={s.id}
                  className={styles.row}
                  onClick={() => nav(detailHref(s.name))}
                >
                  <td className={styles.cellName}>
                    <Link
                      to={detailHref(s.name)}
                      className={styles.nameLink}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {s.name}
                    </Link>
                  </td>
                  <td className={styles.cellDesc} title={s.description || undefined}>
                    {s.description || <span className="ds-muted">—</span>}
                  </td>
                  <td>{s.author || <span className="ds-muted">—</span>}</td>
                  <td className="ds-mono">{s.ownerBotName || <span className="ds-muted">—</span>}</td>
                  <td className={cn('ds-mono', 'tabular-nums')}>v{s.version}</td>
                  <td>
                    <Badge tone={VISIBILITY_TONE[s.visibility]}>{s.visibility}</Badge>
                  </td>
                  {/* TODO(api): usageCount/lastUsedAt are optional on SkillSummary —
                      rendered when the server populates them, '—' otherwise. */}
                  <td className={cn('ds-mono', 'tabular-nums')}>
                    {s.usageCount ?? <span className="ds-muted">—</span>}
                  </td>
                  <td
                    className={cn('ds-mono', styles.cellTime)}
                    title={s.lastUsedAt ? formatAbsolute(s.lastUsedAt) : undefined}
                  >
                    {s.lastUsedAt ? formatRelative(s.lastUsedAt) : <span className="ds-muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {filtered && visible.length > 0 ? (
        <p className={cn('ds-muted', styles.resultNote)}>
          {visible.length} of {skills.length} skills
        </p>
      ) : null}
    </div>
  );
}
