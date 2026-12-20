// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentSummary } from '../src/lib/api';
import { AgentsView } from '../src/components/agents/AgentsView';
import { agentRef, bucketByOwner, selectGroup } from '../src/components/agents/agent-utils';
import { ToastProvider } from '../src/ui/Toast';

afterEach(cleanup);

function agent(partial: Partial<AgentSummary> & { botName: string }): AgentSummary {
  return {
    url: `https://${partial.botName}.example.com`,
    host: '10.0.0.1',
    visible: true,
    lastSeenAt: '2026-08-01T00:00:00Z',
    ...partial,
  };
}

const FIXTURE: AgentSummary[] = [
  agent({ botName: 'zeta-bot', ownerName: 'alice@x.com', description: 'Z agent' }),
  agent({ botName: 'alpha-bot', ownerName: 'alice@x.com' }),
  agent({ botName: 'bob-bot', ownerName: 'bob@x.com', visible: false }),
  agent({ botName: 'orphan-bot' }),
];

describe('agent-utils', () => {
  it('buckets by owner, sorts owners and agents, keeps ownerless rows visible', () => {
    const groups = bucketByOwner(FIXTURE);
    expect(groups.map((g) => g.owner)).toEqual(['(unknown owner)', 'alice@x.com', 'bob@x.com']);
    expect(groups[1].agents.map((a) => a.botName)).toEqual(['alpha-bot', 'zeta-bot']);
  });

  it('selectGroup honors the ?owner= param and falls back to the first group', () => {
    const groups = bucketByOwner(FIXTURE);
    expect(selectGroup(groups, 'bob@x.com')?.owner).toBe('bob@x.com');
    expect(selectGroup(groups, 'nobody@x.com')?.owner).toBe('(unknown owner)');
    expect(selectGroup(groups, null)?.owner).toBe('(unknown owner)');
    expect(selectGroup([], null)).toBeNull();
  });

  it('agentRef follows the unified entityref format', () => {
    expect(agentRef('zeta-bot')).toBe('agent:zeta-bot');
  });
});

describe('AgentsView', () => {
  function renderView(initial = '/agents') {
    return render(
      <MemoryRouter initialEntries={[initial]}>
        <ToastProvider>
          <Routes>
            <Route path="/agents" element={<AgentsView agents={FIXTURE} />} />
            <Route path="/chat" element={<div>chat-route</div>} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );
  }

  it('renders the owner rail and the first group table by default', () => {
    const { container } = renderView();
    // rail lists every owner
    expect(screen.getByRole('button', { name: /alice@x\.com/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /bob@x\.com/ })).toBeTruthy();
    // default selection = first group (unknown owner)
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(screen.getByText('orphan-bot')).toBeTruthy();
  });

  it('switches the table when an owner is picked from the rail', () => {
    const { container } = renderView();
    fireEvent.click(screen.getByRole('button', { name: /alice@x\.com/ }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByText('alpha-bot')).toBeTruthy();
    expect(screen.getByText('Z agent')).toBeTruthy();
  });

  it('honors the ?owner= URL param (legacy deep-link semantics)', () => {
    const { container } = renderView('/agents?owner=bob%40x.com');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(screen.getByText('bob-bot')).toBeTruthy();
    expect(screen.getByText('hidden')).toBeTruthy();
  });

  it('Chat action navigates to /chat?agent=<bot>', async () => {
    renderView('/agents?owner=alice%40x.com');
    fireEvent.click(screen.getByRole('button', { name: 'Chat with alpha-bot' }));
    expect(await screen.findByText('chat-route')).toBeTruthy();
  });

  it('Copy ref copies agent:<bot> to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    renderView('/agents?owner=alice%40x.com');
    fireEvent.click(screen.getByRole('button', { name: 'Copy reference for alpha-bot' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('agent:alpha-bot');
    });
  });

  it('renders an empty state with a copyable register command when no agents exist', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    render(
      <MemoryRouter>
        <ToastProvider>
          <AgentsView agents={[]} />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText('No agents registered')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy register command' }));
    expect(writeText).toHaveBeenCalledWith('metabot agents register --url <bot-url>');
  });
});
