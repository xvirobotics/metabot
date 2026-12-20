// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InstallCommandButton } from '../src/components/skills/InstallCommandButton';
import { ReferencesSection } from '../src/components/skills/ReferencesSection';
import { SKILL_INSTALL_COMMAND } from '../src/components/skills/skill-utils';
import { ToastProvider } from '../src/ui/Toast';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(window.navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
  return writeText;
}

describe('skill install command', () => {
  it('is the real CLI command, not the retired mh install', () => {
    // Verified against `./bin/metabot skills --help`.
    expect(SKILL_INSTALL_COMMAND('pdf')).toBe('metabot skills install pdf');
    expect(SKILL_INSTALL_COMMAND('pdf')).not.toContain('mh install');
  });
});

describe('InstallCommandButton', () => {
  it('copies the install command and confirms with a toast', async () => {
    const writeText = stubClipboard();
    render(
      <ToastProvider>
        <InstallCommandButton name="pdf" />
      </ToastProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copy install command for pdf' }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('metabot skills install pdf');
    });
    expect(await screen.findByText(/Install command copied/)).toBeTruthy();
  });

  it('shows the exact command text next to the button', () => {
    render(
      <ToastProvider>
        <InstallCommandButton name="slides" />
      </ToastProvider>,
    );
    expect(screen.getByText('metabot skills install slides')).toBeTruthy();
  });
});

describe('ReferencesSection', () => {
  it('lists bundle files and expands file contents on click', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () =>
        JSON.stringify({
          name: 'pdf',
          version: 3,
          files: [{ path: 'references/schema.md', content: '# schema\nbody' }],
        }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<ReferencesSection name="pdf" version={3} />);

    expect(await screen.findByText('references/schema.md')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/skills/pdf/references',
      expect.objectContaining({ credentials: 'include' }),
    );

    fireEvent.click(screen.getByRole('button', { name: /references\/schema\.md/ }));
    expect(await screen.findByText(/# schema/)).toBeTruthy();
  });

  it('hides the section entirely on 404 no_references', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: async () => JSON.stringify({ error: 'no_references' }),
      }),
    );

    const { container } = render(<ReferencesSection name="pdf" />);
    await waitFor(() => {
      expect(container.firstChild).toBeNull();
    });
  });

  it('shows what/why/how with a working retry when the fetch fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        text: async () => JSON.stringify({ error: 'references_corrupt' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({ name: 'pdf', version: 3, files: [{ path: 'a.md', content: 'x' }] }),
      });
    vi.stubGlobal('fetch', fetchMock);

    render(<ReferencesSection name="pdf" />);

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(/500 references_corrupt/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('a.md')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
