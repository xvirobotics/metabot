import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Bot,
  Check,
  Copy,
  FolderOpen,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { Link } from 'react-router';
import {
  pmApi,
  type PmMilestoneDetail,
  type PmMilestoneSummary,
  type PmProjectSummary,
} from '../../lib/pm-api';
import { useToast } from '@/components/shared/useToast';
import {
  CorePathsBlock,
  CreateProjectModal,
  formatRelativeZh,
  PmStatusPill,
  QuickPushModal,
  SimpleModal,
} from '@/components/pm/PmPrimitives';
import ProjectTreeGraph from '@/components/pm/ProjectTreeGraph';
import {
  buildMemberRoster,
  projectPeople,
  type MemberRosterItem,
} from '@/components/pm/person-utils';
import ProjectsSubNav from '@/components/pm/ProjectsSubNav';
import { cn } from '@/lib/utils';

type CliTab = 'register' | 'update' | 'push' | 'archive';

const CLI_SNIPPETS: Record<CliTab, { label: string; hint: string; code: string }> = {
  register: {
    label: '注册项目',
    hint: '首次录入 3 大核心路径 + 简介 + 进展（workstream: data | vlm | wbc | hardware | infra | benchmark）',
    code: `metabot projects register vlm-core \\
  --name "自研 VLM" \\
  --gitlab "https://github.com/example/my-project" \\
  --data "/vepfs/datasets/vlm-v2" \\
  --doc "/projects/vlm-core/README" \\
  --desc "人形机器人多模态基础模型" \\
  --progress "完成 ckpt-600 离线推理基线" \\
  --workstream vlm --owner "你的姓名"`,
  },
  update: {
    label: '更新路径',
    hint: '随时补充或修正 GitLab / Data / Doc 或状态',
    code: `metabot projects update vlm-core \\
  --gitlab "https://github.com/example/my-project" \\
  --data "/vepfs/datasets/vlm-v3" \\
  --doc "/projects/vlm-core/README" \\
  --status green`,
  },
  push: {
    label: '推送进展',
    hint: '追加最新进展并同步至项目时间线',
    code: `metabot projects push vlm-core \\
  "闭环评测跑通 50 条轨迹，下一步优化推理延迟"`,
  },
  archive: {
    label: '归档项目',
    hint: '项目完成后归档，历史记录永久保留',
    code: `metabot projects archive vlm-core \\
  --reason "阶段目标达成，已并入主干"`,
  },
};

function renderLinkified(text: string) {
  const parts = text.split(/(https?:\/\/[^\s)）>]+)/g);
  return parts.map((part, idx) =>
    /^https?:\/\//.test(part) ? (
      <a
        key={idx}
        href={part}
        target="_blank"
        rel="noreferrer"
        className="text-[var(--accent-ink)] underline-offset-2 hover:underline"
      >
        {part}
      </a>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

function pathCompletenessCount(p: PmProjectSummary): number {
  return (p.gitlabUrl ? 1 : 0) + (p.dataPath ? 1 : 0) + (p.docPath ? 1 : 0);
}

function CoreProjectSpotlightCard({
  project,
  onQuickPush,
  hideTitle = false,
}: {
  project: PmProjectSummary;
  onQuickPush: (p: PmProjectSummary) => void;
  hideTitle?: boolean;
}) {
  const activeBlocker = project.blockers.find((b) => b.status === 'open')?.title || project.legacyBottleneck?.text;
  const pathCount = pathCompletenessCount(project);

  return (
    <div className="xvi-panel xvi-panel-interactive p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {!hideTitle && (
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <Link
                to={`/projects/${encodeURIComponent(project.slug)}`}
                className="text-[15px] font-semibold text-1 transition-colors hover:underline"
              >
                {project.name}
              </Link>
              {project.workstreamName && (
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-ink)]">
                  {project.workstreamName}
                </span>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <PmStatusPill status={project.status} />
            {hideTitle && project.workstreamName && (
              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent-ink)]">
                {project.workstreamName}
              </span>
            )}
            <span className="font-mono text-[11px] text-3">{project.slug}</span>
            <span className="text-[11.5px] text-3">· {formatRelativeZh(project.lastPush)}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onQuickPush(project)}
          className="xvi-btn-primary h-7 shrink-0 px-2.5 text-[11.5px]"
        >
          <Send size={11} /> 更新进展
        </button>
      </div>

      {/* 3 Core Paths */}
      <div className="mt-3.5">
        <div className="mb-1.5 flex items-center justify-between text-[11.5px]">
          <span className="vis-label">核心路径</span>
          <span className={cn('text-[11px] font-semibold tabular-nums', pathCount === 3 ? 'text-[var(--accent-ink)]' : 'text-3')}>
            {pathCount}/3
          </span>
        </div>
        <CorePathsBlock
          gitlabUrl={project.gitlabUrl}
          dataPath={project.dataPath}
          docPath={project.docPath}
          compact
        />
      </div>

      {/* Project Introduction */}
      {(project.description || project.summary || project.goal) && (
        <div className="mt-3.5">
          <div className="vis-label">项目介绍</div>
          <p className="mt-1 text-[13px] leading-relaxed text-2">
            {renderLinkified(project.description || project.summary || project.goal || '')}
          </p>
        </div>
      )}

      {/* Latest Progress */}
      {(project.latestProgress || project.statusText) && (
        <div className="mt-3 rounded-xl bg-[var(--bg-1)] px-3.5 py-3">
          <div className="vis-label">最新进展</div>
          <p className="mt-1 text-[13px] leading-relaxed text-1">
            {project.latestProgress || project.statusText}
          </p>
        </div>
      )}

      {activeBlocker && (
        <div className="mt-3 flex items-center gap-1.5 rounded-md bg-[var(--danger-soft)] px-2.5 py-1.5 text-[12px] text-danger">
          <ShieldAlert size={12} className="shrink-0" />
          <span className="line-clamp-2">{activeBlocker}</span>
        </div>
      )}

      <div className="mt-3.5 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5 text-[11.5px]">
        <span className="truncate text-3">
          负责人：{projectPeople(project).map((x) => x.name).join(' / ') || '未分配'}
        </span>
        <Link
          to={`/projects/${encodeURIComponent(project.slug)}`}
          className="inline-flex shrink-0 items-center gap-1 font-medium text-1 hover:underline"
        >
          查看项目详情 <ArrowRight size={11} />
        </Link>
      </div>
    </div>
  );
}

const HOME_CACHE_KEY = 'xvi:pm-home:v1';
const HOME_CACHE_TTL_MS = 120_000;

interface HomeCachePayload {
  ts: number;
  projects: PmProjectSummary[];
  milestones: PmMilestoneSummary[];
  activeMilestone: PmMilestoneDetail | null;
}

function readHomeCache(): HomeCachePayload | null {
  try {
    const raw = window.sessionStorage?.getItem(HOME_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HomeCachePayload;
    if (!parsed || typeof parsed.ts !== 'number' || Date.now() - parsed.ts > HOME_CACHE_TTL_MS) return null;
    if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.milestones)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeHomeCache(data: Omit<HomeCachePayload, 'ts'>): void {
  try {
    window.sessionStorage?.setItem(HOME_CACHE_KEY, JSON.stringify({ ts: Date.now(), ...data }));
  } catch {
    // ignore storage quota errors
  }
}

export default function ProjectTreeHome() {
  const toast = useToast();
  const initialCache = useMemo(() => readHomeCache(), []);
  const [projects, setProjects] = useState<PmProjectSummary[]>(() => initialCache?.projects ?? []);
  const [milestones, setMilestones] = useState<PmMilestoneSummary[]>(() => initialCache?.milestones ?? []);
  const [milestoneDetail, setMilestoneDetail] = useState<PmMilestoneDetail | null>(
    () => initialCache?.activeMilestone ?? null,
  );
  const [loading, setLoading] = useState(() => !initialCache);

  const [selectedPersonKey, setSelectedPersonKey] = useState<string | null>(null);
  const [selectedProjectSlug, setSelectedProjectSlug] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [cliGuideOpen, setCliGuideOpen] = useState(false);
  const [registerWorkstream, setRegisterWorkstream] = useState<string | undefined>(undefined);
  const [pushTarget, setPushTarget] = useState<PmProjectSummary | null>(null);
  const [cliTab, setCliTab] = useState<CliTab>('register');
  const [copiedCli, setCopiedCli] = useState(false);

  const load = useCallback(
    async (background = false) => {
      if (!background) setLoading(true);
      try {
        const home = await pmApi.getHomeConstellation();
        const active = home.projects.filter((p) => p.status !== 'killed' && p.status !== 'archived');
        setProjects(active);
        setMilestones(home.milestones);
        setMilestoneDetail(home.activeMilestone);
        writeHomeCache({
          projects: active,
          milestones: home.milestones,
          activeMilestone: home.activeMilestone,
        });
      } catch {
        if (!background) toast('项目全景数据加载失败');
      } finally {
        setLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    void load(Boolean(initialCache));
  }, [initialCache, load]);

  // Esc closes the floating inspector drawer cleanly
  useEffect(() => {
    if (!selectedProjectSlug && !selectedPersonKey) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedProjectSlug) setSelectedProjectSlug(null);
        else setSelectedPersonKey(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedPersonKey, selectedProjectSlug]);

  const roster = useMemo(() => buildMemberRoster(projects), [projects]);

  const telemetry = useMemo(() => {
    const totalPaths = projects.length * 3;
    const filledPaths = projects.reduce((sum, p) => sum + pathCompletenessCount(p), 0);
    const pathCoverage = totalPaths > 0 ? Math.round((filledPaths / totalPaths) * 100) : 0;
    const blockers = projects.reduce((sum, p) => sum + p.openBlockersCount, 0);
    return {
      activeCount: projects.length,
      memberCount: roster.length,
      pathCoverage,
      blockers,
    };
  }, [projects, roster.length]);

  const selectedMember: MemberRosterItem | null = useMemo(
    () => (selectedPersonKey ? roster.find((r) => r.person.key === selectedPersonKey) ?? null : null),
    [roster, selectedPersonKey],
  );

  const selectedProject: PmProjectSummary | null = useMemo(
    () => (selectedProjectSlug ? projects.find((p) => p.slug === selectedProjectSlug) ?? null : null),
    [projects, selectedProjectSlug],
  );

  const drawerOpen = Boolean(selectedProject || selectedMember);

  const handleSelectPerson = (personKey: string | null) => {
    setSelectedPersonKey(personKey);
    if (personKey) setSelectedProjectSlug(null);
  };

  const openRegisterModal = (wsSlug?: string) => {
    setRegisterWorkstream(wsSlug);
    setCreateOpen(true);
  };

  const copyCli = () => {
    void navigator.clipboard?.writeText(CLI_SNIPPETS[cliTab].code);
    setCopiedCli(true);
    window.setTimeout(() => setCopiedCli(false), 1600);
  };

  return (
    <div className="min-h-full bg-[var(--bg-0)]">
      <ProjectsSubNav maxWidthClass="max-w-[1540px]" />
      <div className="mx-auto max-w-[1540px] px-4 py-8 sm:px-6">
        {/* Clean Editorial Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-1">项目星图</h1>
            <p className="mt-2 text-[13px] text-3">
              点击任意项目或成员，查看核心路径与最新进展
            </p>
          </div>

          {/* Inline Stats + Action Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="xvi-panel hidden items-stretch divide-x divide-[var(--border-subtle)] xl:flex">
              {[
                { k: 'ACTIVE', label: '活跃', v: String(telemetry.activeCount), cls: 'text-1' },
                { k: 'CREW', label: '成员', v: String(telemetry.memberCount), cls: 'text-1' },
                { k: '3-PATH', label: '路径完整', v: `${telemetry.pathCoverage}%`, cls: 'text-[var(--accent-ink)]' },
                { k: 'BLOCKERS', label: '瓶颈', v: String(telemetry.blockers), cls: telemetry.blockers > 0 ? 'text-danger' : 'text-3' },
              ].map((s) => (
                <div key={s.k} className="min-w-[78px] px-4 py-2">
                  <div className={cn('data-num text-[18px] leading-tight', s.cls)}>{s.v}</div>
                  <div className="text-[11.5px] text-3">{s.label}</div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setCliGuideOpen(true)}
              className="xvi-btn-ghost h-8 px-3 text-[12.5px]"
            >
              <Terminal size={13} className="text-3" />
              CLI 模板
            </button>
            <button
              type="button"
              onClick={() => openRegisterModal(undefined)}
              className="xvi-btn-primary h-8 px-3.5 text-[12.5px]"
            >
              <Plus size={14} />
              注册项目
            </button>
          </div>
        </div>

        {/* Compact Mobile/Tablet KPI Strip (<xl) */}
        <div className="xvi-panel mt-3 grid grid-cols-4 divide-x divide-[var(--border-subtle)] xl:hidden">
          {[
            { k: 'ACTIVE', label: '活跃', v: String(telemetry.activeCount), cls: 'text-1' },
            { k: 'CREW', label: '成员', v: String(telemetry.memberCount), cls: 'text-1' },
            { k: '3-PATH', label: '路径完整', v: `${telemetry.pathCoverage}%`, cls: 'text-[var(--accent-ink)]' },
            { k: 'BLOCKERS', label: '瓶颈', v: String(telemetry.blockers), cls: telemetry.blockers > 0 ? 'text-danger' : 'text-3' },
          ].map((s) => (
            <div key={s.k} className="px-2.5 py-2 text-center">
              <div className={cn('data-num text-[16px] leading-tight', s.cls)}>{s.v}</div>
              <div className="mt-0.5 text-[11px] text-3">{s.label}</div>
            </div>
          ))}
        </div>

        {/* Compact Single-Row Crew Avatar Strip */}
        <section aria-label="成员头像筛选" className="xvi-panel relative mt-3 overflow-hidden p-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pr-14">
            <button
              type="button"
              onClick={() => {
                setSelectedPersonKey(null);
                setSelectedProjectSlug(null);
              }}
              className={cn(
                'flex shrink-0 items-center gap-2 rounded-md border px-2.5 py-1 text-left transition-colors',
                !selectedPersonKey
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-1'
                  : 'border-transparent bg-transparent text-2 hover:bg-[var(--bg-2)] hover:text-1',
              )}
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent)] text-white">
                <Users size={13} />
              </span>
              <div>
                <div className="text-[12.5px] font-medium leading-tight">全员全景</div>
                <div className="text-[11px] tabular-nums text-3">{projects.length} 个项目</div>
              </div>
            </button>

            {roster.length > 0 && <div className="h-6 w-px shrink-0 bg-[var(--border-subtle)]" />}

            {roster.map((item) => {
              const active = selectedPersonKey === item.person.key;
              return (
                <button
                  key={item.person.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectPerson(active ? null : item.person.key)}
                  className={cn(
                    'group relative flex shrink-0 items-center gap-2 rounded-md border px-2.5 py-1 text-left transition-colors',
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-1'
                      : 'border-transparent bg-transparent hover:bg-[var(--bg-2)]',
                  )}
                >
                  <span className="relative">
                    <span
                      className={cn(
                        'flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold transition-transform group-hover:scale-105',
                        item.person.colorBg,
                        item.person.colorText,
                        active && 'ring-2 ring-[var(--accent-2)] ring-offset-1 ring-offset-[var(--bg-elev)]',
                      )}
                    >
                      {item.person.initials}
                    </span>
                    {item.openBlockers > 0 && (
                      <span
                        title={`${item.openBlockers} 个未解决瓶颈`}
                        className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-0)] bg-danger"
                      />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-medium leading-tight text-1">{item.person.name}</div>
                    <div className="text-[11px] tabular-nums text-3">{item.coreCount} 个项目</div>
                  </div>
                </button>
              );
            })}

            {roster.length === 0 && !loading && (
              <div className="flex items-center gap-2 px-3 text-[12px] text-3">
                <Sparkles size={12} className="shrink-0 text-3" />
                <span>点击任意主线添加槽位或运行 CLI 注册首个项目后，成员头像将自动出现在此处</span>
              </div>
            )}
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-[var(--bg-elev)] via-[var(--bg-elev)]/85 to-transparent md:hidden"
          />
        </section>

        {/* Full-Width Single-Screen Constellation Stage */}
        {loading ? (
          <div className="xvi-panel mt-3 flex h-[460px] flex-col items-center justify-center gap-3">
            <span className="h-2 w-2 rounded-full bg-accent/40 animate-pulse" />
            <span className="text-[12.5px] text-3">正在加载项目全景…</span>
          </div>
        ) : (
          <div className="mt-3">
            <ProjectTreeGraph
              milestone={milestoneDetail}
              projects={projects}
              selectedPersonKey={selectedPersonKey}
              selectedProjectSlug={selectedProjectSlug}
              onSelectPerson={handleSelectPerson}
              onSelectProject={setSelectedProjectSlug}
              onRequestRegister={openRegisterModal}
            />
          </div>
        )}

        {/* Viewport-Pinned Slide-Over Dossier Drawer (portaled to body so scrim covers sidebar cleanly) */}
        {drawerOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <>
              <div
                aria-hidden
                onClick={() => {
                  setSelectedProjectSlug(null);
                  setSelectedPersonKey(null);
                }}
                className="fixed inset-0 z-[60] bg-black/25 backdrop-blur-[1px] dark:bg-black/55"
              />
              <aside
                aria-label="项目与成员详情抽屉"
                style={{ animation: 'toast-in 0.18s ease-out both' }}
                className="fixed bottom-3 right-3 top-[56px] z-[70] flex w-[452px] max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elev)] shadow-2xl sm:bottom-4 sm:right-4 md:top-3"
              >
              {selectedProject ? (
                <>
                  <div className="relative flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3.5">
                    <div className="min-w-0">
                      <div className="text-[12px] font-medium text-3">项目详情</div>
                      <h2 className="mt-1.5 line-clamp-2 text-[16.5px] font-semibold leading-snug text-1">{selectedProject.name}</h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedProjectSlug(null)}
                      aria-label="关闭项目预览"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
                    >
                      <X size={15} />
                    </button>
                  </div>

                  <div className="flex-1 space-y-3 overflow-y-auto p-4">
                    <CoreProjectSpotlightCard project={selectedProject} onQuickPush={(p) => setPushTarget(p)} hideTitle />

                    {selectedMember && (
                      <button
                        type="button"
                        onClick={() => setSelectedProjectSlug(null)}
                        className="xvi-btn-ghost w-full py-2 text-[12px]"
                      >
                        ← 返回 {selectedMember.person.name} 的核心项目 ({selectedMember.coreCount})
                      </button>
                    )}
                  </div>
                </>
              ) : selectedMember ? (
                <>
                  <div className="relative border-b border-[var(--border-subtle)] px-4 py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span
                          className={cn(
                            'flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold',
                            selectedMember.person.colorBg,
                            selectedMember.person.colorText,
                          )}
                        >
                          {selectedMember.person.initials}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[12px] font-medium text-3">成员项目</div>
                          <h2 className="mt-1.5 text-[17px] font-semibold text-1">
                            {selectedMember.person.name} 的核心项目
                          </h2>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedPersonKey(null)}
                        aria-label="取消聚焦"
                        className="flex h-7 w-7 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
                      >
                        <X size={15} />
                      </button>
                    </div>

                    {selectedMember.person.email && (
                      <div className="mt-3 flex items-center gap-2">
                        <Link
                          to={`/users/${encodeURIComponent(selectedMember.person.email.split('@')[0])}`}
                          className="xvi-btn-ghost px-2.5 py-1 text-[11.5px]"
                        >
                          <FolderOpen size={12} /> 知识库
                        </Link>
                        <Link
                          to={`/agents?owner=${encodeURIComponent(selectedMember.person.email)}`}
                          className="xvi-btn-ghost px-2.5 py-1 text-[11.5px]"
                        >
                          <Bot size={12} /> Agents
                        </Link>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-3 overflow-y-auto p-4">
                    {selectedMember.projects.map((proj) => (
                      <CoreProjectSpotlightCard key={proj.slug} project={proj} onQuickPush={(p) => setPushTarget(p)} />
                    ))}
                  </div>
                </>
              ) : null}
            </aside>
            </>,
            document.body,
          )}

        {/* CLI Command Quick-Copy Modal */}
        <SimpleModal
          open={cliGuideOpen}
          title="metabot projects CLI 速查模板"
          subtitle="支持项目注册、路径更新、推进展与归档（Web 与 CLI 实时双向同步）"
          onClose={() => setCliGuideOpen(false)}
        >
          <div className="space-y-3.5">
            <div className="flex rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] p-1">
              {(Object.keys(CLI_SNIPPETS) as CliTab[]).map((tabKey) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => {
                    setCliTab(tabKey);
                    setCopiedCli(false);
                  }}
                  className={cn(
                    'flex-1 rounded py-1.5 text-[12px] font-medium transition-colors',
                    cliTab === tabKey
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'text-3 hover:text-1',
                  )}
                >
                  {CLI_SNIPPETS[tabKey].label}
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 text-[12px] text-2">
              <span>{CLI_SNIPPETS[cliTab].hint}</span>
              <button
                type="button"
                onClick={copyCli}
                className="xvi-btn-ghost shrink-0 px-2.5 py-1 text-[11.5px]"
              >
                {copiedCli ? <Check size={12} className="text-ok" /> : <Copy size={12} />}
                {copiedCli ? '已复制' : '复制命令'}
              </button>
            </div>

            <pre className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)] p-4 font-mono text-[12px] leading-relaxed text-1">
              {CLI_SNIPPETS[cliTab].code}
            </pre>

            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-[12px] text-3">
              <span>历史旧项目已完整归档保留</span>
              <Link
                to="/projects"
                onClick={() => setCliGuideOpen(false)}
                className="inline-flex items-center gap-1 font-medium text-1 hover:underline"
              >
                前往全部项目 / 归档 <ArrowRight size={12} />
              </Link>
            </div>
          </div>
        </SimpleModal>

        <CreateProjectModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          milestones={milestones}
          defaultMilestoneSlug={milestoneDetail?.slug}
          defaultWorkstreamSlug={registerWorkstream}
          existingProjects={projects}
          onCreated={(slug) => {
            toast('项目注册成功');
            setSelectedProjectSlug(slug);
            void load();
          }}
        />

        {pushTarget && (
          <QuickPushModal
            open={Boolean(pushTarget)}
            projectSlug={pushTarget.slug}
            projectName={pushTarget.name}
            onClose={() => setPushTarget(null)}
            onPushed={() => {
              toast('最新进展已更新');
              void load();
            }}
          />
        )}
      </div>
    </div>
  );
}
