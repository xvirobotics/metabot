// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DropdownMenu } from '../src/ui/DropdownMenu';

afterEach(cleanup);

function Fixture({ onRename, onKill }: { onRename: () => void; onKill: () => void }) {
  return (
    <DropdownMenu
      trigger={<button type="button">Project actions</button>}
      items={[
        { label: 'Rename project', shortcut: 'R', onSelect: onRename },
        { label: 'Kill project', shortcut: '⌫', destructive: true, onSelect: onKill },
      ]}
    />
  );
}

describe('DropdownMenu', () => {
  it('opens from the keyboard and selects the highlighted item', async () => {
    const user = userEvent.setup();
    const onRename = vi.fn();
    const onKill = vi.fn();
    render(<Fixture onRename={onRename} onKill={onKill} />);

    // focus the trigger, open with Enter (Radix highlights the first item)
    screen.getByRole('button', { name: 'Project actions' }).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('menu')).toBeTruthy();

    // move to the destructive item and select it
    await user.keyboard('{ArrowDown}');
    await user.keyboard('{Enter}');
    expect(onKill).toHaveBeenCalledTimes(1);
    expect(onRename).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('renders shortcut hints as kbd elements and closes on ESC', async () => {
    const user = userEvent.setup();
    render(<Fixture onRename={vi.fn()} onKill={vi.fn()} />);
    screen.getByRole('button', { name: 'Project actions' }).focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');

    expect(screen.getByText('R').tagName).toBe('KBD');
    expect(screen.getAllByRole('menuitem')).toHaveLength(2);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });
});
