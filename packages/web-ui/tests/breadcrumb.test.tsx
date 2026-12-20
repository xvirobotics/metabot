// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { Breadcrumb, crumbsFor } from '../src/layout/Breadcrumb';

afterEach(cleanup);

describe('crumbsFor', () => {
  it('maps root routes to a single crumb', () => {
    expect(crumbsFor('/')).toEqual([{ label: 'Overview' }]);
    expect(crumbsFor('/memory')).toEqual([{ label: 'Memory' }]);
    expect(crumbsFor('/chat')).toEqual([{ label: 'Chat' }]);
    expect(crumbsFor('/t5t')).toEqual([{ label: 'T5T' }]);
    expect(crumbsFor('/settings')).toEqual([{ label: 'Settings' }]);
    expect(crumbsFor('/search')).toEqual([{ label: 'Search' }]);
  });

  it('walks memory paths segment by segment, decoding and linking intermediates', () => {
    expect(crumbsFor('/memory/notes')).toEqual([
      { label: 'Memory', to: '/memory' },
      { label: 'notes' },
    ]);
    expect(crumbsFor('/memory/foo%20bar/baz/qux')).toEqual([
      { label: 'Memory', to: '/memory' },
      { label: 'foo bar', to: '/memory/foo%20bar' },
      { label: 'baz', to: '/memory/foo%20bar/baz' },
      { label: 'qux' },
    ]);
  });

  it('maps depth-1 detail routes', () => {
    expect(crumbsFor('/t5t/abc')).toEqual([
      { label: 'T5T', to: '/t5t' },
      { label: 'abc' },
    ]);
    expect(crumbsFor('/skills/pdf')).toEqual([
      { label: 'Skills', to: '/skills' },
      { label: 'pdf' },
    ]);
  });

  it('falls back to the raw trail for unknown depth', () => {
    expect(crumbsFor('/nope/deep')).toEqual([{ label: 'nope' }, { label: 'deep' }]);
  });
});

describe('Breadcrumb component', () => {
  it('links intermediate crumbs and marks the last one current', () => {
    render(
      <MemoryRouter initialEntries={['/t5t/abc']}>
        <Breadcrumb pathname="/t5t/abc" />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'T5T' });
    expect(link.getAttribute('href')).toBe('/t5t');
    const current = screen.getByText('abc');
    expect(current.getAttribute('aria-current')).toBe('page');
  });

  it('shows a single unlinked crumb on root pages', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <Breadcrumb pathname="/settings" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Settings')).toBeTruthy();
  });
});
