// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from '../src/ui/Button';

afterEach(cleanup);

describe('Button', () => {
  it('carries variant + size as data attributes and merges className', () => {
    render(
      <Button variant="destructive" size="sm" className="custom-class">
        Kill project
      </Button>,
    );
    const btn = screen.getByRole('button', { name: 'Kill project' });
    expect(btn.dataset.variant).toBe('destructive');
    expect(btn.dataset.size).toBe('sm');
    expect(btn.className).toContain('custom-class');
  });

  it('defaults to the primary/md variant', () => {
    render(<Button>Save</Button>);
    const btn = screen.getByRole('button', { name: 'Save' });
    expect(btn.dataset.variant).toBe('primary');
    expect(btn.dataset.size).toBe('md');
  });

  it('fires onClick', () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Push entry</Button>);
    fireEvent.click(screen.getByRole('button', { name: 'Push entry' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('does not fire onClick when disabled', () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Push entry
      </Button>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Push entry' }));
    expect(onClick).not.toHaveBeenCalled();
  });
});
