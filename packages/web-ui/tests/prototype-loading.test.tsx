// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router';
import FolderTree from '../src/prototype/components/shared/FolderTree';
import { routeTransitionKey } from '../src/prototype/components/Layout';
import Home from '../src/prototype/pages/Home';
import { backgroundSectionOrder, RealDataProvider, routeDataKey, useRealData } from '../src/prototype/data/real-data';
import type { FolderNode } from '../src/prototype/data/mock';
import { cappedStagger } from '../src/prototype/lib/motion';
import { ApiError, api, type DocumentFull, type DocumentSummary, type SkillSummary } from '../src/lib/api';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const TREE: FolderNode[] = [
  {
    name: 'floodsung@xvirobotics.com',
    path: '/users/floodsung@xvirobotics.com',
    count: 3,
    children: [
      {
        name: 'MetaBot',
        path: '/users/floodsung@xvirobotics.com/MetaBot',
        count: 2,
        children: [
          {
            name: 'Core',
            path: '/users/floodsung@xvirobotics.com/MetaBot/Core',
            count: 1,
          },
        ],
      },
    ],
  },
  {
    name: 'other@xvirobotics.com',
    path: '/users/other@xvirobotics.com',
    count: 1,
    children: [
      {
        name: 'Hidden',
        path: '/users/other@xvirobotics.com/Hidden',
        count: 1,
      },
    ],
  },
];

function DataProbe() {
  const { documents, loading, skills } = useRealData();
  return (
    <div>
      <span data-testid="loading">{String(loading)}</span>
      <span data-testid="skills">{skills.length}</span>
      <span data-testid="documents">{documents.length}</span>
    </div>
  );
}

function MemoryDocumentsProbe() {
  const { documents } = useRealData();
  return <div data-testid="memory-paths">{documents.map((doc) => doc.path).join('\n')}</div>;
}

function mockShellData() {
  vi.spyOn(api, 'whoami').mockResolvedValue({
    botName: 'metabot',
    ownerName: 'floodsung@xvirobotics.com',
    role: 'admin',
    authSource: 'web',
    credentialId: 'dev',
    memoryPublic: false,
  });
  vi.spyOn(api, 'listSkills').mockResolvedValue({ skills: [] });
  vi.spyOn(api, 'listAgents').mockResolvedValue({ agents: [] });
  vi.spyOn(api, 'health').mockResolvedValue({ ok: true, uptime: 1, version: 'dev' });
}

describe('prototype progressive loading', () => {
  it('starts the current workspace request before unrelated background data', () => {
    expect(backgroundSectionOrder('/t5t')).toEqual(['t5t', 'chat', 'memory']);
    expect(backgroundSectionOrder('/t5t/humanoid-foundation')).toEqual(['t5t', 'chat', 'memory']);
    expect(backgroundSectionOrder('/memory/users/tester')).toEqual(['memory']);
    expect(backgroundSectionOrder('/')).toEqual([]);
    expect(backgroundSectionOrder('/users')).toEqual(['memory']);
    expect(backgroundSectionOrder('/chat')).toEqual([]);
    expect(backgroundSectionOrder('/agents')).toEqual([]);
    expect(backgroundSectionOrder('/skills')).toEqual([]);
    expect(backgroundSectionOrder('/cli')).toEqual([]);
    expect(routeDataKey('/')).toBe('pm');
    expect(routeDataKey('/agents')).toBe('shell');
    expect(routeDataKey('/skills/metabot')).toBe('shell');
    expect(routeDataKey('/t5t/project')).toBe('t5t');
    expect(routeDataKey('/memory/users/tester/doc')).toBe('memory');
  });

  it('publishes Skills before the bounded Memory preview finishes', async () => {
    let resolveDocuments!: (value: { documents: DocumentSummary[] }) => void;
    const documentsPromise = new Promise<{ documents: DocumentSummary[] }>((resolve) => {
      resolveDocuments = resolve;
    });
    const skill: SkillSummary = {
      id: 'skill-1',
      name: 'metabot',
      description: 'MetaBot CLI',
      version: 1,
      author: 'tester',
      visibility: 'published',
      contentHash: 'hash',
      tags: [],
      publishedAt: '2026-08-04T00:00:00.000Z',
      updatedAt: '2026-08-04T00:00:00.000Z',
    };

    vi.spyOn(api, 'whoami').mockResolvedValue({
      botName: 'metabot',
      ownerName: 'floodsung@xvirobotics.com',
      role: 'admin',
      authSource: 'web',
      credentialId: 'dev',
      memoryPublic: false,
    });
    vi.spyOn(api, 'listSkills').mockResolvedValue({ skills: [skill] });
    vi.spyOn(api, 'listAgents').mockResolvedValue({ agents: [] });
    vi.spyOn(api, 'health').mockResolvedValue({ ok: true, uptime: 1, version: 'dev' });
    const listRecent = vi.spyOn(api, 'listDocuments').mockReturnValue(documentsPromise);
    const listAll = vi.spyOn(api, 'listAllDocuments').mockResolvedValue({ documents: [] });
    vi.spyOn(api, 'folderTree').mockResolvedValue({
      id: 'root',
      name: 'Root',
      path: '/',
      document_count: 0,
      children: [],
    });
    vi.spyOn(api, 'getT5tBoard').mockResolvedValue({
      generatedAt: '2026-08-04T00:00:00.000Z',
      projects: [],
      recentEntries: [],
      anomalies: [],
    });
    vi.spyOn(api, 'listChatConversations').mockResolvedValue({ conversations: [] });

    render(
      <MemoryRouter initialEntries={['/memory']}>
        <RealDataProvider>
          <DataProbe />
        </RealDataProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByTestId('skills').textContent).toBe('1'));
    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(screen.getByTestId('documents').textContent).toBe('0');
    expect(listRecent).toHaveBeenCalledWith(100, 0);
    expect(listAll).not.toHaveBeenCalled();

    resolveDocuments({
      documents: [
        {
          id: 'doc-1',
          title: 'Core notes',
          folder_id: 'folder-1',
          path: '/users/floodsung@xvirobotics.com/MetaBot/Core/notes',
          content_type: 'text/markdown',
          tags: [],
          created_by: 'tester',
          created_at: '2026-08-04T00:00:00.000Z',
          updated_at: '2026-08-04T00:00:00.000Z',
        },
      ],
    });
    await waitFor(() => expect(screen.getByTestId('documents').textContent).toBe('1'));
  });

  it('loads complete favorites separately from the bounded homepage recent-documents preview', async () => {
    mockShellData();
    const recent: DocumentSummary = {
      id: 'recent-1',
      title: 'Recent document',
      folder_id: 'folder-1',
      path: '/users/tester/recent',
      content_type: 'text/markdown',
      tags: [],
      created_by: 'tester',
      created_at: '2026-08-04T00:00:00.000Z',
      updated_at: '2026-08-04T00:00:00.000Z',
      starred: false,
    };
    const oldFavorite: DocumentSummary = {
      id: 'favorite-older-than-preview',
      title: 'Old Favorite',
      folder_id: 'folder-2',
      path: '/users/tester/old-favorite',
      content_type: 'text/markdown',
      tags: [],
      created_by: 'tester',
      created_at: '2025-01-01T00:00:00.000Z',
      updated_at: '2025-01-01T00:00:00.000Z',
      starred: true,
      starred_at: '2026-08-03T00:00:00.000Z',
    };
    vi.spyOn(api, 'listDocuments').mockResolvedValue({ documents: [recent] });
    const listFavorites = vi.spyOn(api, 'listFavoriteDocuments').mockResolvedValue({ documents: [oldFavorite] });
    vi.spyOn(api, 'folderTree').mockResolvedValue({
      id: 'root',
      name: '/',
      path: '/',
      document_count: 5931,
      children: [],
    });
    vi.spyOn(api, 'getT5tBoard').mockResolvedValue({
      generatedAt: '2026-08-04T00:00:00.000Z',
      projects: [],
      recentEntries: [],
      anomalies: [],
    });
    vi.spyOn(api, 'listChatConversations').mockResolvedValue({ conversations: [] });
    const user = userEvent.setup();

    render(
      <MemoryRouter initialEntries={['/memory']}>
        <RealDataProvider>
          <Home />
        </RealDataProvider>
      </MemoryRouter>,
    );

    await screen.findByText('我的收藏 (1)');
    expect(screen.queryByText(oldFavorite.title)).toBeNull();
    await user.click(screen.getByRole('button', { name: '已收藏 ★' }));

    expect(await screen.findByText(oldFavorite.title)).toBeTruthy();
    expect(screen.queryByText(recent.title)).toBeNull();
    expect(listFavorites).toHaveBeenCalled();
  });

  it('resolves a direct Memory document before loading only its folder siblings', async () => {
    mockShellData();
    const target: DocumentFull = {
      id: 'doc-target',
      title: 'Temporary Minimax transfer',
      folder_id: 'owner-folder',
      path: '/users/floodsung@xvirobotics.com/temporary-minimax-h3-transfer-84b40126',
      content_type: 'text/html',
      tags: [],
      created_by: 'floodsung@xvirobotics.com',
      created_at: '2026-08-05T00:00:00.000Z',
      updated_at: '2026-08-05T00:00:00.000Z',
      content: '<video controls></video>',
      collaborators: [],
    };
    const getDocument = vi.spyOn(api, 'getDocument').mockResolvedValue(target);
    const listFolder = vi.spyOn(api, 'listDocumentsByFolder').mockResolvedValue({ documents: [target] });
    const listRecent = vi.spyOn(api, 'listDocuments').mockResolvedValue({ documents: [] });
    const listAllFolder = vi.spyOn(api, 'listAllDocumentsByFolder').mockResolvedValue({ documents: [] });
    const listPrefix = vi.spyOn(api, 'listAllDocumentsByPrefix').mockResolvedValue({ documents: [] });
    vi.spyOn(api, 'folderTree').mockResolvedValue({
      id: 'root',
      name: '/',
      path: '/',
      document_count: 0,
      children: [],
    });

    render(
      <MemoryRouter initialEntries={[`/memory${target.path}`]}>
        <RealDataProvider>
          <MemoryDocumentsProbe />
        </RealDataProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByTestId('memory-paths').textContent).toContain(target.path));
    await waitFor(() => expect(listFolder).toHaveBeenCalledWith('owner-folder', 100, 0));
    expect(getDocument).toHaveBeenCalledWith(target.path);
    expect(getDocument.mock.invocationCallOrder[0]).toBeLessThan(listFolder.mock.invocationCallOrder[0]);
    expect(listRecent).not.toHaveBeenCalled();
    expect(listAllFolder).not.toHaveBeenCalled();
    expect(listPrefix).not.toHaveBeenCalled();
  });

  it('loads a direct folder by id after the exact-document probe returns 404', async () => {
    mockShellData();
    const folderPath = '/users/floodsung@xvirobotics.com/reports';
    const folderDoc: DocumentSummary = {
      id: 'report-1',
      title: 'Report',
      folder_id: 'reports-folder',
      path: `${folderPath}/report`,
      content_type: 'text/markdown',
      tags: [],
      created_by: 'floodsung@xvirobotics.com',
      created_at: '2026-08-05T00:00:00.000Z',
      updated_at: '2026-08-05T00:00:00.000Z',
    };
    vi.spyOn(api, 'getDocument').mockRejectedValue(new ApiError(404, 'document_not_found'));
    const listFolder = vi.spyOn(api, 'listDocumentsByFolder').mockResolvedValue({ documents: [folderDoc] });
    const listAllFolder = vi.spyOn(api, 'listAllDocumentsByFolder').mockResolvedValue({ documents: [] });
    const listPrefix = vi.spyOn(api, 'listAllDocumentsByPrefix').mockResolvedValue({ documents: [] });
    vi.spyOn(api, 'folderTree').mockResolvedValue({
      id: 'root',
      name: '/',
      path: '/',
      document_count: 0,
      children: [
        {
          id: 'users-folder',
          name: 'users',
          path: '/users',
          document_count: 0,
          children: [
            {
              id: 'owner-folder',
              name: 'floodsung@xvirobotics.com',
              path: '/users/floodsung@xvirobotics.com',
              document_count: 0,
              children: [
                {
                  id: 'reports-folder',
                  name: 'reports',
                  path: folderPath,
                  document_count: 1,
                  children: [],
                },
              ],
            },
          ],
        },
      ],
    });

    render(
      <MemoryRouter initialEntries={[`/memory${folderPath}`]}>
        <RealDataProvider>
          <MemoryDocumentsProbe />
        </RealDataProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByTestId('memory-paths').textContent).toContain(folderDoc.path));
    expect(listFolder).toHaveBeenCalledWith('reports-folder', 100, 0);
    expect(listAllFolder).not.toHaveBeenCalled();
    expect(listPrefix).not.toHaveBeenCalled();
  });
});

describe('prototype FolderTree selection', () => {
  it('opens every ancestor when a nested selected path arrives', async () => {
    const { rerender } = render(
      <MemoryRouter>
        <FolderTree nodes={TREE} selectedPath="/users/floodsung@xvirobotics.com" />
      </MemoryRouter>,
    );
    expect(screen.queryByText('Core/')).toBeNull();
    expect(screen.queryByText('Hidden/')).toBeNull();

    rerender(
      <MemoryRouter>
        <FolderTree nodes={TREE} selectedPath="/users/floodsung@xvirobotics.com/MetaBot/Core" />
      </MemoryRouter>,
    );

    expect(await screen.findByText('MetaBot/')).toBeTruthy();
    expect(await screen.findByText('Core/')).toBeTruthy();
    expect(screen.queryByText('Hidden/')).toBeNull();
  });
});

describe('prototype route transitions', () => {
  it('keeps nested Memory navigation inside the mounted workspace', () => {
    expect(routeTransitionKey('/memory')).toBe('memory');
    expect(routeTransitionKey('/memory/users/floodsung@xvirobotics.com')).toBe('memory');
    expect(routeTransitionKey('/memory/users/floodsung@xvirobotics.com/MetaBot/Core/notes')).toBe('memory');
    expect(routeTransitionKey('/skills/metabot')).toBe('skills');
    expect(routeTransitionKey('/agents')).toBe('agents');
    expect(routeTransitionKey('/')).toBe('home');
  });
});

describe('prototype T5T rendering', () => {
  it('caps large-list entrance delays so the tail never waits for seconds', () => {
    expect(cappedStagger(0)).toBe(0);
    expect(cappedStagger(12)).toBeCloseTo(0.18);
    expect(cappedStagger(142)).toBeCloseTo(0.18);
  });
});
