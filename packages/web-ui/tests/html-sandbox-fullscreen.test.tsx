// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import HtmlSandbox, { useHtmlFullscreen } from '../src/prototype/components/memory/HtmlSandbox';
import type { MemoryDoc } from '../src/prototype/data/mock';
import { api } from '../src/lib/api';
import { HTML_DOC_DATA_MESSAGE, HTML_DOC_DOWNLOAD_MESSAGE, HTML_DOC_REQUEST_DATA_MESSAGE } from '../src/lib/render-html';

const DOC: MemoryDoc = {
  id: 'video-doc',
  title: 'Video document',
  path: '/users/tester/video-document',
  contentType: 'html',
  tags: [],
  updatedAt: '2026-08-05T00:00:00.000Z',
  starred: false,
  author: 'tester',
};

function TestReader() {
  const { frameShellRef, fullscreen, toggleFullscreen } = useHtmlFullscreen();
  return (
    <div>
      <div>
        <button type="button">收藏</button>
        {!fullscreen && (
          <button type="button" aria-label="全屏查看" aria-pressed="false" onClick={() => void toggleFullscreen()}>
            全屏查看
          </button>
        )}
      </div>
      <HtmlSandbox
        doc={DOC}
        frameShellRef={frameShellRef}
        fullscreen={fullscreen}
        toggleFullscreen={toggleFullscreen}
      />
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as HTMLElement & { requestFullscreen?: () => Promise<void> }).requestFullscreen;
  Reflect.deleteProperty(URL, 'createObjectURL');
});

describe('HtmlSandbox fullscreen video', () => {
  it('places the fullscreen action next to the favorite action in the reader header', () => {
    render(<TestReader />);

    const favorite = screen.getByRole('button', { name: '收藏' });
    const fullscreen = screen.getByRole('button', { name: '全屏查看' });
    expect(favorite.compareDocumentPosition(fullscreen) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(fullscreen.parentElement).toBe(favorite.parentElement);
    expect(fullscreen.parentElement?.querySelector('iframe')).toBeNull();
  });

  it('loads the document via the raw content URL instead of srcDoc', () => {
    render(<TestReader />);

    const frame = screen.getByTitle('Video document') as HTMLIFrameElement;
    expect(frame.src).toContain('/api/memory/documents/video-doc/content.html');
    expect(frame.srcdoc ?? '').toBe('');
  });

  it('grants the sandboxed video frame native fullscreen permission', () => {
    render(<TestReader />);

    const frame = screen.getByTitle('Video document');
    expect(frame.getAttribute('allow')).toBe('fullscreen');
    expect(frame.hasAttribute('allowfullscreen')).toBe(true);
  });

  it('uses the current frame instead of opening a disposable blob tab', async () => {
    const requestFullscreen = vi.fn(async () => undefined);
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value: requestFullscreen,
    });
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const createObjectURL = vi.fn(() => 'blob:should-not-be-used');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });

    render(<TestReader />);
    await userEvent.click(screen.getByRole('button', { name: '全屏查看' }));

    expect(requestFullscreen).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(await screen.findByRole('button', { name: '退出全屏' })).not.toBeNull();
  });

  it('loads only the companion report data through the parent reader', async () => {
    const getDocument = vi.spyOn(api, 'getDocument').mockResolvedValue({ content: '{"rows":[]}' } as never);
    render(<TestReader />);
    const frame = screen.getByTitle('Video document');
    const frameWindow = frame.contentWindow!;
    const postMessage = vi.spyOn(frameWindow, 'postMessage');

    fireEvent(
      window,
      new MessageEvent('message', {
        source: frameWindow,
        data: { type: HTML_DOC_REQUEST_DATA_MESSAGE, requestId: 'report-data' },
      }),
    );

    await waitFor(() => {
      expect(getDocument).toHaveBeenCalledWith('/users/tester/video-document-report-data');
      expect(postMessage).toHaveBeenCalledWith(
        { type: HTML_DOC_DATA_MESSAGE, requestId: 'report-data', content: '{"rows":[]}' },
        '*',
      );
    });
  });

  it('downloads iframe-provided content through the parent reader', async () => {
    let downloadedBlob: Blob | undefined;
    const createObjectURL = vi.fn((blob: Blob) => {
      downloadedBlob = blob;
      return 'blob:download';
    });
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    render(<TestReader />);
    const frame = screen.getByTitle('Video document');

    fireEvent(
      window,
      new MessageEvent('message', {
        source: frame.contentWindow,
        data: {
          type: HTML_DOC_DOWNLOAD_MESSAGE,
          name: '../trajectory.json',
          content: '{"ok":true}\n',
          mediaType: 'application/json',
        },
      }),
    );

    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(downloadedBlob?.type).toBe('application/json');
    expect(await downloadedBlob?.text()).toBe('{"ok":true}\n');
  });

  it('falls back to an in-page overlay and exits it with Escape', async () => {
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      configurable: true,
      value: vi.fn(async () => {
        throw new Error('blocked by webview');
      }),
    });

    render(<TestReader />);
    await userEvent.click(screen.getByRole('button', { name: '全屏查看' }));
    expect(await screen.findByRole('button', { name: '退出全屏' })).not.toBeNull();

    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.getByRole('button', { name: '全屏查看' })).not.toBeNull());
  });
});
