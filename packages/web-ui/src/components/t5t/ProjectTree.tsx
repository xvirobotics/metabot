import { Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { ProjectStatus, ProjectTreeNode, ProjectTreeRollup } from '../../lib/api';
import { Button, IconButton, Tooltip } from '../../ui';
import { matchesFilter, type BoardFilter } from './board-utils';
import { StatusPill } from './StatusPill';
import styles from './ProjectTree.module.css';

/* Horizontal hierarchy view: one card per project, children laid out to the
   right of their parent. The canvas scrolls horizontally (scroll or
   shift+wheel) and is keyboard-focusable; branches expand/collapse
   individually or all at once. */

function visibleRollup(node: ProjectTreeNode, children: ProjectTreeNode[]): ProjectTreeRollup {
  const ownOpenBottlenecks = Math.max(
    0,
    node.rollup.openBottleneckCount
      - node.children.reduce((sum, child) => sum + child.rollup.openBottleneckCount, 0),
  );
  const ownStale = Math.max(
    0,
    node.rollup.staleCount - node.children.reduce((sum, child) => sum + child.rollup.staleCount, 0),
  );
  const statusCounts: Record<ProjectStatus, number> = {
    green: 0,
    yellow: 0,
    red: 0,
    unknown: 0,
    killed: 0,
    archived: 0,
  };
  statusCounts[node.project.status] = 1;
  for (const child of children) {
    for (const status of Object.keys(statusCounts) as ProjectStatus[]) {
      statusCounts[status] += (child.rollup.statusCounts[status] ?? 0);
    }
  }
  const latestPush =
    [node.project.lastPush, ...children.map((child) => child.rollup.latestPush)]
      .filter((value): value is string => Boolean(value))
      .sort((a, b) => b.localeCompare(a))[0] ?? null;
  return {
    projectCount: 1 + children.reduce((sum, child) => sum + child.rollup.projectCount, 0),
    childCount: children.length,
    statusCounts,
    staleCount: ownStale + children.reduce((sum, child) => sum + child.rollup.staleCount, 0),
    openBottleneckCount:
      ownOpenBottlenecks + children.reduce((sum, child) => sum + child.rollup.openBottleneckCount, 0),
    latestPush,
  };
}

/**
 * Apply the board filter to the hierarchy. Merged aliases (`[merged] …`) are
 * navigation noise and always drop out, promoting any surviving descendants
 * so a malformed/legacy merged parent cannot hide active projects. A node
 * survives when it matches itself or keeps a matching descendant.
 */
export function filterProjectTree(nodes: ProjectTreeNode[], filter: BoardFilter): ProjectTreeNode[] {
  return nodes.flatMap((node) => {
    const children = filterProjectTree(node.children, filter);
    if (/^\s*\[merged\]/i.test(node.project.name || node.name || '')) {
      return children;
    }
    if (matchesFilter(node.project, filter) || children.length > 0) {
      return [{ ...node, children, rollup: visibleRollup(node, children) }];
    }
    return [];
  });
}

/** Roots without children and without a parent add no hierarchy value —
    they already appear in the flat / by-owner views. */
export function onlyLinkedTree(nodes: ProjectTreeNode[]): ProjectTreeNode[] {
  return nodes.flatMap((node) => {
    const children = onlyLinkedTree(node.children);
    if (node.depth > 0 || children.length > 0) {
      return [{ ...node, children }];
    }
    return [];
  });
}

function ProjectTreeNodeCard({
  node,
  isRoot,
  expanded,
  onToggle,
}: {
  node: ProjectTreeNode;
  isRoot: boolean;
  expanded: boolean;
  onToggle: (slug: string) => void;
}) {
  const p = node.project;
  const hasChildren = node.children.length > 0;
  return (
    <div className={styles.card} data-status={p.status} data-root={isRoot ? '' : undefined}>
      <Link
        to={`/t5t/${encodeURIComponent(p.slug)}`}
        className={styles.cardLink}
        title={p.goal || p.name || p.slug}
      >
        <span className={styles.cardHead}>
          {isRoot ? <span className="ds-eyebrow">root</span> : null}
          <StatusPill status={p.status} />
        </span>
        <span className={styles.name}>{p.name || p.slug}</span>
        <span className={styles.owner} data-none={p.leaderEmail ? undefined : ''}>
          {p.leaderEmail || 'unassigned'}
        </span>
        <span className={styles.stats}>
          <span>{node.rollup.projectCount} projects</span>
          {node.rollup.openBottleneckCount > 0 ? (
            <span className={styles.alert}>{node.rollup.openBottleneckCount} blocked</span>
          ) : null}
          {node.rollup.staleCount > 0 ? <span>{node.rollup.staleCount} stale</span> : null}
        </span>
      </Link>
      {hasChildren ? (
        <button
          type="button"
          className={styles.toggle}
          aria-label={`${expanded ? 'Collapse' : 'Expand'} ${p.name || p.slug}`}
          aria-expanded={expanded}
          onClick={() => onToggle(node.slug)}
        >
          <span aria-hidden>{expanded ? '−' : '+'}</span>
          {node.children.length}
        </button>
      ) : null}
    </div>
  );
}

function ProjectTreeBranch({
  node,
  expanded,
  onToggle,
  isRoot = false,
}: {
  node: ProjectTreeNode;
  expanded: Set<string>;
  onToggle: (slug: string) => void;
  isRoot?: boolean;
}) {
  const isExpanded = expanded.has(node.slug);
  const showsChildren = node.children.length > 0 && isExpanded;
  return (
    <div className={styles.branch} data-open={showsChildren ? '' : undefined} role="listitem">
      <ProjectTreeNodeCard node={node} isRoot={isRoot} expanded={isExpanded} onToggle={onToggle} />
      {showsChildren ? (
        <div className={styles.branches} role="list">
          {node.children.map((child) => (
            <ProjectTreeBranch key={child.slug} node={child} expanded={expanded} onToggle={onToggle} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function ProjectTree({ nodes }: { nodes: ProjectTreeNode[] }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const branchSlugs = useMemo(() => {
    const slugs: string[] = [];
    const visit = (items: ProjectTreeNode[]) => {
      for (const item of items) {
        if (item.children.length > 0) slugs.push(item.slug);
        visit(item.children);
      }
    };
    visit(nodes);
    return slugs;
  }, [nodes]);
  // First paint: roots expanded, deeper branches collapsed.
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(nodes.filter((node) => node.children.length > 0).map((node) => node.slug)),
  );
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(document.fullscreenElement === panelRef.current);
    setFullscreenAvailable(Boolean(document.fullscreenEnabled && panelRef.current?.requestFullscreen));
    syncFullscreen();
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  if (nodes.length === 0) return null;

  const totalProjects = nodes.reduce((sum, node) => sum + node.rollup.projectCount, 0);
  const openBottlenecks = nodes.reduce((sum, node) => sum + node.rollup.openBottleneckCount, 0);
  const toggle = (slug: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };
  const toggleFullscreen = async () => {
    const panel = panelRef.current;
    if (!panel || !fullscreenAvailable) return;
    try {
      if (document.fullscreenElement === panel) {
        await document.exitFullscreen();
      } else {
        await panel.requestFullscreen();
      }
    } catch {
      // A denial can be transient (e.g. the browser lost user activation).
      // Keep the control available so the user can retry.
    }
  };

  return (
    <div className={styles.panel} ref={panelRef}>
      <div className={styles.summary}>
        <span>
          <strong>{totalProjects}</strong> linked projects
        </span>
        <span>
          <strong>{nodes.length}</strong> roots
        </span>
        {openBottlenecks > 0 ? (
          <span className={styles.alert}>
            <strong>{openBottlenecks}</strong> blockers
          </span>
        ) : null}
        <span className={styles.hint}>scroll or shift + wheel to move horizontally</span>
        <span className={styles.actions}>
          <Button variant="ghost" size="sm" onClick={() => setExpanded(new Set(branchSlugs))}>
            Expand all
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setExpanded(new Set())}>
            Collapse all
          </Button>
          <Tooltip
            content={fullscreenAvailable ? 'Toggle full screen' : 'Full screen is not supported by this browser'}
            side="bottom"
            delayDuration={200}
          >
            <IconButton
              aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
              aria-pressed={isFullscreen}
              disabled={!fullscreenAvailable}
              onClick={() => {
                void toggleFullscreen();
              }}
            >
              {isFullscreen ? <Minimize2 size={14} aria-hidden /> : <Maximize2 size={14} aria-hidden />}
            </IconButton>
          </Tooltip>
        </span>
      </div>
      <div className={styles.canvas} role="region" aria-label="T5T project hierarchy" tabIndex={0}>
        <div className={styles.forest} role="list">
          {nodes.map((node) => (
            <ProjectTreeBranch key={node.slug} node={node} expanded={expanded} onToggle={toggle} isRoot />
          ))}
        </div>
      </div>
    </div>
  );
}
