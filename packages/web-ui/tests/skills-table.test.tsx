// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { SkillSummary } from '../src/lib/api';
import { SkillsTable } from '../src/components/skills/SkillsTable';
import {
  allTags,
  filterSkills,
  sortSkills,
} from '../src/components/skills/skill-utils';

afterEach(cleanup);

function skill(partial: Partial<SkillSummary> & { name: string }): SkillSummary {
  return {
    id: partial.id ?? partial.name,
    description: '',
    version: 1,
    author: 'author',
    visibility: 'published',
    contentHash: `sha-${partial.name}`,
    tags: [],
    publishedAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
    ...partial,
  };
}

const FIXTURE: SkillSummary[] = [
  skill({
    name: 'pdf',
    description: 'PDF tooling',
    usageCount: 12,
    lastUsedAt: '2026-07-01T00:00:00Z',
    tags: ['docs'],
    ownerBotName: 'bot-a',
  }),
  skill({
    name: 'slides',
    description: 'Slide decks',
    usageCount: 4,
    lastUsedAt: null,
    tags: ['docs', 'design'],
  }),
  skill({
    name: 'review',
    description: 'Code review helper',
    tags: ['code'],
  }),
];

describe('skill-utils sort/filter', () => {
  it('sorts by name ascending and descending', () => {
    expect(sortSkills(FIXTURE, 'name', 'asc').map((s) => s.name)).toEqual(['pdf', 'review', 'slides']);
    expect(sortSkills(FIXTURE, 'name', 'desc').map((s) => s.name)).toEqual(['slides', 'review', 'pdf']);
  });

  it('sorts by usage descending, missing values sink to the bottom', () => {
    expect(sortSkills(FIXTURE, 'usage', 'desc').map((s) => s.name)).toEqual(['pdf', 'slides', 'review']);
  });

  it('sorts by last used descending, never-used sinks to the bottom', () => {
    expect(sortSkills(FIXTURE, 'recent', 'desc').map((s) => s.name)).toEqual(['pdf', 'review', 'slides']);
  });

  it('filters by text across name and description, and by exact tag', () => {
    expect(filterSkills(FIXTURE, 'slide', null).map((s) => s.name)).toEqual(['slides']);
    expect(filterSkills(FIXTURE, 'helper', null).map((s) => s.name)).toEqual(['review']);
    expect(filterSkills(FIXTURE, '', 'docs').map((s) => s.name)).toEqual(['pdf', 'slides']);
    expect(filterSkills(FIXTURE, 'pdf', 'docs').map((s) => s.name)).toEqual(['pdf']);
    expect(filterSkills(FIXTURE, 'pdf', 'code')).toEqual([]);
  });

  it('collects unique sorted tags', () => {
    expect(allTags(FIXTURE)).toEqual(['code', 'design', 'docs']);
  });
});

describe('SkillsTable', () => {
  function renderTable() {
    return render(
      <MemoryRouter>
        <SkillsTable skills={FIXTURE} />
      </MemoryRouter>,
    );
  }

  it('renders one row per skill with a detail link per row', () => {
    const { container } = renderTable();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(3);
    expect(screen.getByRole('link', { name: 'pdf' }).getAttribute('href')).toBe('/skills/pdf');
    expect(screen.getByText('bot-a')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
  });

  it('filters rows by text', () => {
    const { container } = renderTable();
    fireEvent.change(screen.getByPlaceholderText(/Name or description/), {
      target: { value: 'slide' },
    });
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'slides' })).toBeTruthy();
  });

  it('filters rows by tag chip', () => {
    const { container } = renderTable();
    fireEvent.click(screen.getByRole('button', { name: '#code' }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'review' })).toBeTruthy();
  });

  it('shows an empty state with a working clear-filters action when nothing matches', () => {
    renderTable();
    fireEvent.change(screen.getByPlaceholderText(/Name or description/), {
      target: { value: 'no-such-skill' },
    });
    expect(screen.getByText('No skills match these filters')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('link', { name: 'pdf' })).toBeTruthy();
  });

  it('sorts by usage descending when the Uses header is clicked', () => {
    const { container } = renderTable();
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Uses' }));
    const firstRowName = container.querySelector('tbody tr a')?.textContent;
    expect(firstRowName).toBe('pdf');
  });

  it('toggles name direction when the Name header is clicked twice', () => {
    const { container } = renderTable();
    const header = screen.getByRole('button', { name: 'Sort by Name' });
    fireEvent.click(header); // asc -> desc
    expect(container.querySelector('tbody tr a')?.textContent).toBe('slides');
    fireEvent.click(header); // desc -> asc
    expect(container.querySelector('tbody tr a')?.textContent).toBe('pdf');
  });
});
