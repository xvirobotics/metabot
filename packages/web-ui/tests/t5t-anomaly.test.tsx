import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AnomalyZone } from '../src/components/t5t/AnomalyZone';
import type { AnomalyItem } from '../src/lib/api';

function anomaly(overrides: Partial<AnomalyItem> = {}): AnomalyItem {
  return {
    project: 'alpha',
    reason: 'stale',
    detail: 'no push in 14 days',
    lastPush: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('AnomalyZone', () => {
  it('renders each anomaly with a severity tone and a link to the project', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <AnomalyZone
          items={[
            anomaly({ project: 'alpha', reason: 'stale' }),
            anomaly({ project: 'beta', reason: 'kill_red', detail: 'red on kill criteria' }),
            anomaly({ project: 'gamma', reason: 'no_owner', detail: 'no leader set', lastPush: null }),
            anomaly({ project: 'delta', reason: 'no_evaluator', detail: 'no evaluator declared' }),
          ]}
        />
      </MemoryRouter>,
    );

    expect(html.match(/href="\/t5t\/alpha"/g)?.length).toBe(1);
    expect(html).toContain('href="/t5t/beta"');
    expect(html).toContain('href="/t5t/gamma"');
    expect(html).toContain('href="/t5t/delta"');
    // kill_red / no_owner are error-toned; stale is warning-toned.
    expect(html).toContain('data-tone="error"');
    expect(html).toContain('data-tone="warning"');
    expect(html).toContain('kill criteria hit');
    expect(html).toContain('no owner');
    expect(html).toContain('no evaluator');
    expect(html).toContain('no push in 14 days');
    // never-pushed projects say so instead of showing a bogus date
    expect(html).toContain('never pushed');
  });

  it('renders nothing when the board is healthy', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <AnomalyZone items={[]} />
      </MemoryRouter>,
    );
    expect(html).toBe('');
  });
});
