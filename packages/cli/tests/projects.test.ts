import { describe, expect, it, vi } from 'vitest';
import { run, type ProjectsClient } from '../src/projects.js';

function mockClient(): ProjectsClient & {
  getMock: ReturnType<typeof vi.fn>;
  postMock: ReturnType<typeof vi.fn>;
  patchMock: ReturnType<typeof vi.fn>;
} {
  const getMock = vi.fn();
  const postMock = vi.fn();
  const patchMock = vi.fn();
  return {
    cfg: { url: 'http://127.0.0.1:9200', token: 'tok', source: 'env' },
    get: getMock as ProjectsClient['get'],
    post: postMock as ProjectsClient['post'],
    patch: patchMock as ProjectsClient['patch'],
    getMock,
    postMock,
    patchMock,
  };
}

describe('metabot projects CLI', () => {
  it('prints help without requiring a configured token', async () => {
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await run(['--help']);
    expect(out).toHaveBeenCalled();
    out.mockRestore();
  });

  it('registers a project with 3 core paths, intro, progress, and owners', async () => {
    const client = mockClient();
    client.postMock.mockResolvedValue({
      slug: 'vlm-core',
      name: 'Sample VLM',
      status: 'green',
      owners: ['Alice', 'Bob'],
      leaderEmail: null,
      parentSlug: null,
      milestoneSlug: 'milestone-1',
      workstreamName: 'Model',
      gitlabUrl: 'https://github.com/example/vlm',
      dataPath: '/data/vlm',
      docPath: '/users/alice/vlm/readme',
      description: 'Sample multimodal foundation model',
      latestProgress: 'Completed baseline training',
      lastPush: null,
    });

    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    await run(
      [
        'register',
        'vlm-core',
        '--name',
        'Sample VLM',
        '--gitlab',
        'https://github.com/example/vlm',
        '--data',
        '/data/vlm',
        '--doc',
        '/users/alice/vlm/readme',
        '--desc',
        'Sample multimodal foundation model',
        '--progress',
        'Completed baseline training',
        '--workstream',
        'model',
        '--owner',
        'Alice,Bob',
      ],
      client,
    );

    expect(client.postMock).toHaveBeenCalledWith('/api/projects/register', {
      slug: 'vlm-core',
      name: 'Sample VLM',
      gitlabUrl: 'https://github.com/example/vlm',
      dataPath: '/data/vlm',
      docPath: '/users/alice/vlm/readme',
      description: 'Sample multimodal foundation model',
      latestProgress: 'Completed baseline training',
      workstreamSlug: 'model',
      owners: ['Alice', 'Bob'],
    });
    expect(out).toHaveBeenCalled();
    out.mockRestore();
  });

  it('pushes latest progress to /api/projects/:slug/progress', async () => {
    const client = mockClient();
    client.postMock.mockResolvedValue({ project: { slug: 'vlm-core' } });
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

    await run(['push', 'vlm-core', '完成闭环评测', '准备真机联调'], client);
    expect(client.postMock).toHaveBeenCalledWith('/api/projects/vlm-core/progress', {
      items: ['完成闭环评测', '准备真机联调'],
    });
    out.mockRestore();
  });

  it('archives a project with reason', async () => {
    const client = mockClient();
    client.postMock.mockResolvedValue({ slug: 'old-proj' });
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

    await run(['archive', 'old-proj', '--reason', 'completed'], client);
    expect(client.postMock).toHaveBeenCalledWith('/api/projects/old-proj/archive', { reason: 'completed' });
    out.mockRestore();
  });
});
