// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router';
import DocRow from '../src/prototype/components/shared/DocRow';
import type { MemoryDoc } from '../src/prototype/data/mock';

afterEach(cleanup);

const DOC: MemoryDoc = {
  id: 'memory-1',
  title: 'MetaMemory Favorites Core Web Deployment',
  path: '/users/floodsung@xvirobotics.com/metabot/metamemory-favorites-core-web-deploy-20260702',
  contentType: 'md',
  tags: [],
  updatedAt: '2026-09-04T03:53:34.191Z',
  starred: false,
  author: 'floodsung',
};

describe('prototype DocRow', () => {
  it('prioritizes the document title and omits the competing path in compact search rows', () => {
    render(
      <MemoryRouter>
        <DocRow doc={DOC} compact highlight="metabot" />
      </MemoryRouter>,
    );

    expect(screen.getByText(/MetaMemory Favorites Core Web Deployment/)).toBeTruthy();
    expect(screen.queryByText(DOC.path)).toBeNull();
  });
});
