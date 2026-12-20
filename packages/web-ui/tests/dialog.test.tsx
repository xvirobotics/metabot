// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dialog } from '../src/ui/Dialog';
import { AlertDialog } from '../src/ui/Dialog';

afterEach(cleanup);

function DialogFixture() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={<button type="button">Open dialog</button>}
      title="Kill project?"
      description="This stops every running session. It cannot be undone."
    />
  );
}

describe('Dialog', () => {
  it('opens with title and description', async () => {
    const user = userEvent.setup();
    render(<DialogFixture />);
    await user.click(screen.getByRole('button', { name: 'Open dialog' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Kill project?')).toBeTruthy();
    expect(screen.getByText(/cannot be undone/)).toBeTruthy();
  });

  it('closes on ESC and returns focus to the invoking element', async () => {
    const user = userEvent.setup();
    render(<DialogFixture />);
    const trigger = screen.getByRole('button', { name: 'Open dialog' });
    await user.click(trigger);
    expect(await screen.findByRole('dialog')).toBeTruthy();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it('closes via the corner close button', async () => {
    const user = userEvent.setup();
    render(<DialogFixture />);
    await user.click(screen.getByRole('button', { name: 'Open dialog' }));
    await screen.findByRole('dialog');
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('AlertDialog', () => {
  function AlertFixture({ onConfirm }: { onConfirm: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          Kill
        </button>
        <AlertDialog
          open={open}
          onOpenChange={setOpen}
          title="Kill project?"
          confirmLabel="Kill project"
          destructive
          onConfirm={onConfirm}
        />
      </>
    );
  }

  it('runs onConfirm from the destructive action and closes', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<AlertFixture onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Kill' }));
    await user.click(await screen.findByRole('button', { name: 'Kill project' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('cancel closes without confirming', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<AlertFixture onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Kill' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
