import { Link } from 'react-router';
import type { ProjectSummary } from '../../lib/api';
import { formatRelative } from '../../lib/format';
import { Badge, Button } from '../../ui';
import { bucketByLeader, STATUS_DOT_ORDER, type LeaderGroup } from './board-utils';
import { StatusPill } from './StatusPill';
import styles from './ProjectLists.module.css';

/* The non-tree board views: owner buckets and the flat table. */

function ProjectRow({ p }: { p: ProjectSummary }) {
  return (
    <Link
      to={`/t5t/${encodeURIComponent(p.slug)}`}
      className={styles.row}
      data-status={p.status}
    >
      <span className={styles.rowTitle}>
        {p.name || p.slug}
        {p.goal ? <span className={styles.rowGoal}>{p.goal}</span> : null}
      </span>
      <span className={styles.rowLeader} data-none={p.leaderEmail ? undefined : ''}>
        {p.leaderEmail || 'no owner'}
      </span>
      <StatusPill status={p.status} />
    </Link>
  );
}

function OwnerGroup({ group }: { group: LeaderGroup }) {
  return (
    <section className={styles.group} aria-label={`Projects of ${group.label}`}>
      <div className={styles.groupHead}>
        <span className={styles.groupName} data-none={group.key === '__none__' ? '' : undefined}>
          {group.label}
        </span>
        <span className={styles.groupCounts}>
          {STATUS_DOT_ORDER.map((s) =>
            group.counts[s] > 0 ? (
              <Badge key={s} tone={s === 'green' ? 'success' : s === 'yellow' ? 'warning' : s === 'red' ? 'error' : 'default'} dot>
                {group.counts[s]}
              </Badge>
            ) : null,
          )}
        </span>
        <Badge tone="outline">{group.projects.length}</Badge>
      </div>
      <div className={styles.groupRows}>
        {group.projects.map((p) => (
          <ProjectRow key={p.slug} p={p} />
        ))}
      </div>
    </section>
  );
}

/** by-owner view: projects bucketed by leader, Unassigned last. */
export function OwnerGroups({ projects }: { projects: ProjectSummary[] }) {
  const groups = bucketByLeader(projects);
  return (
    <div className={styles.groups}>
      {groups.map((g) => (
        <OwnerGroup key={g.key} group={g} />
      ))}
    </div>
  );
}

/** flat view: DataTable-style — project / status / owner / last push /
    bottleneck (truncated) / actions. */
export function FlatTable({
  projects,
  onPushEntry,
}: {
  projects: ProjectSummary[];
  onPushEntry: (slug: string) => void;
}) {
  return (
    <div className={styles.tableWrap} role="region" aria-label="All projects" tabIndex={0}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col">Project</th>
            <th scope="col">Status</th>
            <th scope="col">Owner</th>
            <th scope="col">Last push</th>
            <th scope="col">Bottleneck</th>
            <th scope="col">
              <span className={styles.srOnly}>Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {projects.map((p) => (
            <tr key={p.slug} data-status={p.status}>
              <td>
                <Link to={`/t5t/${encodeURIComponent(p.slug)}`} className={styles.cellProject}>
                  {p.name || p.slug}
                </Link>
                <span className={`${styles.cellSlug} ds-mono`}>{p.slug}</span>
              </td>
              <td>
                <StatusPill status={p.status} showUnknown />
              </td>
              <td className={styles.cellOwner}>{p.leaderEmail || '—'}</td>
              <td className={`${styles.cellWhen} ds-mono`}>
                {p.lastPush ? formatRelative(p.lastPush) : 'never'}
              </td>
              <td className={styles.cellBottleneck}>
                <span className={styles.bottleneckText}>
                  {p.bottleneck && !p.bottleneck.cleared ? p.bottleneck.text : '—'}
                </span>
              </td>
              <td className={styles.cellActions}>
                <Button variant="ghost" size="sm" onClick={() => onPushEntry(p.slug)}>
                  Push entry
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
