// @vitest-environment jsdom
import './helpers/radix-stubs';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildActionItems,
  buildPaletteGroups,
  flattenGroups,
  CommandPalette,
  PALETTE_DEBOUNCE_MS,
  type PaletteItem,
  type PaletteLoaders,
} from '../src/command/CommandPalette';
import { clearRecent, listRecent, recordRecent } from '../src/command/recent';
import type { ProjectSummary } from '../src/lib/api';

afterEach(() => {
  cleanup();
  clearRecent();
  vi.useRealTimers();
});

// ------------------------------------------------------------ recent store

describe('recent entity store', () => {
  it('keeps the 8 newest, de-duped by ref', () => {
    for (let i = 0; i < 10; i++) {
      recordRecent({ kind: 't5t', value: `p${i}` }, `Project ${i}`, 1000 + i);
    }
    const list = listRecent();
    expect(list).toHaveLength(8);
    expect(list[0].ref.value).toBe('p9');

    recordRecent({ kind: 't5t', value: 'p5' }, 'Project 5', 5000);
    const after = listRecent();
    expect(after).toHaveLength(8);
    expect(after[0].ref.value).toBe('p5');
    expect(after.filter((r) => r.ref.value === 'p5')).toHaveLength(1);
  });

  it('survives storage failures and malformed payloads', () => {
    localStorage.setItem('metabot-core:recent-entities', '{broken json');
    expect(listRecent()).toEqual([]);
    localStorage.setItem('metabot-core:recent-entities', JSON.stringify([{ nope: true }]));
    expect(listRecent()).toEqual([]);
  });
});

// ------------------------------------------------------- pure group logic

function makeActions() {
  const navigate = vi.fn();
  const toggleSidebar = vi.fn();
  const actions = buildActionItems({ navigate, toggleSidebar });
  return { actions, navigate, toggleSidebar };
}

const entity = (kind: 'memory' | 'skill' | 't5t' | 'agent', value: string, label: string): PaletteItem => ({
  id: `${kind}:${value}`,
  group: kind === 'skill' ? 'Skills' : kind === 't5t' ? 'T5T' : kind === 'agent' ? 'Agents' : 'Memory',
  icon: null,
  label,
  entity: { kind, value },
  run: () => {},
});

describe('buildPaletteGroups', () => {
  it('empty query yields Recent first, then common (navigation) actions', () => {
    const { actions } = makeActions();
    const navigate = vi.fn();
    const groups = buildPaletteGroups({
      query: '',
      actions,
      recent: [{ ref: { kind: 'skill', value: 'pdf' }, label: 'pdf', at: 1 }],
      results: {},
      navigate,
    });
    expect(groups.map((g) => g.group)).toEqual(['Recent', 'Actions']);
    expect(groups[0].items[0].label).toBe('pdf');
    // common actions = every nav destination + the theme toggle
    expect(groups[1].items.some((i) => i.id === 'nav:/')).toBe(true);
    expect(groups[1].items.some((i) => i.id === 'action:theme')).toBe(true);
    expect(groups[1].items.some((i) => i.id === 'action:signout')).toBe(false);
  });

  it("'>' prefix switches to action-only mode and filters by the tail", () => {
    const { actions } = makeActions();
    const groups = buildPaletteGroups({
      query: '>theme',
      actions,
      recent: [{ ref: { kind: 'skill', value: 'pdf' }, label: 'pdf', at: 1 }],
      results: { memory: [entity('memory', '/a', 'A')] },
      navigate: vi.fn(),
    });
    expect(groups).toHaveLength(1);
    expect(groups[0].group).toBe('Actions');
    expect(groups[0].items.map((i) => i.id)).toEqual(['action:theme']);
  });

  it("'>' alone lists every action", () => {
    const { actions } = makeActions();
    const groups = buildPaletteGroups({ query: '>', actions, recent: [], results: {}, navigate: vi.fn() });
    expect(flattenGroups(groups)).toHaveLength(actions.length);
  });

  it('text query keeps group order Actions → Memory → Skills → T5T → Agents and skips empty lanes', () => {
    const { actions } = makeActions();
    const groups = buildPaletteGroups({
      query: 'redesign',
      actions,
      recent: [],
      results: {
        memory: [entity('memory', '/notes/redesign', 'Redesign notes')],
        agent: [entity('agent', 'metabot-core', 'metabot-core')],
        // skill / t5t lanes deliberately absent
      },
      navigate: vi.fn(),
      searchEverywhere: {
        id: 'action:search-everywhere',
        group: 'Actions',
        icon: null,
        label: 'Search everywhere for “redesign”',
        run: () => {},
      },
    });
    expect(groups.map((g) => g.group)).toEqual(['Actions', 'Memory', 'Agents']);
    expect(groups[0].items.at(-1)?.id).toBe('action:search-everywhere');
  });

  it('a query matching nothing yields no groups', () => {
    const { actions } = makeActions();
    const groups = buildPaletteGroups({
      query: 'zzzzzz',
      actions,
      recent: [],
      results: {},
      navigate: vi.fn(),
    });
    expect(flattenGroups(groups)).toEqual([]);
  });
});

// ---------------------------------------------------------- DOM behaviour

const PROJECT: ProjectSummary = {
  slug: 'web-redesign',
  name: 'Web Redesign',
  leaderEmail: null,
  allowedUsers: [],
  collaborators: [],
  status: 'green',
  killCriteria: null,
  parentSlug: null,
  order: 1,
  goal: null,
  bottleneck: null,
  evaluators: [],
  lastPush: null,
  lastAuthor: null,
};

function makeLoaders(): PaletteLoaders {
  return {
    searchMemory: vi.fn(async () => ({
      results: [
        {
          id: 'd1',
          title: 'Redesign notes',
          path: '/notes/redesign',
          content_type: 'text/markdown' as const,
          snippet: '',
          tags: [],
          created_by: 'someone@xvi',
          updated_at: '2026-08-01T00:00:00Z',
        },
      ],
    })),
    searchSkills: vi.fn(async () => ({ skills: [] })),
    getT5tTree: vi.fn(async () => ({ generatedAt: '', roots: [], projects: [PROJECT] })),
    listAgents: vi.fn(async () => ({ agents: [] })),
  };
}

let lastLocation = '';
function LocationProbe() {
  const loc = useLocation();
  lastLocation = loc.pathname + loc.search;
  return null;
}

function renderPalette(loaders: PaletteLoaders = makeLoaders()) {
  const onOpenChange = vi.fn();
  const onToggleSidebar = vi.fn();
  render(
    <MemoryRouter>
      <LocationProbe />
      <CommandPalette open onOpenChange={onOpenChange} onToggleSidebar={onToggleSidebar} loaders={loaders} />
    </MemoryRouter>,
  );
  return { onOpenChange, onToggleSidebar, loaders };
}

describe('CommandPalette (DOM)', () => {
  it('empty query shows Recent + common actions; Esc dismisses', () => {
    recordRecent({ kind: 'skill', value: 'pdf' }, 'pdf', Date.now());
    const { onOpenChange } = renderPalette();

    expect(screen.getByText('Recent')).toBeTruthy();
    expect(screen.getByRole('option', { name: /pdf/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /Go to Overview/ })).toBeTruthy();

    fireEvent.keyDown(screen.getByLabelText('Command palette search'), { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('debounces the four-surface search, navigates on Enter and records Recent', async () => {
    vi.useFakeTimers();
    const { loaders, onOpenChange } = renderPalette();
    const input = screen.getByLabelText('Command palette search');

    fireEvent.change(input, { target: { value: 'redesign' } });
    expect(loaders.searchMemory).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(PALETTE_DEBOUNCE_MS - 100);
    });
    expect(loaders.searchMemory).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(150);
    });
    expect(loaders.searchMemory).toHaveBeenCalledWith('redesign', 20);
    expect(loaders.searchSkills).toHaveBeenCalledWith('redesign');
    expect(loaders.getT5tTree).toHaveBeenCalled();
    expect(loaders.listAgents).toHaveBeenCalled();

    // grouped results: actions (search-everywhere) then Memory then T5T
    expect(screen.getByText('Memory')).toBeTruthy();
    expect(screen.getByText('T5T')).toBeTruthy();
    expect(screen.getByRole('option', { name: /Redesign notes/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /Search everywhere/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /Web Redesign/ })).toBeTruthy();

    // first option = search-everywhere; ArrowDown → the memory hit
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(lastLocation).toBe('/memory/notes/redesign');

    const recent = listRecent();
    expect(recent).toHaveLength(1);
    expect(recent[0].ref).toEqual({ kind: 'memory', value: '/notes/redesign' });
    vi.useRealTimers();
  });

  it("'>theme' keeps only matching actions", async () => {
    vi.useFakeTimers();
    renderPalette();
    const input = screen.getByLabelText('Command palette search');
    fireEvent.change(input, { target: { value: '>theme' } });
    await act(async () => {
      vi.advanceTimersByTime(PALETTE_DEBOUNCE_MS + 50);
    });
    const options = screen.getAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0].textContent).toContain('Toggle dark / light theme');
    vi.useRealTimers();
  });
});
