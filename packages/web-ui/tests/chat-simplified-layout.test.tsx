// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ActiveRunBubble from '../src/prototype/components/chat/ActiveRunBubble';
import MessageBubble from '../src/prototype/components/chat/MessageBubble';
import SessionList from '../src/prototype/components/chat/SessionList';
import ToolSummary, { summarizeToolEntries } from '../src/prototype/components/chat/ToolSummary';
import { runsForMessageStream } from '../src/prototype/pages/Chat';
import { ENGINE_MODELS, type Run } from '../src/prototype/data/chat';
import type { ChatSession } from '../src/prototype/data/mock';

afterEach(cleanup);

const runningRun: Run = {
  id: 'run-live',
  no: 3,
  sessionId: 'session-1',
  agent: 'trunks',
  engine: 'codex-cli',
  model: 'gpt-5.6-sol',
  status: 'running',
  startedAt: Date.now(),
  entries: [
    {
      id: 'stream-1',
      kind: 'stream',
      fullText: '我正在检查当前状态。',
      shown: 12,
      done: false,
    },
  ],
};

const session: ChatSession = {
  id: 'session-1',
  kind: 'agent',
  name: 'trunks',
  unread: 2,
  lastMessage: '刚刚完成检查',
  lastTime: '2026-08-04T07:00:00Z',
  running: true,
  online: true,
  engine: 'codex-cli',
  model: 'gpt-5.6-sol',
  participants: ['trunks'],
};

describe('simplified Chat timeline', () => {
  it('offers GPT-6.3 Astra and Codex models in the production Chat model picker', () => {
    expect(ENGINE_MODELS['codex-cli']).toEqual([
      'gpt-6.3-astra',
      'gpt-6.2-sol',
      'gpt-6.2-astra',
      'gpt-6.1-sol',
    ]);
  });

  it('keeps completed runs out because their Agent message is already persisted', () => {
    const completedRun: Run = { ...runningRun, id: 'run-done', status: 'completed' };
    expect(runsForMessageStream([runningRun, completedRun])).toEqual([runningRun]);
  });

  it('renders an active run as a normal Agent message without a RUN card label', () => {
    render(<ActiveRunBubble run={runningRun} onCancel={vi.fn()} onAnswer={vi.fn()} />);

    expect(screen.getByTestId('active-agent-message').textContent).toContain('trunks');
    expect(screen.getByTestId('active-agent-message').textContent).toContain('我正在检查当前状态');
    expect(screen.queryByText(/RUN #/i)).toBeNull();
  });

  it('keeps Stop available inline and requires confirmation', () => {
    const onCancel = vi.fn();
    render(<ActiveRunBubble run={runningRun} onCancel={onCancel} onAnswer={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '停止生成' }));
    fireEvent.click(screen.getByRole('button', { name: '确认停止' }));

    expect(onCancel).toHaveBeenCalledOnce();
    expect(onCancel).toHaveBeenCalledWith('run-live');
  });

  it('renders Feishu-style aggregated tool counts on completed Agent messages', () => {
    render(
      <MessageBubble
        message={{
          id: 'message-1',
          sessionId: 'session-1',
          role: 'agent',
          author: 'trunks',
          text: '检查完成。',
          time: '2026-08-04T07:00:00Z',
        }}
        toolSummary={{
          total: 58,
          items: [
            { name: 'ImageView', count: 1 },
            { name: 'ContextCompaction', count: 1 },
            { name: 'Bash', count: 48 },
            { name: 'update_plan', count: 3 },
            { name: 'Edit', count: 5 },
          ],
        }}
      />,
    );

    expect(screen.getByLabelText(/工具调用完成/).textContent).toContain(
      'ImageView · ContextCompaction · Bash×48 · update_plan×3 · Edit×5 · 58 tools',
    );
  });

  it('aggregates live tool entries in first-seen order', () => {
    const summary = summarizeToolEntries([
      { id: '1', kind: 'tool', tool: 'Bash', args: '', state: 'done' },
      { id: '2', kind: 'tool', tool: 'Edit', args: '', state: 'done' },
      { id: '3', kind: 'tool', tool: 'Bash', args: '', state: 'running' },
    ]);
    render(<ToolSummary summary={summary} status="running" />);
    expect(screen.getByLabelText(/工具调用中/).textContent).toContain('Bash×2 · Edit · 3 tools');
  });
});

describe('collapsible session list', () => {
  it('exposes desktop collapse/expand controls and keeps compact sessions selectable', () => {
    const onToggleCollapsed = vi.fn();
    const onSelect = vi.fn();
    const { rerender } = render(
      <SessionList
        sessions={[session]}
        activeId={session.id}
        onSelect={onSelect}
        onNewSession={vi.fn()}
        onToggleCollapsed={onToggleCollapsed}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '收起会话列表' }));
    expect(onToggleCollapsed).toHaveBeenCalledOnce();

    rerender(
      <SessionList
        sessions={[session]}
        activeId={session.id}
        collapsed
        onSelect={onSelect}
        onNewSession={vi.fn()}
        onToggleCollapsed={onToggleCollapsed}
      />,
    );
    expect(screen.getByRole('button', { name: '展开会话列表' })).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '打开会话 trunks' }));
    expect(onSelect).toHaveBeenCalledWith('session-1');
  });
});
