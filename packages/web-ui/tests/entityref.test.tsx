// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { EntityRefChip } from '../src/command/EntityRefChip';
import { formatEntityRef, parseEntityRef, resolveRoute } from '../src/lib/entityref';

afterEach(cleanup);

describe('parseEntityRef', () => {
  it('parses the four kinds and keeps the value after the first colon intact', () => {
    expect(parseEntityRef('memory:/notes/roadmap')).toEqual({ kind: 'memory', value: '/notes/roadmap' });
    expect(parseEntityRef('skill:pdf')).toEqual({ kind: 'skill', value: 'pdf' });
    expect(parseEntityRef('t5t:web-redesign')).toEqual({ kind: 't5t', value: 'web-redesign' });
    expect(parseEntityRef('agent:metabot-core')).toEqual({ kind: 'agent', value: 'metabot-core' });
    // values may contain colons (e.g. namespaced memory paths)
    expect(parseEntityRef('memory:/a:b/c')).toEqual({ kind: 'memory', value: '/a:b/c' });
  });

  it('normalizes case and surrounding whitespace', () => {
    expect(parseEntityRef('  T5T:web-redesign ')).toEqual({ kind: 't5t', value: 'web-redesign' });
  });

  it('rejects unknown kinds, missing separators and empty values', () => {
    expect(parseEntityRef('doc:/x')).toBeNull();
    expect(parseEntityRef('memory')).toBeNull();
    expect(parseEntityRef('memory:')).toBeNull();
    expect(parseEntityRef('memory:   ')).toBeNull();
    expect(parseEntityRef(':x')).toBeNull();
    expect(parseEntityRef('')).toBeNull();
  });
});

describe('formatEntityRef', () => {
  it('round-trips through parse', () => {
    for (const raw of ['memory:/notes/roadmap', 'skill:pdf', 't5t:web-redesign', 'agent:metabot-core']) {
      const parsed = parseEntityRef(raw);
      expect(parsed).not.toBeNull();
      expect(formatEntityRef(parsed!)).toBe(raw);
    }
  });
});

describe('resolveRoute', () => {
  it('maps each kind to the existing route conventions', () => {
    expect(resolveRoute({ kind: 'memory', value: '/notes/roadmap' })).toBe('/memory/notes/roadmap');
    // path without a leading slash still lands under /memory/
    expect(resolveRoute({ kind: 'memory', value: 'notes' })).toBe('/memory/notes');
    expect(resolveRoute({ kind: 'skill', value: 'pdf' })).toBe('/skills/pdf');
    expect(resolveRoute({ kind: 'skill', value: 'my skill' })).toBe('/skills/my%20skill');
    expect(resolveRoute({ kind: 't5t', value: 'web-redesign' })).toBe('/t5t/web-redesign');
    // agents have no detail route; the chat route's ?agent= DM convention
    // is the established jump (routes/search.tsx precedent)
    expect(resolveRoute({ kind: 'agent', value: 'metabot-core' })).toBe('/chat?agent=metabot-core');
  });
});

describe('EntityRefChip', () => {
  it('renders a link to the resolved route with the ref value as label', () => {
    render(
      <MemoryRouter>
        <EntityRefChip er="t5t:web-redesign" />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'web-redesign' });
    expect(link.getAttribute('href')).toBe('/t5t/web-redesign');
  });

  it('honours a label override and a pre-parsed ref', () => {
    render(
      <MemoryRouter>
        <EntityRefChip parsed={{ kind: 'skill', value: 'pdf' }} label="PDF tools" />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'PDF tools' });
    expect(link.getAttribute('href')).toBe('/skills/pdf');
  });

  it('renders unparseable input as a plain badge, never a dead link', () => {
    render(
      <MemoryRouter>
        <EntityRefChip er="not-a-ref" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('not-a-ref')).toBeTruthy();
  });
});
