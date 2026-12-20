import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  ChevronRight,
  Cpu,
  Database,
  FileText,
  Gauge,
  GitBranch,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Server,
  ShieldAlert,
  Wrench,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PmMilestoneDetail, PmProjectSummary } from '../../../lib/pm-api';
import { PM_STATUS_META } from '@/components/pm/PmPrimitives';
import { projectPeople, type PersonProfile } from '@/components/pm/person-utils';
import BrandLogo from '@/components/shared/BrandLogo';
import { cn } from '@/lib/utils';

export interface VisualTreeNode {
  id: string;
  kind: 'root' | 'workstream' | 'project' | 'slot';
  label: string;
  subtitle?: string;
  workstreamSlug?: string;
  accentColor: string;
  project?: PmProjectSummary;
  owners?: PersonProfile[];
  children: VisualTreeNode[];
  matchesPerson: boolean;
  directMatch: boolean;
}

interface PositionedNode {
  node: VisualTreeNode;
  x: number;
  y: number;
  width: number;
  height: number;
  depth: number;
}

interface TreeEdge {
  id: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
  highlighted: boolean;
  dimmed: boolean;
  isSlot: boolean;
}

// 蓝色系主线色：天蓝 / 品牌蓝 / 宝蓝 / 靛蓝 + 中性 Slate
const WORKSTREAM_COLORS: Record<string, string> = {
  data: '#38bdf8',
  vlm: '#1d9bf0',
  model: '#1d9bf0',
  wbc: '#3b82f6',
  system0: '#3b82f6',
  hardware: '#6366f1',
  infra: '#64748b',
  benchmark: '#0ea5e9',
  other: '#8b98a5',
};

const WORKSTREAM_ICONS: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  data: Database,
  vlm: Cpu,
  model: Cpu,
  wbc: Bot,
  system0: Bot,
  hardware: Wrench,
  infra: Server,
  benchmark: Gauge,
};

const NODE_WIDTH_BY_KIND = {
  root: 216,
  workstream: 168,
  project: 368,
  slot: 248,
};

const NODE_HEIGHT_BY_KIND = {
  root: 102,
  workstream: 46,
  project: 102,
  slot: 44,
};

const COL_GAP = 64;
const ROW_GAP = 8;
const PAD_X = 24;
const PAD_Y = 14;

function buildVisualTree(
  milestone: PmMilestoneDetail | null,
  allActiveProjects: PmProjectSummary[],
  selectedPersonKey: string | null,
  expandedSlugs: Set<string>,
  expandAllSubprojects: boolean,
): VisualTreeNode {
  const bySlug = new Map(allActiveProjects.map((p) => [p.slug, p]));
  const childrenByParent = new Map<string, PmProjectSummary[]>();
  for (const p of allActiveProjects) {
    if (p.parentSlug && bySlug.has(p.parentSlug)) {
      const list = childrenByParent.get(p.parentSlug) ?? [];
      list.push(p);
      childrenByParent.set(p.parentSlug, list);
    }
  }

  const placedSlugs = new Set<string>();

  const buildProjectNode = (
    proj: PmProjectSummary,
    accentColor: string,
    depth: number,
  ): VisualTreeNode => {
    placedSlugs.add(proj.slug);
    const owners = projectPeople(proj);
    const directMatch = selectedPersonKey ? owners.some((o) => o.key === selectedPersonKey) : true;
    const rawChildren = (childrenByParent.get(proj.slug) ?? []).filter((c) => !placedSlugs.has(c.slug));

    const descendantMatches = (slug: string, visited = new Set<string>()): boolean => {
      if (!selectedPersonKey || visited.has(slug)) return false;
      visited.add(slug);
      for (const ch of childrenByParent.get(slug) ?? []) {
        if (projectPeople(ch).some((o) => o.key === selectedPersonKey)) return true;
        if (descendantMatches(ch.slug, visited)) return true;
      }
      return false;
    };

    const shouldExpand =
      depth < 3 &&
      (expandAllSubprojects ||
        expandedSlugs.has(proj.slug) ||
        (selectedPersonKey !== null && descendantMatches(proj.slug)));

    const childNodes = shouldExpand
      ? rawChildren.map((ch) => buildProjectNode(ch, accentColor, depth + 1))
      : [];

    const markSubtreePlaced = (slug: string) => {
      for (const ch of childrenByParent.get(slug) ?? []) {
        if (placedSlugs.has(ch.slug)) continue;
        placedSlugs.add(ch.slug);
        markSubtreePlaced(ch.slug);
      }
    };
    if (!shouldExpand) markSubtreePlaced(proj.slug);

    const anyChildMatches = childNodes.some((c) => c.matchesPerson) || (!shouldExpand && descendantMatches(proj.slug));
    const matchesPerson = selectedPersonKey ? directMatch || anyChildMatches : true;

    return {
      id: `proj:${proj.slug}`,
      kind: 'project',
      label: proj.name,
      subtitle: proj.latestProgress || proj.description || proj.statusText || proj.goal || undefined,
      accentColor,
      project: proj,
      owners,
      children: childNodes,
      matchesPerson,
      directMatch,
    };
  };

  const workstreamNodes: VisualTreeNode[] = [];

  if (milestone && milestone.workstreams.length > 0) {
    for (const ws of milestone.workstreams) {
      const wsKey = ws.slug.toLowerCase();
      const color = WORKSTREAM_COLORS[wsKey] ?? WORKSTREAM_COLORS.other;
      const projNodes = ws.projects
        .map((p) => bySlug.get(p.slug) ?? p)
        .filter((p) => p.status !== 'archived' && p.status !== 'killed' && !placedSlugs.has(p.slug))
        .map((p) => buildProjectNode(p, color, 1));

      const children: VisualTreeNode[] =
        projNodes.length > 0
          ? projNodes
          : [
              {
                id: `slot:${ws.id}`,
                kind: 'slot',
                label: `接入 ${ws.name} 核心项目`,
                subtitle: `--workstream ${ws.slug}`,
                workstreamSlug: ws.slug,
                accentColor: color,
                children: [],
                matchesPerson: !selectedPersonKey,
                directMatch: false,
              },
            ];

      const matchesPerson = selectedPersonKey ? projNodes.some((n) => n.matchesPerson) : true;
      workstreamNodes.push({
        id: `ws:${ws.id}`,
        kind: 'workstream',
        label: ws.name,
        subtitle: projNodes.length > 0 ? `${projNodes.length} 个项目` : '待接入',
        workstreamSlug: wsKey,
        accentColor: color,
        children,
        matchesPerson,
        directMatch: false,
      });
    }
  }

  const remaining = allActiveProjects.filter(
    (p) => !placedSlugs.has(p.slug) && (!p.parentSlug || !bySlug.has(p.parentSlug)),
  );
  if (remaining.length > 0) {
    const color = WORKSTREAM_COLORS.other;
    const otherNodes = remaining.map((p) => buildProjectNode(p, color, 1));
    const matchesPerson = selectedPersonKey ? otherNodes.some((n) => n.matchesPerson) : true;
    workstreamNodes.push({
      id: 'ws:other',
      kind: 'workstream',
      label: '其他项目',
      subtitle: `${otherNodes.length} 个项目`,
      workstreamSlug: 'other',
      accentColor: color,
      children: otherNodes,
      matchesPerson,
      directMatch: false,
    });
  }

  return {
    id: `root:${milestone?.slug ?? 'xvi'}`,
    kind: 'root',
    label: milestone?.name ?? 'XVI Robotics',
    subtitle: `${allActiveProjects.length} 个活跃项目`,
    accentColor: '#1d9bf0',
    children: workstreamNodes,
    matchesPerson: true,
    directMatch: false,
  };
}

function layoutTree(root: VisualTreeNode, selectedPersonKey: string | null) {
  const positions: PositionedNode[] = [];
  const edges: TreeEdge[] = [];

  const colX = (depth: number): number => {
    if (depth === 0) return PAD_X;
    if (depth === 1) return PAD_X + NODE_WIDTH_BY_KIND.root + COL_GAP;
    return (
      PAD_X +
      NODE_WIDTH_BY_KIND.root +
      COL_GAP +
      NODE_WIDTH_BY_KIND.workstream +
      COL_GAP +
      (depth - 2) * (NODE_WIDTH_BY_KIND.project + COL_GAP)
    );
  };

  const subtreeHeight = (node: VisualTreeNode): number => {
    const selfH = NODE_HEIGHT_BY_KIND[node.kind];
    if (node.children.length === 0) return selfH;
    const childrenH =
      node.children.reduce((sum, ch) => sum + subtreeHeight(ch), 0) +
      Math.max(0, node.children.length - 1) * ROW_GAP;
    return Math.max(selfH, childrenH);
  };

  let maxRight = 0;
  let maxBottom = 0;

  const place = (node: VisualTreeNode, depth: number, topY: number): PositionedNode => {
    const width = NODE_WIDTH_BY_KIND[node.kind];
    const height = NODE_HEIGHT_BY_KIND[node.kind];
    const x = colX(depth);

    let y = topY;
    const childPlaced: PositionedNode[] = [];

    if (node.children.length > 0) {
      const totalChildrenH =
        node.children.reduce((sum, ch) => sum + subtreeHeight(ch), 0) +
        Math.max(0, node.children.length - 1) * ROW_GAP;
      let cursorY = topY;
      if (height > totalChildrenH) {
        cursorY = topY + (height - totalChildrenH) / 2;
      }
      for (const ch of node.children) {
        const chH = subtreeHeight(ch);
        const placed = place(ch, depth + 1, cursorY);
        childPlaced.push(placed);
        cursorY += chH + ROW_GAP;
      }
      const firstCenter = childPlaced[0].y + childPlaced[0].height / 2;
      const lastCenter = childPlaced[childPlaced.length - 1].y + childPlaced[childPlaced.length - 1].height / 2;
      y = (firstCenter + lastCenter) / 2 - height / 2;
    }

    const me: PositionedNode = { node, x, y, width, height, depth };
    positions.push(me);
    maxRight = Math.max(maxRight, x + width);
    maxBottom = Math.max(maxBottom, y + height);

    for (const ch of childPlaced) {
      const highlighted = Boolean(selectedPersonKey && ch.node.matchesPerson);
      const dimmed = Boolean(selectedPersonKey && !ch.node.matchesPerson);
      edges.push({
        id: `${node.id}->${ch.node.id}`,
        fromX: x + width,
        fromY: y + height / 2,
        toX: ch.x,
        toY: ch.y + ch.height / 2,
        color: ch.node.accentColor,
        highlighted,
        dimmed,
        isSlot: ch.node.kind === 'slot',
      });
    }

    return me;
  };

  place(root, 0, PAD_Y);

  return {
    positions,
    edges,
    canvasWidth: maxRight + PAD_X + 28,
    canvasHeight: maxBottom + PAD_Y + 28,
  };
}

export default function ProjectTreeGraph({
  milestone,
  projects,
  selectedPersonKey,
  selectedProjectSlug,
  onSelectPerson,
  onSelectProject,
  onRequestRegister,
}: {
  milestone: PmMilestoneDetail | null;
  projects: PmProjectSummary[];
  selectedPersonKey: string | null;
  selectedProjectSlug: string | null;
  onSelectPerson: (personKey: string | null) => void;
  onSelectProject: (slug: string) => void;
  onRequestRegister?: (workstreamSlug?: string) => void;
}) {
  const [expandedSlugs, setExpandedSlugs] = useState<Set<string>>(() => new Set());
  const [expandAll, setExpandAll] = useState(false);
  const [zoom, setZoom] = useState(0.95);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragState = useRef<{ active: boolean; startX: number; startY: number; scrollLeft: number; scrollTop: number }>({
    active: false,
    startX: 0,
    startY: 0,
    scrollLeft: 0,
    scrollTop: 0,
  });
  const [isPanning, setIsPanning] = useState(false);

  const subprojectCountBySlug = useMemo(() => {
    const counts = new Map<string, number>();
    const activeSet = new Set(projects.map((p) => p.slug));
    for (const p of projects) {
      if (p.parentSlug && activeSet.has(p.parentSlug)) {
        counts.set(p.parentSlug, (counts.get(p.parentSlug) ?? 0) + 1);
      }
    }
    return counts;
  }, [projects]);

  const treeRoot = useMemo(
    () => buildVisualTree(milestone, projects, selectedPersonKey, expandedSlugs, expandAll),
    [expandAll, expandedSlugs, milestone, projects, selectedPersonKey],
  );

  const { positions, edges, canvasWidth, canvasHeight } = useMemo(
    () => layoutTree(treeRoot, selectedPersonKey),
    [selectedPersonKey, treeRoot],
  );

  const toggleExpandProject = (slug: string) => {
    setExpandedSlugs((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a, [role="button"]')) return;
    const vp = viewportRef.current;
    if (!vp) return;
    dragState.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: vp.scrollLeft,
      scrollTop: vp.scrollTop,
    };
    setIsPanning(true);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragState.current.active) return;
    const vp = viewportRef.current;
    if (!vp) return;
    vp.scrollLeft = dragState.current.scrollLeft - (e.clientX - dragState.current.startX);
    vp.scrollTop = dragState.current.scrollTop - (e.clientY - dragState.current.startY);
  };

  const endPan = () => {
    if (!dragState.current.active) return;
    dragState.current.active = false;
    setIsPanning(false);
  };

  const computeFitZoom = (vp: HTMLDivElement): number => {
    const fitW = (vp.clientWidth - 24) / Math.max(1, canvasWidth);
    const fitH = (vp.clientHeight - 20) / Math.max(1, canvasHeight);
    const raw = Math.min(fitW, fitH);
    if (raw >= 0.94 && raw <= 1.04) return 1.0;
    return Math.max(0.65, Math.min(1.0, Math.floor(raw * 100) / 100));
  };

  const handleFitView = () => {
    const vp = viewportRef.current;
    if (!vp || canvasWidth <= 0) {
      setZoom(0.9);
      return;
    }
    setZoom(computeFitZoom(vp));
    vp.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  };

  // Auto-fit both width & height once viewport mounts on desktop
  const didAutoFit = useRef(false);
  useEffect(() => {
    if (didAutoFit.current || canvasWidth <= 0 || canvasHeight <= 0) return;
    const vp = viewportRef.current;
    if (!vp || vp.clientWidth <= 0 || vp.clientHeight <= 0) return;
    didAutoFit.current = true;
    setZoom(computeFitZoom(vp));
  }, [canvasHeight, canvasWidth]);

  return (
    <div className="xvi-panel flex flex-col overflow-hidden">
      {/* Mobile Vertical Workstream List (<md) */}
      <div className="divide-y divide-[var(--border-subtle)] md:hidden">
        <div className="flex items-center justify-between bg-[var(--bg-0)] px-4 py-3">
          <div className="text-[13px] font-semibold text-1">{treeRoot.label}</div>
          <div className="text-[12px] tabular-nums text-3">{treeRoot.subtitle}</div>
        </div>
        {treeRoot.children.map((ws) => {
          const WsIcon = (ws.workstreamSlug && WORKSTREAM_ICONS[ws.workstreamSlug]) || Server;
          const visibleChildren = selectedPersonKey
            ? ws.children.filter((c) => c.matchesPerson)
            : ws.children;
          if (selectedPersonKey && visibleChildren.length === 0) return null;
          return (
            <div key={ws.id} className="p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="flex h-6 w-6 items-center justify-center rounded-md"
                    style={{ background: `${ws.accentColor}18`, color: ws.accentColor }}
                  >
                    <WsIcon size={13} />
                  </span>
                  <span className="text-[13.5px] font-semibold text-1">{ws.label}</span>
                </div>
                <span className="text-[11.5px] tabular-nums text-3">{ws.subtitle}</span>
              </div>
              <div className="space-y-2">
                {visibleChildren.map((ch) => {
                  if (ch.kind === 'slot') {
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => onRequestRegister?.(ch.workstreamSlug)}
                        className="flex w-full items-center gap-2 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg-1)] px-3 py-2.5 text-left text-[12.5px] text-2 transition-colors hover:border-[var(--accent)] hover:text-1"
                      >
                        <Plus size={13} className="shrink-0 text-[var(--accent-ink)]" />
                        <span>{ch.label}</span>
                      </button>
                    );
                  }
                  const p = ch.project;
                  if (!p) return null;
                  const statusColor = PM_STATUS_META[p.status]?.dot ?? 'bg-3';
                  const active = selectedProjectSlug === p.slug;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => onSelectProject(p.slug)}
                      className={cn(
                        'flex w-full flex-col gap-1.5 rounded-lg border p-3 text-left transition-colors',
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-0)] hover:border-[var(--border-strong)]',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className={cn('h-2 w-2 shrink-0 rounded-full', statusColor)} />
                          <span className="truncate text-[13.5px] font-semibold text-1">{p.name}</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {p.openBlockersCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--danger-soft)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-danger">
                              <ShieldAlert size={10} /> {p.openBlockersCount}
                            </span>
                          )}
                          <ChevronRight size={14} className="text-3" />
                        </div>
                      </div>
                      {ch.subtitle && (
                        <p className="line-clamp-2 text-[12px] leading-snug text-2">{ch.subtitle}</p>
                      )}
                      <div className="flex items-center justify-between gap-2 text-[11.5px] text-3">
                        <span className="truncate">
                          {ch.owners && ch.owners.length > 0
                            ? ch.owners.map((o) => o.name).join(' / ')
                            : '未分配'}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1.5">
                          {p.gitlabUrl && <GitBranch size={11} className="text-2" />}
                          {p.dataPath && <Database size={11} className="text-2" />}
                          {p.docPath && <FileText size={11} className="text-2" />}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop Toolbar (md+) */}
      <div className="hidden flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-0)] px-4 py-2.5 md:flex">
        <div className="flex items-center gap-3">
          <span className="vis-label text-1">项目依赖与归属视图</span>
          <span className="hidden items-center gap-3.5 pl-2 text-[11.5px] text-3 sm:inline-flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-ok" /> 推进中
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-warn" /> 风险
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-danger" /> 受阻
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {projects.length > 0 && (
            <button
              type="button"
              onClick={() => setExpandAll((v) => !v)}
              className="xvi-btn-ghost h-7 px-2.5 text-[11.5px]"
            >
              {expandAll ? <Minimize2 size={11} /> : <Maximize2 size={11} />}
              {expandAll ? '收起子项' : '展开子项'}
            </button>
          )}
          <div className="flex items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-0)]">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.7, Math.round((z - 0.1) * 100) / 100))}
              aria-label="缩小"
              className="flex h-8 w-8 items-center justify-center text-3 transition-colors hover:text-1"
            >
              <ZoomOut size={13} />
            </button>
            <button
              type="button"
              onClick={handleFitView}
              className="px-2 text-[12px] tabular-nums text-2 transition-colors hover:text-1"
              title="自适应画布"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.2, Math.round((z + 0.1) * 100) / 100))}
              aria-label="放大"
              className="flex h-8 w-8 items-center justify-center text-3 transition-colors hover:text-1"
            >
              <ZoomIn size={13} />
            </button>
            <button
              type="button"
              onClick={handleFitView}
              aria-label="重置视图"
              title="重置并适应视口"
              className="flex h-8 w-8 items-center justify-center border-l border-[var(--border-subtle)] text-3 transition-colors hover:text-1"
            >
              <RotateCcw size={12} />
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Tree Viewport (md+) */}
      <div
        ref={viewportRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={endPan}
        onMouseLeave={endPan}
        className={cn(
          'relative hidden overflow-auto bg-[var(--bg-1)] select-none md:block',
          isPanning ? 'cursor-grabbing' : 'cursor-grab',
        )}
        style={{
          minHeight: 460,
          height: 'calc(100dvh - 260px)',
          maxHeight: 780,
          backgroundImage: 'radial-gradient(circle, var(--border-subtle) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      >
        <div
          className="mx-auto"
          style={{
            width: Math.ceil(canvasWidth * zoom),
            height: Math.ceil(canvasHeight * zoom),
            position: 'relative',
          }}
        >
          <div
            style={{
              width: canvasWidth,
              height: canvasHeight,
              transform: `scale(${zoom})`,
              transformOrigin: 'top left',
              position: 'relative',
            }}
          >
            {/* Clean Bézier Connectors */}
            <svg
              width={canvasWidth}
              height={canvasHeight}
              className="pointer-events-none absolute inset-0"
              aria-hidden
            >
              {edges.map((e) => {
                const mx = e.fromX + (e.toX - e.fromX) * 0.54;
                const d = `M ${e.fromX} ${e.fromY} C ${mx} ${e.fromY}, ${mx} ${e.toY}, ${e.toX} ${e.toY}`;
                return (
                  <g key={e.id}>
                    <path
                      d={d}
                      fill="none"
                      stroke={e.highlighted ? e.color : 'var(--border-strong)'}
                      strokeWidth={e.highlighted ? 2.2 : e.isSlot ? 1.2 : 1.5}
                      strokeDasharray={e.isSlot ? '4 4' : undefined}
                      opacity={e.dimmed ? 0.2 : e.highlighted ? 0.95 : e.isSlot ? 0.72 : 0.88}
                    />
                    <circle
                      cx={e.toX}
                      cy={e.toY}
                      r={e.highlighted ? 2.5 : 2}
                      fill={e.color}
                      opacity={e.dimmed ? 0.18 : e.isSlot ? 0.5 : 0.85}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Tree Nodes */}
            {positions.map(({ node, x, y, width, height }) => {
              const dimmed = Boolean(selectedPersonKey && !node.matchesPerson);

              if (node.kind === 'root') {
                return (
                  <div
                    key={node.id}
                    className="absolute flex flex-col justify-between overflow-hidden rounded-2xl border border-[rgba(29,155,240,0.22)] p-4 text-white shadow-sm"
                    style={{ left: x, top: y, width, height, background: 'linear-gradient(135deg, #1d9bf0 0%, #1778d4 65%, #374fc7 100%)' }}
                  >
                    <div className="flex items-center justify-between">
                      <BrandLogo variant="wordmark" decorative className="h-[11px] w-[92px] text-white" />
                      <span className="rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {milestone?.timeframe || 'Milestone'}
                      </span>
                    </div>
                    <div>
                      <div className="truncate text-[16px] font-bold tracking-tight text-white">
                        {node.label}
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11.5px] tabular-nums text-white/80">
                        <span>{node.subtitle}</span>
                        <span>{milestone?.workstreams.length ?? 0} 条主线</span>
                      </div>
                    </div>
                  </div>
                );
              }

              if (node.kind === 'workstream') {
                const WsIcon = WORKSTREAM_ICONS[node.workstreamSlug ?? ''] ?? Database;
                return (
                  <div
                    key={node.id}
                    style={{
                      left: x,
                      top: y,
                      width,
                      height,
                      borderLeftColor: node.accentColor,
                    }}
                    className={cn(
                      'xvi-panel absolute flex items-center gap-2.5 border-l-[3px] px-3 transition-opacity duration-150',
                      dimmed && 'opacity-25',
                    )}
                  >
                    <span
                      style={{ color: node.accentColor, backgroundColor: `${node.accentColor}14` }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded"
                    >
                      <WsIcon size={14} />
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-[13.5px] font-semibold text-1">{node.label}</div>
                      <div className="mt-0.5 text-[11px] text-3">{node.subtitle}</div>
                    </div>
                  </div>
                );
              }

              if (node.kind === 'slot') {
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => onRequestRegister?.(node.workstreamSlug)}
                    style={{ left: x, top: y, width, height }}
                    className="group absolute flex items-center justify-between gap-2 rounded-md border border-dashed border-[var(--border-strong)] bg-[var(--bg-0)]/75 px-3.5 text-left transition-colors hover:border-[var(--accent-2)] hover:bg-[var(--bg-elev)]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-2 transition-colors group-hover:text-1">
                        <Plus size={12} className="shrink-0 text-3 group-hover:text-1" />
                        <span className="truncate">{node.label}</span>
                      </div>
                      {node.subtitle && (
                        <div className="mt-0.5 truncate font-mono text-[11px] text-3">{node.subtitle}</div>
                      )}
                    </div>
                    <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-ink)]">
                      添加
                    </span>
                  </button>
                );
              }

              // Project node
              const proj = node.project!;
              const statusMeta = PM_STATUS_META[proj.status] ?? PM_STATUS_META.unknown;
              const isSelected = selectedProjectSlug === proj.slug;
              const subCount = subprojectCountBySlug.get(proj.slug) ?? 0;
              const isExpanded = expandAll || expandedSlugs.has(proj.slug) || node.children.length > 0;

              return (
                <div
                  key={node.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelectProject(proj.slug)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectProject(proj.slug);
                    }
                  }}
                  style={{ left: x, top: y, width, height }}
                  className={cn(
                    'xvi-panel group absolute flex cursor-pointer flex-col justify-between px-3.5 py-2.5 text-left transition-all duration-150',
                    isSelected
                      ? 'border-[var(--accent)] ring-4 ring-[rgba(29,155,240,0.14)]'
                      : selectedPersonKey && node.directMatch
                        ? 'border-[var(--accent)]'
                        : 'hover:border-[var(--border-strong)] hover:shadow-[var(--glow-md)]',
                    dimmed && 'opacity-25 hover:opacity-80',
                  )}
                >
                  {/* Top row: status dot + title + 3-path pills */}
                  <div className="flex items-start gap-2">
                    <span className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', statusMeta.dot)} title={statusMeta.label} />
                    <span title={proj.name} className="min-w-0 flex-1 line-clamp-2 text-[13px] font-semibold leading-snug text-1">
                      {proj.name}
                    </span>
                    {proj.openBlockersCount > 0 && (
                      <span
                        title={`${proj.openBlockersCount} 个未解决瓶颈`}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--danger-soft)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-danger"
                      >
                        <ShieldAlert size={9} />
                        {proj.openBlockersCount}
                      </span>
                    )}
                    <span className="flex shrink-0 items-center gap-1" title="3 核心路径：GitLab / Data / Doc">
                      <span
                        className={cn(
                          'flex h-4 w-4 items-center justify-center rounded border',
                          proj.gitlabUrl
                            ? 'border-[var(--border-subtle)] bg-[var(--bg-2)] text-1'
                            : 'border-transparent bg-transparent text-3/35',
                        )}
                      >
                        <GitBranch size={9} />
                      </span>
                      <span
                        className={cn(
                          'flex h-4 w-4 items-center justify-center rounded border',
                          proj.dataPath
                            ? 'border-[var(--border-subtle)] bg-[var(--bg-2)] text-1'
                            : 'border-transparent bg-transparent text-3/35',
                        )}
                      >
                        <Database size={9} />
                      </span>
                      <span
                        className={cn(
                          'flex h-4 w-4 items-center justify-center rounded border',
                          proj.docPath
                            ? 'border-[var(--border-subtle)] bg-[var(--bg-2)] text-1'
                            : 'border-transparent bg-transparent text-3/35',
                        )}
                      >
                        <FileText size={9} />
                      </span>
                    </span>
                  </div>

                  {/* Middle row: latest progress / intro */}
                  <div className="truncate text-[12px] text-2">
                    {proj.latestProgress || proj.description || proj.statusText || proj.slug}
                  </div>

                  {/* Bottom row: clickable owner avatar chips + subproject expand toggle */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 overflow-hidden">
                      {(node.owners ?? []).slice(0, 3).map((owner) => {
                        const activeOwner = selectedPersonKey === owner.key;
                        return (
                          <button
                            key={owner.key}
                            type="button"
                            title={`点击聚焦 ${owner.name} 的核心项目`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectPerson(activeOwner ? null : owner.key);
                            }}
                            className={cn(
                              'inline-flex h-5 items-center gap-1 rounded-full border pl-0.5 pr-1.5 text-[11px] transition-colors',
                              activeOwner
                                ? 'border-[var(--border-strong)] bg-[var(--bg-2)] font-medium text-1'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-1)] text-2 hover:border-[var(--border-strong)] hover:text-1',
                            )}
                          >
                            <span
                              className={cn(
                                'flex h-4 w-4 items-center justify-center rounded-full text-[11px] font-semibold',
                                owner.colorBg,
                                owner.colorText,
                              )}
                            >
                              {owner.initials.slice(0, 1)}
                            </span>
                            <span className="max-w-[120px] truncate">{owner.name}</span>
                          </button>
                        );
                      })}
                      {(node.owners?.length ?? 0) === 0 && (
                        <span className="text-[11px] text-3">未分配</span>
                      )}
                    </div>

                    {subCount > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleExpandProject(proj.slug);
                        }}
                        title={isExpanded ? '收起子项目' : `展开 ${subCount} 个子项目`}
                        className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] px-1.5 py-0.5 text-[11px] tabular-nums text-2 hover:border-[var(--border-strong)] hover:text-1"
                      >
                        <span>+{subCount}</span>
                        <ChevronRight size={10} className={cn('transition-transform', isExpanded && 'rotate-90')} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
