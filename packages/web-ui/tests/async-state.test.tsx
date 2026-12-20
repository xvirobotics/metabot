// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AsyncState } from '../src/ui/AsyncState';

afterEach(cleanup);

describe('AsyncState', () => {
  it('shows skeleton rows and not children while loading', () => {
    const { container } = render(
      <AsyncState loading>
        <p>resolved content</p>
      </AsyncState>,
    );
    expect(container.querySelector('[aria-busy="true"]')).toBeTruthy();
    expect(screen.queryByText('resolved content')).toBeNull();
  });

  it('shows what/why/how plus a working retry button on error', () => {
    const onRetry = vi.fn();
    render(
      <AsyncState error={new Error('500 internal_error')} onRetry={onRetry}>
        <p>resolved content</p>
      </AsyncState>,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText('500 internal_error')).toBeTruthy();
    expect(screen.getByText(/could not be completed/)).toBeTruthy();
    expect(screen.getByText(/try again/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the default empty state when empty is true', () => {
    render(
      <AsyncState empty>
        <p>resolved content</p>
      </AsyncState>,
    );
    expect(screen.getByText('Nothing here yet')).toBeTruthy();
    expect(screen.queryByText('resolved content')).toBeNull();
  });

  it('renders a custom empty node when provided', () => {
    render(
      <AsyncState empty={<p>No projects — create your first one.</p>}>
        <p>resolved content</p>
      </AsyncState>,
    );
    expect(screen.getByText(/create your first one/)).toBeTruthy();
  });

  it('renders resolved children, passing data to the function form', () => {
    render(
      <AsyncState data={{ count: 42 }}>{(d) => <p>count: {d?.count}</p>}</AsyncState>,
    );
    expect(screen.getByText('count: 42')).toBeTruthy();
  });
});
