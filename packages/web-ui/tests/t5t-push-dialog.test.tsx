// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PushEntryDialog } from '../src/components/t5t/PushEntryDialog';

afterEach(cleanup);

function Fixture({
  onPushed,
  projects = ['alpha', 'beta'],
}: {
  onPushed: (project: string) => void;
  projects?: string[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open push dialog
      </button>
      <PushEntryDialog open={open} onOpenChange={setOpen} projects={projects} onPushed={onPushed} />
    </>
  );
}

describe('PushEntryDialog', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  it('posts one item per non-empty line to /api/t5t/web/push', async () => {
    const user = userEvent.setup();
    const onPushed = vi.fn();
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ entryId: 'e1' }), { status: 200 }),
    );
    render(<Fixture onPushed={onPushed} />);

    await user.click(screen.getByRole('button', { name: 'Open push dialog' }));
    await screen.findByRole('dialog');

    await user.type(screen.getByLabelText('Project'), 'alpha');
    await user.type(
      screen.getByLabelText('Items'),
      'Shipped the evaluator panel{Enter}{Enter}Reviewed the anomaly zone',
    );

    await user.click(screen.getByRole('button', { name: 'Push entry' }));

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/t5t/web/push');
    expect(JSON.parse(String(init.body))).toEqual({
      project: 'alpha',
      items: ['Shipped the evaluator panel', 'Reviewed the anomaly zone'],
    });
    await waitFor(() => expect(onPushed).toHaveBeenCalledWith('alpha'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('passes the retracts field through when provided', async () => {
    const user = userEvent.setup();
    const onPushed = vi.fn();
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ entryId: 'e2' }), { status: 200 }),
    );
    render(<Fixture onPushed={onPushed} />);

    await user.click(screen.getByRole('button', { name: 'Open push dialog' }));
    await screen.findByRole('dialog');
    await user.type(screen.getByLabelText('Project'), 'beta');
    await user.type(screen.getByLabelText('Items'), 'Correction');
    await user.type(screen.getByLabelText(/Retracts entry id/), 'e1');
    await user.click(screen.getByRole('button', { name: 'Push entry' }));

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const [, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      project: 'beta',
      items: ['Correction'],
      retracts: 'e1',
    });
  });

  it('keeps the dialog open and explains owner 403s inline', async () => {
    const user = userEvent.setup();
    const onPushed = vi.fn();
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ error: 'owner_required' }), { status: 403 }),
    );
    render(<Fixture onPushed={onPushed} />);

    await user.click(screen.getByRole('button', { name: 'Open push dialog' }));
    await screen.findByRole('dialog');
    await user.type(screen.getByLabelText('Project'), 'alpha');
    await user.type(screen.getByLabelText('Items'), 'Attempt');
    await user.click(screen.getByRole('button', { name: 'Push entry' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/Owner access required/)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onPushed).not.toHaveBeenCalled();
  });

  it('cannot submit without a project and items', async () => {
    const user = userEvent.setup();
    render(<Fixture onPushed={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Open push dialog' }));
    await screen.findByRole('dialog');
    const submit = screen.getByRole('button', { name: 'Push entry' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    await user.type(screen.getByLabelText('Project'), 'alpha');
    expect((submit as HTMLButtonElement).disabled).toBe(true);
  });
});
