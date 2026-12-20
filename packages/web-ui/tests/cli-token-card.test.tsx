// @vitest-environment jsdom
import './helpers/radix-stubs';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IssueTokenResponse } from '../src/lib/api';
import { CliTokenCard, CLI_ROOT_URL } from '../src/components/cli/CliTokenCard';
import { ToastProvider } from '../src/ui/Toast';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const FIRST: IssueTokenResponse = {
  token: 'tok-first',
  botName: 'alice@x.com',
  credentialId: 'cred-1',
  rotatedFrom: 0,
};

const SECOND: IssueTokenResponse = {
  token: 'tok-second',
  botName: 'alice@x.com',
  credentialId: 'cred-2',
  rotatedFrom: 0,
};

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  return writeText;
}

function renderCard(issueToken: () => Promise<IssueTokenResponse>) {
  return render(
    <ToastProvider>
      <CliTokenCard issueToken={issueToken} />
    </ToastProvider>,
  );
}

describe('CliTokenCard', () => {
  it('issues a token and shows the .env block, install one-liner and reveal reminder', async () => {
    const issueToken = vi.fn().mockResolvedValue(FIRST);
    renderCard(issueToken);

    fireEvent.click(screen.getByRole('button', { name: 'Generate token' }));

    expect(await screen.findAllByText(/METABOT_CORE_TOKEN=tok-first/)).toBeTruthy();
    expect(issueToken).toHaveBeenCalledTimes(1);
    expect(screen.getByText(`METABOT_CORE_URL=${CLI_ROOT_URL}`, { exact: false })).toBeTruthy();
    expect(screen.getByText(/curl -fsSL .*\/cli\/install\.sh/)).toBeTruthy();
    expect(screen.getByText(/reveal it again/)).toBeTruthy();
    expect(screen.getByText('alice@x.com')).toBeTruthy();
    expect(screen.getByText('cred-1')).toBeTruthy();
    expect(screen.queryByText(/prior token/)).toBeNull();
  });

  it('copies the .env block and the install one-liner with their own buttons', async () => {
    const writeText = stubClipboard();
    renderCard(vi.fn().mockResolvedValue(FIRST));
    fireEvent.click(screen.getByRole('button', { name: 'Generate token' }));
    await screen.findAllByText(/METABOT_CORE_TOKEN=tok-first/);

    fireEvent.click(screen.getByRole('button', { name: 'Copy .env block' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(`METABOT_CORE_URL=${CLI_ROOT_URL}\nMETABOT_CORE_TOKEN=tok-first`);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Copy install one-liner' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        `curl -fsSL ${CLI_ROOT_URL}/cli/install.sh | METABOT_CORE_TOKEN=tok-first bash`,
      );
    });
  });

  it('issues another token directly without a rotation confirmation', async () => {
    const issueToken = vi.fn().mockResolvedValueOnce(FIRST).mockResolvedValueOnce(SECOND);
    renderCard(issueToken);

    fireEvent.click(screen.getByRole('button', { name: 'Generate token' }));
    await screen.findAllByText(/tok-first/);
    fireEvent.click(screen.getByRole('button', { name: 'Issue another token' }));

    expect(await screen.findAllByText(/METABOT_CORE_TOKEN=tok-second/)).toBeTruthy();
    expect(issueToken).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/prior token/)).toBeNull();
  });

  it('shows what/why/how plus retry when issuing fails', async () => {
    const issueToken = vi
      .fn()
      .mockRejectedValueOnce(new Error('503 web_token_unavailable'))
      .mockResolvedValueOnce(FIRST);
    renderCard(issueToken);

    fireEvent.click(screen.getByRole('button', { name: 'Generate token' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/503 web_token_unavailable/)).toBeTruthy();
    expect(screen.getByText(/nothing changed/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findAllByText(/METABOT_CORE_TOKEN=tok-first/)).toBeTruthy();
    expect(issueToken).toHaveBeenCalledTimes(2);
  });
});
