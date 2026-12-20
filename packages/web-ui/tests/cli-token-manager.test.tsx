// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import Cli from '../src/prototype/pages/Cli';
import type { WebTokenSummary } from '../src/lib/api';

const mocks = vi.hoisted(() => ({
  listWebTokens: vi.fn(),
  issueWebToken: vi.fn(),
  revealWebToken: vi.fn(),
  revokeWebToken: vi.fn(),
  writeText: vi.fn(),
  toast: vi.fn(),
}));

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
  useToast: () => mocks.toast,
}));

vi.mock('@/components/t5t/Modal', () => ({
  default: ({ open, title, children }: { open: boolean; title: string; children?: ReactNode }) =>
    open ? (
      <div role="dialog" aria-label={title}>
        {children}
      </div>
    ) : null,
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
    api: {
      ...actual.api,
      listWebTokens: mocks.listWebTokens,
      issueWebToken: mocks.issueWebToken,
      revealWebToken: mocks.revealWebToken,
      revokeWebToken: mocks.revokeWebToken,
    },
  };
});

const activeToken: WebTokenSummary = {
  credentialId: 'cred-active',
  maskedToken: 'metabot_abcd…wxyz',
  note: 'macbook-dev',
  createdAt: Date.UTC(2026, 0, 2, 3, 4, 5),
  lastUsedAt: Date.UTC(2026, 0, 3, 4, 5, 6),
  revokedAt: null,
  revealable: true,
};

const revokedToken: WebTokenSummary = {
  ...activeToken,
  credentialId: 'cred-revoked',
  maskedToken: 'metabot_old…1234',
  note: 'old-laptop',
  lastUsedAt: null,
  revokedAt: Date.UTC(2026, 0, 4, 5, 6, 7),
  revealable: false,
};

function renderCli() {
  return render(
    <MemoryRouter>
      <Cli />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listWebTokens.mockResolvedValue([]);
  mocks.issueWebToken.mockResolvedValue({
    token: 'metabot_new_token_1234567890',
    botName: 'tester',
    credentialId: activeToken.credentialId,
    rotatedFrom: 0,
  });
  mocks.revealWebToken.mockResolvedValue({ token: 'metabot_revealed_token_123456' });
  mocks.revokeWebToken.mockResolvedValue({ credentialId: activeToken.credentialId, revokedAt: Date.now() });
  mocks.writeText.mockResolvedValue(undefined);
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText: mocks.writeText },
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Cli token manager', () => {
  it('loads only active tokens with notes, status, and timestamps', async () => {
    mocks.listWebTokens.mockResolvedValue([activeToken, revokedToken]);
    renderCli();

    expect(await screen.findByText(activeToken.maskedToken)).toBeTruthy();
    expect(screen.queryByText(revokedToken.maskedToken)).toBeNull();
    expect(screen.getByText(`备注 ${activeToken.note}`)).toBeTruthy();
    expect(screen.getByText('活跃')).toBeTruthy();
    expect(screen.queryByText('已吊销')).toBeNull();
    expect(screen.getByText(`创建时间 ${new Date(activeToken.createdAt).toLocaleString('zh-CN')}`)).toBeTruthy();
    expect(screen.getByText(`最近使用 ${new Date(activeToken.lastUsedAt!).toLocaleString('zh-CN')}`)).toBeTruthy();
    expect(mocks.listWebTokens).toHaveBeenCalledTimes(1);
  });

  it('issues with the note, refreshes history, and shows, hides, and copies the new token', async () => {
    const fullToken = 'metabot_new_token_1234567890';
    mocks.listWebTokens.mockResolvedValueOnce([]).mockResolvedValue([activeToken]);
    renderCli();
    expect(await screen.findByText('暂无令牌')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('备注（可选）：如 macbook-dev'), {
      target: { value: '  macbook-dev  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: '签发新令牌' }));

    await waitFor(() => expect(mocks.issueWebToken).toHaveBeenCalledWith('macbook-dev'));
    await waitFor(() => expect(mocks.listWebTokens).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(fullToken)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '复制新令牌' }));
    expect(mocks.writeText).toHaveBeenCalledWith(fullToken);
    fireEvent.click(screen.getByRole('button', { name: '隐藏新令牌' }));
    expect(screen.queryByText(fullToken)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '查看新令牌' }));
    expect(await screen.findByText(fullToken)).toBeTruthy();
  });

  it('reveals, hides, and copies a historical token', async () => {
    const fullToken = 'metabot_revealed_token_123456';
    mocks.listWebTokens.mockResolvedValue([activeToken]);
    renderCli();
    expect(await screen.findByText(activeToken.maskedToken)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '查看令牌 cred-active' }));
    await waitFor(() => expect(mocks.revealWebToken).toHaveBeenCalledWith('cred-active'));
    expect(await screen.findByText(fullToken)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '复制令牌 cred-active' }));
    expect(mocks.writeText).toHaveBeenCalledWith(fullToken);
    fireEvent.click(screen.getByRole('button', { name: '隐藏令牌 cred-active' }));
    expect(screen.queryByText(fullToken)).toBeNull();
    expect(screen.getByText(activeToken.maskedToken)).toBeTruthy();
  });

  it('requires confirmation before revoking an active token and refreshes the list', async () => {
    mocks.listWebTokens.mockResolvedValueOnce([activeToken]).mockResolvedValue([]);
    renderCli();
    expect(await screen.findByText(activeToken.maskedToken)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '吊销令牌 cred-active' }));
    expect(screen.getByRole('dialog', { name: '吊销令牌' })).toBeTruthy();
    expect(mocks.revokeWebToken).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认吊销' }));

    await waitFor(() => expect(mocks.revokeWebToken).toHaveBeenCalledWith('cred-active'));
    await waitFor(() => expect(mocks.listWebTokens).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('dialog', { name: '吊销令牌' })).toBeNull();
    expect(mocks.toast).toHaveBeenCalledWith('令牌已吊销');
  });

  it('clears the issued token when that credential is revoked', async () => {
    mocks.listWebTokens.mockResolvedValueOnce([]).mockResolvedValueOnce([activeToken]).mockResolvedValue([]);
    renderCli();
    expect(await screen.findByText('暂无令牌')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '签发新令牌' }));
    expect(await screen.findByRole('button', { name: '复制新令牌' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '吊销令牌 cred-active' }));
    fireEvent.click(screen.getByRole('button', { name: '确认吊销' }));
    await waitFor(() => expect(mocks.revokeWebToken).toHaveBeenCalledWith('cred-active'));
    await waitFor(() => expect(screen.queryByRole('button', { name: '复制新令牌' })).toBeNull());
    expect(screen.queryByText('metabot_new_token_1234567890')).toBeNull();
  });

  it('does not offer reveal for legacy tokens', async () => {
    mocks.listWebTokens.mockResolvedValue([{ ...activeToken, revealable: false }]);
    renderCli();

    expect(await screen.findByText('旧令牌不可恢复，请签发新令牌')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '查看令牌 cred-active' })).toBeNull();
    expect(mocks.revealWebToken).not.toHaveBeenCalled();
  });

  it('keeps the installer available when token history fails to load', async () => {
    mocks.listWebTokens.mockRejectedValue(new Error('network'));
    renderCli();

    expect((await screen.findByRole('alert')).textContent).toContain('令牌列表加载失败，请稍后重试');
    expect(screen.getByRole('button', { name: '复制安装命令' })).toBeTruthy();
    expect(screen.getByText('metabot agents whoami')).toBeTruthy();
  });

  it('reports reveal and revoke API failures', async () => {
    mocks.listWebTokens.mockResolvedValue([activeToken]);
    mocks.revealWebToken.mockRejectedValue(new Error('reveal failed'));
    mocks.revokeWebToken.mockRejectedValue(new Error('revoke failed'));
    renderCli();
    expect(await screen.findByText(activeToken.maskedToken)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '查看令牌 cred-active' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('令牌查看失败，请重试'));
    fireEvent.click(screen.getByRole('button', { name: '吊销令牌 cred-active' }));
    fireEvent.click(screen.getByRole('button', { name: '确认吊销' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('令牌吊销失败，请重试'));
    expect(screen.getByRole('dialog', { name: '吊销令牌' })).toBeTruthy();
  });
});
