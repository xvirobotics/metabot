import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { MemorySidebar } from '../src/components/MemorySidebar';

describe('MemorySidebar', () => {
  it('always exposes Favorites, including on the home page', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <MemorySidebar />
      </MemoryRouter>,
    );

    expect(html).toContain('href="/memory?view=favorites"');
    expect(html).toContain('Favorites');
  });
});
