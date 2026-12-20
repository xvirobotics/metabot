// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router';
import DocReader from '../src/prototype/components/memory/DocReader';
import MarkdownView from '../src/prototype/components/memory/MarkdownView';
import type { MemoryDoc } from '../src/prototype/data/mock';
import { ShellContext } from '../src/prototype/lib/shell';
import Memory, { memoryGridClass } from '../src/prototype/pages/Memory';
import { api } from '../src/lib/api';

vi.mock('../src/prototype/data/real-data', () => ({
  useRealData: () => ({
    currentUser: { email: 'tester@xvirobotics.com' },
    documents: [
      {
        id: 'doc-1',
        title: 'A centered note',
        path: '/users/tester@xvirobotics.com/a-centered-note',
        contentType: 'md',
        tags: [],
        updatedAt: '2026-08-04T08:00:00Z',
        starred: false,
        author: 'tester',
      },
    ],
    memoryTree: [
      {
        name: 'users',
        path: '/users',
        count: 1,
        children: [
          {
            name: 'tester@xvirobotics.com',
            path: '/users/tester@xvirobotics.com',
            count: 1,
          },
        ],
      },
    ],
    refreshMemory: vi.fn(),
    toggleStar: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const doc: MemoryDoc = {
  id: 'doc-1',
  title: 'A centered note',
  path: '/users/tester@xvirobotics.com/a-centered-note',
  contentType: 'md',
  tags: [],
  updatedAt: '2026-08-04T08:00:00Z',
  starred: false,
  author: 'tester',
};

describe('MetaMemory reading layout', () => {
  it('copies a complete encoded link from the production document reader', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const linkedDoc = { ...doc, path: '/users/tester@xvirobotics.com/可靠性 报告 #1?100%' };
    vi.spyOn(api, 'getDocument').mockResolvedValue({
      id: linkedDoc.id,
      title: linkedDoc.title,
      folder_id: 'folder-1',
      path: linkedDoc.path,
      content_type: 'text/markdown',
      tags: [],
      created_by: linkedDoc.author,
      created_at: linkedDoc.updatedAt,
      updated_at: linkedDoc.updatedAt,
      content: 'A readable paragraph.',
      collaborators: [],
    });

    render(
      <MemoryRouter>
        <DocReader doc={linkedDoc} siblings={[linkedDoc]} starred={false} onToggleStar={vi.fn()} />
      </MemoryRouter>,
    );
    await userEvent.click(screen.getByRole('button', { name: '复制完整链接' }));

    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/memory/users/tester@xvirobotics.com/%E5%8F%AF%E9%9D%A0%E6%80%A7%20%E6%8A%A5%E5%91%8A%20%231%3F100%25`,
    );
  });

  it('opens an OAuth-over-encoded complete link in the production Memory route', async () => {
    vi.spyOn(api, 'getDocument').mockResolvedValue({
      id: doc.id,
      title: doc.title,
      folder_id: 'folder-1',
      path: doc.path,
      content_type: 'text/markdown',
      tags: [],
      created_by: doc.author,
      created_at: doc.updatedAt,
      updated_at: doc.updatedAt,
      content: 'A readable paragraph.',
      collaborators: [],
    });
    render(
      <ShellContext.Provider
        value={{
          sidebarCollapsed: false,
          toggleSidebar: vi.fn(),
          setSidebarCollapsed: vi.fn(),
          openPalette: vi.fn(),
          openHelp: vi.fn(),
        }}
      >
        <MemoryRouter initialEntries={['/memory/users/tester%2540xvirobotics.com/a-centered-note']}>
          <Routes>
            <Route path="/memory/*" element={<Memory />} />
          </Routes>
        </MemoryRouter>
      </ShellContext.Provider>,
    );

    expect(await screen.findByRole('heading', { name: 'A centered note' })).not.toBeNull();
  });

  it('maps unified explorer states to spacious desktop grid widths', () => {
    expect(memoryGridClass(false)).toBe('lg:grid-cols-[264px_minmax(0,1fr)]');
    expect(memoryGridClass(true)).toBe('lg:grid-cols-[40px_minmax(0,1fr)]');
    expect(memoryGridClass(true, true)).toBe('lg:grid-cols-[0px_minmax(0,1fr)]');
  });

  it('exposes one-click enter and exit reading mode from the document header', async () => {
    vi.spyOn(api, 'getDocument').mockResolvedValue({
      id: doc.id,
      title: doc.title,
      folder_id: 'folder-1',
      path: doc.path,
      content_type: 'text/markdown',
      tags: [],
      created_by: doc.author,
      created_at: doc.updatedAt,
      updated_at: doc.updatedAt,
      content: 'A readable paragraph.',
      collaborators: [],
    });
    const onToggle = vi.fn();
    const { rerender } = render(
      <MemoryRouter>
        <DocReader doc={doc} siblings={[doc]} starred={false} onToggleStar={vi.fn()} onToggleReadingMode={onToggle} />
      </MemoryRouter>,
    );

    await screen.findByText('A readable paragraph.');
    await userEvent.click(screen.getByRole('button', { name: '进入阅读模式' }));
    expect(onToggle).toHaveBeenCalledOnce();

    rerender(
      <MemoryRouter>
        <DocReader
          doc={doc}
          siblings={[doc]}
          starred={false}
          onToggleStar={vi.fn()}
          readingMode
          onToggleReadingMode={onToggle}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: '退出阅读模式' })).not.toBeNull();
  });

  it('uses a centered Medium-like measure and comfortable body typography', () => {
    const { container } = render(<MarkdownView markdown="A readable paragraph." />);
    const wrapper = container.firstElementChild as HTMLElement;
    const paragraph = container.querySelector('p') as HTMLElement;
    expect(wrapper.className).toContain('mx-auto');
    expect(wrapper.className).toContain('max-w-[720px]');
    expect(paragraph.className).toContain('text-[16px]');
    expect(paragraph.className).toContain('leading-[1.85]');
  });

  it('collapses both Memory rails and the app sidebar in one click', async () => {
    vi.spyOn(api, 'getDocument').mockResolvedValue({
      id: doc.id,
      title: doc.title,
      folder_id: 'folder-1',
      path: doc.path,
      content_type: 'text/markdown',
      tags: [],
      created_by: doc.author,
      created_at: doc.updatedAt,
      updated_at: doc.updatedAt,
      content: 'A readable paragraph.',
      collaborators: [],
    });
    const setSidebarCollapsed = vi.fn();
    render(
      <ShellContext.Provider
        value={{
          sidebarCollapsed: false,
          toggleSidebar: vi.fn(),
          setSidebarCollapsed,
          openPalette: vi.fn(),
          openHelp: vi.fn(),
        }}
      >
        <MemoryRouter initialEntries={[`/memory${doc.path}`]}>
          <Routes>
            <Route path="/memory/*" element={<Memory />} />
          </Routes>
        </MemoryRouter>
      </ShellContext.Provider>,
    );

    await userEvent.click(await screen.findByRole('button', { name: '进入阅读模式' }));
    expect(setSidebarCollapsed).toHaveBeenCalledWith(true);
    expect(screen.queryByRole('button', { name: '展开导航' })).toBeNull();
    expect(screen.queryByRole('separator', { name: '拖拽调整导航栏宽度' })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: '退出阅读模式' }));
    expect(setSidebarCollapsed).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: '收起导航' })).not.toBeNull();
    expect(screen.getByRole('separator', { name: '拖拽调整导航栏宽度' })).not.toBeNull();
  });
});
