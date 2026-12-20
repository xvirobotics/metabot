// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pmApi, type MyWorkspaceResponse, type PmMilestoneDetail, type PmMilestoneSummary, type PmProjectSummary } from '../src/lib/pm-api';
import { ToastProvider } from '../src/prototype/components/shared';
import MyWorkspace from '../src/prototype/pages/MyWorkspace';
import Milestones from '../src/prototype/pages/Milestones';
import Projects from '../src/prototype/pages/Projects';
import ProjectTreeHome from '../src/prototype/pages/ProjectTreeHome';

vi.mock('../src/prototype/data/real-data', () => ({
  useRealData: () => ({
    currentUser: { name: 'alice', email: 'alice@example.com', authMethod: 'Bearer Token', whitelisted: true, role: 'admin' },
    documents: [],
    favoriteDocuments: [],
    toggleStar: vi.fn(),
  }),
}));

const sampleProject: PmProjectSummary = {
  slug: 'vlm',
  name: '自研 VLM',
  status: 'yellow',
  stage: 'active',
  priority: 'p1',
  optional: false,
  leaderEmail: 'alice@example.com',
  owners: ['alice@example.com'],
  collaborators: [],
  parentSlug: null,
  order: 0,
  milestoneSlug: 'milestone-1',
  workstreamId: 'ws-milestone-1-model',
  workstreamName: 'Model',
  gitlabUrl: 'https://github.com/example/demo-core',
  dataPath: '/data/datasets/vlm-v2',
  docPath: '/projects/vlm/README',
  description: '自研视觉语言基座模型训练与闭环推理',
  latestProgress: 'Qwen3.5-4B ckpt-600 已上线推理',
  registered: true,
  goal: '达成 20% 未见场景闭环成功率',
  statusText: '已有训练与推理模型；闭环通用性待验证',
  summary: 'Qwen3.5-4B ckpt-600 已上线推理',
  nextStep: '完成固定评测集闭环量化',
  inventoryDate: '2026-10-26',
  killCriteria: null,
  archiveReason: null,
  lastPush: '2026-12-14T10:00:00.000Z',
  lastAuthor: 'alice@xvirobotics.com',
  staleDays: 1,
  isStale: false,
  clickCount: 12,
  lastClickedAt: '2026-12-14T10:00:00.000Z',
  legacyBottleneck: null,
  openBlockersCount: 1,
  blockers: [
    {
      id: 'blk-1',
      projectSlug: 'vlm',
      title: '闭环评测集缺少真实手部遮挡样本',
      severity: 'p0',
      ownerEmail: 'alice@xvirobotics.com',
      status: 'open',
      openedBy: 'alice@xvirobotics.com',
      openedAt: '2026-12-12T10:00:00.000Z',
      resolvedAt: null,
      resolvedBy: null,
      ageDays: 3,
    },
  ],
  evaluators: [],
  evaluatorDone: 1,
  evaluatorTotal: 3,
  kpis: [],
  kpiAvgPct: 55,
  pinnedLinks: [],
  health: {
    score: 64,
    grade: 'risk',
    cadence: 30,
    progress: 16,
    blockers: 13,
    clarity: 15,
    reasons: ['存在 1 个未解决瓶颈'],
  },
  hasT5tRecord: true,
};

const sampleMilestone: PmMilestoneSummary = {
  slug: 'milestone-1',
  name: 'Milestone-1 · 2027 H1',
  timeframe: '2027 H1',
  summary: '五条主线关键交付',
  charterUrl: null,
  inventoryPath: null,
  status: 'active',
  goals: ['2万+合成轨迹'],
  order: 0,
  projectCount: 1,
  healthyCount: 0,
  riskCount: 1,
  openBlockersCount: 1,
  avgHealthScore: 64,
  kpiAvgPct: 40,
  kpis: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
};

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe('PM Web UI v3 pages', () => {
  it('renders MyWorkspace with user projects, blockers, and milestones', async () => {
    const ws: MyWorkspaceResponse = {
      generatedAt: '2026-12-15T00:00:00.000Z',
      user: { email: 'alice@xvirobotics.com', name: 'alice', role: 'admin' },
      summary: {
        myProjectsCount: 1,
        ownedCount: 1,
        openBlockersCount: 1,
        staleProjectsCount: 0,
        pushes7d: 3,
        myAgentsOnline: 2,
        myAgentsTotal: 3,
      },
      myProjects: [sampleProject],
      attentionItems: [
        {
          kind: 'blocker',
          projectSlug: 'vlm',
          projectName: '自研 VLM',
          severity: 'high',
          detail: '[P0] 闭环评测集缺少真实手部遮挡样本 (3d)',
          timestamp: '2026-12-12T10:00:00.000Z',
        },
      ],
      recentEntries: [],
      milestones: [sampleMilestone],
    };

    vi.spyOn(pmApi, 'getMyWorkspace').mockResolvedValue(ws);
    vi.spyOn(pmApi, 'listProjects').mockResolvedValue({ projects: [sampleProject] });

    render(
      <MemoryRouter>
        <ToastProvider>
          <MyWorkspace />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('欢迎回来，alice')).toBeTruthy();
    });
    expect(screen.getAllByText('自研 VLM').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/闭环评测集缺少真实手部遮挡样本/).length).toBeGreaterThanOrEqual(2);
  });

  it('renders dynamic Milestones war room from backend data', async () => {
    const detail: PmMilestoneDetail = {
      ...sampleMilestone,
      workstreams: [
        {
          id: 'ws-milestone-1-model',
          milestoneSlug: 'milestone-1',
          slug: 'model',
          name: 'Model',
          leadEmail: null,
          order: 0,
          projects: [sampleProject],
        },
      ],
      unassignedProjects: [],
      dependencies: [],
    };
    vi.spyOn(pmApi, 'listMilestones').mockResolvedValue({ milestones: [sampleMilestone] });
    vi.spyOn(pmApi, 'getMilestoneDetail').mockResolvedValue(detail);

    render(
      <MemoryRouter initialEntries={['/milestones/milestone-1']}>
        <ToastProvider>
          <Routes>
            <Route path="/milestones/:slug" element={<Milestones />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Milestone-1 · 2027 H1' })).toBeTruthy();
    });
    expect(screen.getByRole('heading', { name: 'Model' })).toBeTruthy();
    expect(screen.getByText('自研 VLM')).toBeTruthy();
  });

  it('renders Projects table with health score and blocker count', async () => {
    vi.spyOn(pmApi, 'listProjects').mockResolvedValue({ projects: [sampleProject] });
    vi.spyOn(pmApi, 'listMilestones').mockResolvedValue({ milestones: [sampleMilestone] });

    render(
      <MemoryRouter>
        <ToastProvider>
          <Projects />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('自研 VLM')).toBeTruthy();
    });
    expect(screen.getByText('64')).toBeTruthy();
  });

  it('renders ProjectTreeHome and focuses a member core projects on avatar click', async () => {
    const projectWithChineseOwner: PmProjectSummary = {
      ...sampleProject,
      owners: ['Alice', 'Bob'],
    };
    const detail: PmMilestoneDetail = {
      ...sampleMilestone,
      workstreams: [
        {
          id: 'ws-milestone-1-model',
          milestoneSlug: 'milestone-1',
          slug: 'model',
          name: 'Model',
          leadEmail: null,
          order: 0,
          projects: [projectWithChineseOwner],
        },
      ],
      unassignedProjects: [],
      dependencies: [],
    };
    vi.spyOn(pmApi, 'getHomeConstellation').mockResolvedValue({
      projects: [projectWithChineseOwner],
      milestones: [sampleMilestone],
      activeMilestone: detail,
    });

    render(
      <MemoryRouter>
        <ToastProvider>
          <ProjectTreeHome />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '项目星图' })).toBeTruthy();
    });

    const avatarBtn = screen.getByRole('button', { name: /Alice.*1 个项目/ });
    fireEvent.click(avatarBtn);

    await waitFor(() => {
      expect(screen.getByText('Alice 的核心项目')).toBeTruthy();
    });
    expect(screen.getAllByText('自研 VLM').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/github\.com\/example\/demo-core/)).toBeTruthy();
  });
});
