// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import Cli from '../src/prototype/pages/Cli';

vi.mock('framer-motion', async () => {
  const { createElement } = await import('react');
  return {
    AnimatePresence: ({ children }: { children?: ReactNode }) => children,
    motion: new Proxy(
      {},
      {
        get: (_, tag: string) =>
          function Motion({ children }: { children?: ReactNode }) {
            return createElement(tag, null, children);
          },
      },
    ),
    useInView: () => true,
  };
});

vi.mock('@/components/shared', () => ({
  Avatar: () => null,
  Badge: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
  CodeBlock: () => null,
  PageHero: () => null,
  useToast: () => vi.fn(),
}));

vi.mock('@/data/real-data', () => ({
  useRealData: () => ({
    currentUser: {
      name: 'Test User',
      email: 'tester@xvirobotics.com',
      authMethod: 'Web Session',
    },
  }),
}));

vi.mock('../src/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/api')>();
  return {
    ...actual,
    api: { ...actual.api, listWebTokens: vi.fn().mockResolvedValue([]) },
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('Cli install command', () => {
  it('shows and copies the Bash CLI installer command', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const command = `curl -fsSL ${window.location.origin}/cli/install.sh | bash`;

    render(
      <MemoryRouter>
        <Cli />
      </MemoryRouter>,
    );
    await act(async () => {});
    act(() => {
      vi.advanceTimersByTime(command.length * 24 + 50);
    });

    expect(screen.getAllByText(command).length).toBeGreaterThan(0);
    expect(screen.getByText('metabot agents whoami')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '复制安装命令' }));
    expect(writeText).toHaveBeenCalledWith(command);
  });
});
