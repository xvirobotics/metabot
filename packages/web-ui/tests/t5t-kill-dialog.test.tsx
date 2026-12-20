// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KillProjectDialog } from '../src/components/t5t/KillProjectDialog';

afterEach(cleanup);

function Fixture({ onKilled, killCriteria = 'Two red weeks in a row' }: { onKilled: () => void; killCriteria?: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open kill dialog
      </button>
      <KillProjectDialog
        open={open}
        onOpenChange={setOpen}
        slug="alpha"
        name="Alpha Program"
        killCriteria={killCriteria}
        onKilled={onKilled}
      />
    </>
  );
}

describe('KillProjectDialog', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  it('shows the kill criteria and requires typing the slug before submit', async () => {
    const user = userEvent.setup();
    const onKilled = vi.fn();
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ slug: 'alpha', status: 'killed' }), { status: 200 }),
    );
    render(<Fixture onKilled={onKilled} />);

    await user.click(screen.getByRole('button', { name: 'Open kill dialog' }));
    await screen.findByRole('dialog');

    expect(screen.getByText('Two red weeks in a row')).toBeTruthy();
    expect(screen.getByText(/append-only/)).toBeTruthy();

    const confirm = screen.getByRole('button', { name: 'Kill project' });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);

    // A wrong (even similar) slug must not unlock the destructive action.
    await user.type(screen.getByLabelText(/Type .* to confirm/), 'alph');
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    expect(fetch).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Type .* to confirm/), 'a');
    expect((confirm as HTMLButtonElement).disabled).toBe(false);

    await user.click(confirm);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const [url, init] = (fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/t5t/projects/alpha/kill');
    expect(init.method).toBe('POST');
    await waitFor(() => expect(onKilled).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says so when no kill criteria are recorded', async () => {
    const user = userEvent.setup();
    render(<Fixture onKilled={vi.fn()} killCriteria={null} />);
    await user.click(screen.getByRole('button', { name: 'Open kill dialog' }));
    await screen.findByRole('dialog');
    expect(screen.getByText('No kill criteria recorded for this project.')).toBeTruthy();
  });

  it('keeps the dialog open with an inline error when the server refuses', async () => {
    const user = userEvent.setup();
    const onKilled = vi.fn();
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ error: 'owner_required' }), { status: 403 }),
    );
    render(<Fixture onKilled={onKilled} />);

    await user.click(screen.getByRole('button', { name: 'Open kill dialog' }));
    await screen.findByRole('dialog');
    await user.type(screen.getByLabelText(/Type .* to confirm/), 'alpha');
    await user.click(screen.getByRole('button', { name: 'Kill project' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/Owner access required/)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onKilled).not.toHaveBeenCalled();
  });
});
