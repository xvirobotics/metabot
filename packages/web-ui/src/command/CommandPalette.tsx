import * as DialogPrimitive from '@radix-ui/react-dialog';
import * as VisuallyHidden from '@radix-ui/react-visually-hidden';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  ArrowRight,
  Bot,
  FilePlus2,
  FileText,
  KanbanSquare,
  LogOut,
  Package,
  PanelLeft,
  Search,
  SunMoon,
} from 'lucide-react';
import {
  api,
  type AgentSummary,
  type ProjectTreeResponse,
  type SearchResult,
  type SkillSearchResult,
} from '../lib/api';
import { resolveRoute, type EntityKind, type EntityRef } from '../lib/entityref';
import { clearApiToken } from '../lib/auth';
import { NAV_ITEMS } from '../layout/nav';
import { toggleTheme } from '../layout/theme';
import { cn, Kbd } from '../ui';
import { listRecent, recordRecent, type RecentEntity } from './recent';
import styles from './CommandPalette.module.css';

/* ============================================================
   CommandPalette — the console's single signature element (§2.4).
   Three data sources, grouped in one list:
     a) Actions   — navigate / toggle theme / toggle sidebar / sign out
     b) Entities  — memory + skills + t5t + agents (api searches,
                    debounced 250ms, same loaders as /search)
     c) Recent    — last 8 entities opened from here (command/recent.ts)
   '>' prefix = action-only mode; empty query = Recent + common actions.
   ============================================================ */

export interface PaletteItem {
  id: string;
  group: string;
  icon: ReactNode;
  label: string;
  /** Right-aligned meta (path / slug / owner) — mono, data-grade. */
  hint?: string;
  /** Optional shortcut hint rendered as Kbd. */
  kbdHint?: string;
  /** Extra match text beyond the label. */
  keywords?: string;
  /** Entity refs are recorded into Recent on select; actions are not. */
  entity?: EntityRef;
  run: () => void;
}

export interface PaletteGroup {
  group: string;
  items: PaletteItem[];
}

const KIND_ICON: Record<EntityKind, ReactNode> = {
  memory: <FileText size={16} aria-hidden />,
  skill: <Package size={16} aria-hidden />,
  t5t: <KanbanSquare size={16} aria-hidden />,
  agent: <Bot size={16} aria-hidden />,
};

export interface PaletteActions {
  navigate: (to: string) => void;
  toggleSidebar: () => void;
}

/** Static action inventory: every nav destination + shell-level toggles. */
export function buildActionItems({ navigate, toggleSidebar }: PaletteActions): PaletteItem[] {
  const navActions: PaletteItem[] = NAV_ITEMS.map((item) => ({
    id: `nav:${item.to}`,
    group: 'Actions',
    icon: <item.icon size={16} aria-hidden />,
    label: `Go to ${item.label}`,
    hint: item.to,
    keywords: `navigate open page ${item.label}`,
    run: () => navigate(item.to),
  }));
  return [
    ...navActions,
    {
      id: 'action:new-doc',
      group: 'Actions',
      icon: <FilePlus2 size={16} aria-hidden />,
      label: 'New document',
      hint: 'memory',
      keywords: 'create write memory doc note compose',
      run: () => navigate('/memory?new=1'),
    },
    {
      id: 'action:theme',
      group: 'Actions',
      icon: <SunMoon size={16} aria-hidden />,
      label: 'Toggle dark / light theme',
      kbdHint: 't',
      keywords: 'appearance mode color',
      run: () => toggleTheme(),
    },
    {
      id: 'action:sidebar',
      group: 'Actions',
      icon: <PanelLeft size={16} aria-hidden />,
      label: 'Toggle sidebar',
      kbdHint: '[',
      keywords: 'collapse expand navigation rail',
      run: () => toggleSidebar(),
    },
    {
      id: 'action:signout',
      group: 'Actions',
      icon: <LogOut size={16} aria-hidden />,
      label: 'Sign out',
      keywords: 'logout session token signout',
      run: () => {
        clearApiToken(true);
      },
    },
  ];
}

function matches(item: PaletteItem, needle: string): boolean {
  const hay = `${item.label} ${item.keywords ?? ''} ${item.hint ?? ''}`.toLowerCase();
  return needle
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}

function recentItem(entry: RecentEntity, navigate: (to: string) => void): PaletteItem {
  return {
    id: `recent:${entry.ref.kind}:${entry.ref.value}`,
    group: 'Recent',
    icon: KIND_ICON[entry.ref.kind],
    label: entry.label,
    hint: entry.ref.kind,
    entity: entry.ref,
    run: () => navigate(resolveRoute(entry.ref)),
  };
}

const GROUP_ORDER = ['Recent', 'Actions', 'Memory', 'Skills', 'T5T', 'Agents'];
const ENTITY_CAP = 5;
const ACTION_CAP = 5;

/**
 * Group + filter the raw sources into render order. Pure — the palette
 * component and the tests both drive this.
 *
 * - '>…'  action-only mode (query after '>')
 * - ''    Recent + the common (navigation) actions
 * - text  filtered actions + the four entity groups
 */
export function buildPaletteGroups(input: {
  query: string;
  actions: PaletteItem[];
  recent: RecentEntity[];
  results: Partial<Record<'memory' | 'skill' | 't5t' | 'agent', PaletteItem[]>>;
  navigate: (to: string) => void;
  /** Deep-link action appended while a free-text query is present. */
  searchEverywhere?: PaletteItem;
}): PaletteGroup[] {
  const { query, actions, recent, results, navigate, searchEverywhere } = input;
  const groups: PaletteGroup[] = [];

  if (query.startsWith('>')) {
    const needle = query.slice(1).trim().toLowerCase();
    const items = needle ? actions.filter((a) => matches(a, needle)) : actions;
    return items.length ? [{ group: 'Actions', items }] : [];
  }

  const needle = query.trim().toLowerCase();
  if (!needle) {
    const recentItems = recent.map((r) => recentItem(r, navigate));
    if (recentItems.length) groups.push({ group: 'Recent', items: recentItems });
    const common = actions.filter((a) => a.id.startsWith('nav:') || a.id === 'action:theme');
    groups.push({ group: 'Actions', items: common });
    return groups;
  }

  const actionItems = actions.filter((a) => matches(a, needle)).slice(0, ACTION_CAP);
  if (searchEverywhere) actionItems.push(searchEverywhere);
  if (actionItems.length) groups.push({ group: 'Actions', items: actionItems });
  const entityGroups: [string, PaletteItem[] | undefined][] = [
    ['Memory', results.memory],
    ['Skills', results.skill],
    ['T5T', results.t5t],
    ['Agents', results.agent],
  ];
  for (const [group, items] of entityGroups) {
    if (items && items.length) groups.push({ group, items });
  }

  groups.sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
  return groups;
}

export function flattenGroups(groups: PaletteGroup[]): PaletteItem[] {
  return groups.flatMap((g) => g.items);
}

// ------------------------------------------------------------------
// data layer

export interface PaletteLoaders {
  searchMemory: (q: string, limit?: number) => Promise<{ results: SearchResult[] }>;
  searchSkills: (q: string) => Promise<{ skills: SkillSearchResult[] }>;
  getT5tTree: () => Promise<ProjectTreeResponse>;
  listAgents: () => Promise<{ agents: AgentSummary[] }>;
}

const defaultLoaders: PaletteLoaders = {
  searchMemory: api.searchMemory,
  searchSkills: api.searchSkills,
  getT5tTree: api.getT5tTree,
  listAgents: api.listAgents,
};

export const PALETTE_DEBOUNCE_MS = 250;

function memoryItems(results: SearchResult[], navigate: (to: string) => void): PaletteItem[] {
  return results.slice(0, ENTITY_CAP).map((doc) => ({
    id: `memory:${doc.id}`,
    group: 'Memory',
    icon: KIND_ICON.memory,
    label: doc.title || doc.path,
    hint: doc.path,
    entity: { kind: 'memory', value: doc.path },
    run: () => navigate(`/memory${doc.path.startsWith('/') ? doc.path : `/${doc.path}`}`),
  }));
}

function skillItems(skills: SkillSearchResult[], navigate: (to: string) => void): PaletteItem[] {
  return skills.slice(0, ENTITY_CAP).map((skill) => ({
    id: `skill:${skill.id}`,
    group: 'Skills',
    icon: KIND_ICON.skill,
    label: skill.name,
    hint: skill.description,
    entity: { kind: 'skill', value: skill.name },
    run: () => navigate(`/skills/${encodeURIComponent(skill.name)}`),
  }));
}

function t5tItems(
  projects: ProjectTreeResponse['projects'],
  needle: string,
  navigate: (to: string) => void,
): PaletteItem[] {
  return projects
    .filter((p) =>
      [p.name, p.slug, p.goal, p.bottleneck?.text].some((v) => v != null && v.toLowerCase().includes(needle)),
    )
    .slice(0, ENTITY_CAP)
    .map((p) => ({
      id: `t5t:${p.slug}`,
      group: 'T5T',
      icon: KIND_ICON.t5t,
      label: p.name,
      hint: p.slug,
      entity: { kind: 't5t', value: p.slug },
      run: () => navigate(`/t5t/${encodeURIComponent(p.slug)}`),
    }));
}

function agentItems(agents: AgentSummary[], needle: string, navigate: (to: string) => void): PaletteItem[] {
  return agents
    .filter((agent) =>
      [agent.botName, agent.host, agent.ownerName].some((v) => v != null && v.toLowerCase().includes(needle)),
    )
    .slice(0, ENTITY_CAP)
    .map((agent) => ({
      id: `agent:${agent.botName}`,
      group: 'Agents',
      icon: KIND_ICON.agent,
      label: agent.botName,
      hint: agent.ownerName ?? agent.host,
      entity: { kind: 'agent', value: agent.botName },
      run: () => navigate(`/chat?agent=${encodeURIComponent(agent.botName)}`),
    }));
}

// ------------------------------------------------------------------
// component

export function CommandPalette({
  open,
  onOpenChange,
  onToggleSidebar,
  loaders = defaultLoaders,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onToggleSidebar: () => void;
  loaders?: PaletteLoaders;
}) {
  const nav = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState<RecentEntity[]>([]);
  const [results, setResults] = useState<Partial<Record<'memory' | 'skill' | 't5t' | 'agent', PaletteItem[]>>>({});
  const [searching, setSearching] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const searchSeq = useRef(0);

  const navigate = useCallback(
    (to: string) => {
      onOpenChange(false);
      nav(to);
    },
    [nav, onOpenChange],
  );

  // Fresh state on every open: query cleared, Recent re-read.
  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    setResults({});
    setSearching(false);
    setRecent(listRecent());
  }, [open]);

  // Debounced four-surface entity search (memory / skills / t5t / agents),
  // same loaders as /search — a slow surface never blocks the rest.
  useEffect(() => {
    if (!open) return;
    const needle = query.trim().toLowerCase();
    if (!needle || query.startsWith('>')) {
      setResults({});
      setSearching(false);
      return;
    }
    setSearching(true);
    const seq = ++searchSeq.current;
    const timer = setTimeout(() => {
      const alive = () => seq === searchSeq.current;
      const navigateNow = navigate;
      void loaders.searchMemory(query.trim(), 20).then(
        ({ results: docs }) => {
          if (alive()) {
            setResults((cur) => ({ ...cur, memory: memoryItems(docs, navigateNow) }));
            setSearching(false);
          }
        },
        () => {
          if (alive()) {
            setResults((cur) => ({ ...cur, memory: [] }));
            setSearching(false);
          }
        },
      );
      void loaders.searchSkills(query.trim()).then(
        ({ skills }) => {
          if (alive()) setResults((cur) => ({ ...cur, skill: skillItems(skills, navigateNow) }));
        },
        () => {
          if (alive()) setResults((cur) => ({ ...cur, skill: [] }));
        },
      );
      void loaders.getT5tTree().then(
        ({ projects }) => {
          if (alive()) setResults((cur) => ({ ...cur, t5t: t5tItems(projects, needle, navigateNow) }));
        },
        () => {
          if (alive()) setResults((cur) => ({ ...cur, t5t: [] }));
        },
      );
      void loaders.listAgents().then(
        ({ agents }) => {
          if (alive()) setResults((cur) => ({ ...cur, agent: agentItems(agents, needle, navigateNow) }));
        },
        () => {
          if (alive()) setResults((cur) => ({ ...cur, agent: [] }));
        },
      );
    }, PALETTE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [open, query, navigate, loaders]);

  const actions = useMemo(
    () => buildActionItems({ navigate, toggleSidebar: onToggleSidebar }),
    [navigate, onToggleSidebar],
  );

  const searchEverywhere = useMemo<PaletteItem | undefined>(() => {
    const needle = query.trim();
    if (!needle || query.startsWith('>')) return undefined;
    return {
      id: 'action:search-everywhere',
      group: 'Actions',
      icon: <ArrowRight size={16} aria-hidden />,
      label: `Search everywhere for “${needle}”`,
      keywords: needle,
      run: () => navigate(`/search?q=${encodeURIComponent(needle)}`),
    };
  }, [query, navigate]);

  const groups = useMemo(
    () => buildPaletteGroups({ query, actions, recent, results, navigate, searchEverywhere }),
    [query, actions, recent, results, navigate, searchEverywhere],
  );
  const flat = useMemo(() => flattenGroups(groups), [groups]);

  // Clamp the selection when the list shape changes under the cursor.
  useEffect(() => {
    if (active > 0 && active >= flat.length) setActive(0);
  }, [active, flat.length]);

  const runItem = useCallback(
    (item: PaletteItem) => {
      if (item.entity) recordRecent(item.entity, item.label);
      onOpenChange(false);
      item.run();
    },
    [onOpenChange],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => (flat.length ? (i + 1) % flat.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (flat.length ? (i - 1 + flat.length) % flat.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = flat[active];
      if (item) runItem(item);
    }
  };

  // Keep the highlighted row in view while keyboard-walking.
  useEffect(() => {
    const el = listRef.current?.querySelector('[data-active="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={styles.overlay} />
        <DialogPrimitive.Content className={styles.content} aria-describedby={undefined}>
          <VisuallyHidden.Root asChild>
            <DialogPrimitive.Title>Command palette</DialogPrimitive.Title>
          </VisuallyHidden.Root>
          <div className={styles.inputRow}>
            <Search size={16} aria-hidden className={styles.inputIcon} />
            <input
              className={styles.input}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              placeholder="Search memory, skills, T5T, agents…  ( > for actions )"
              spellCheck={false}
              autoComplete="off"
              autoFocus
              aria-label="Command palette search"
            />
            <Kbd>esc</Kbd>
          </div>
          <div className={styles.list} role="listbox" aria-label="Results" ref={listRef}>
            {flat.length === 0 ? (
              <div className={styles.noMatches}>
                {searching ? 'Searching…' : 'No matches. Try a different query, or > for actions.'}
              </div>
            ) : null}
            {(() => {
              let index = -1;
              return groups.map((group) => (
                <div key={group.group} className={styles.group}>
                  <div className={cn(styles.groupLabel, 'ds-eyebrow')}>{group.group}</div>
                  {group.items.map((item) => {
                    index += 1;
                    const i = index;
                    return (
                      <div
                        key={item.id}
                        role="option"
                        aria-selected={i === active}
                        data-active={i === active}
                        className={styles.item}
                        onMouseEnter={() => setActive(i)}
                        onClick={() => runItem(item)}
                      >
                        <span className={styles.itemIcon}>{item.icon}</span>
                        <span className={styles.itemLabel}>{item.label}</span>
                        {item.hint ? (
                          <span className={cn(styles.itemHint, 'ds-mono', 'tabular-nums')} title={item.hint}>
                            {item.hint}
                          </span>
                        ) : null}
                        {item.kbdHint ? <Kbd>{item.kbdHint}</Kbd> : null}
                      </div>
                    );
                  })}
                </div>
              ));
            })()}
          </div>
          <div className={styles.footer}>
            <span className={styles.footerHint}>
              <Kbd>↑↓</Kbd> select
            </span>
            <span className={styles.footerHint}>
              <Kbd>↵</Kbd> open
            </span>
            <span className={styles.footerHint}>
              <Kbd>esc</Kbd> dismiss
            </span>
            <span className={cn(styles.footerHint, styles.footerRight)}>
              <Kbd>&gt;</Kbd> actions only
            </span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
