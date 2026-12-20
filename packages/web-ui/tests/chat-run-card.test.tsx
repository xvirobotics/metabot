// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RunCard from '../src/prototype/components/chat/RunCard';
import type { Run } from '../src/prototype/data/chat';

afterEach(cleanup);

const run: Run = {
  id: 'run-1',
  no: 1,
  sessionId: 'session-1',
  agent: 'codex',
  engine: 'codex-cli',
  model: 'gpt-5.6-sol',
  status: 'running',
  startedAt: Date.now(),
  entries: [],
};

describe('RunCard cancel confirmation', () => {
  it('renders the confirmation outside the clipped run card', () => {
    const onCancel = vi.fn();
    render(
      <RunCard
        run={run}
        artifacts={[]}
        onCancel={onCancel}
        onAnswer={vi.fn()}
        onToggle={vi.fn()}
      />,
    );

    const trigger = screen.getByRole('button', { name: '取消 Run' });
    const card = trigger.closest('section');
    fireEvent.click(trigger);

    const confirm = screen.getByRole('button', { name: '确认取消' });
    expect(card).not.toBeNull();
    expect(card?.contains(confirm)).toBe(false);

    fireEvent.click(confirm);
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onCancel).toHaveBeenCalledWith('run-1');
  });
});
