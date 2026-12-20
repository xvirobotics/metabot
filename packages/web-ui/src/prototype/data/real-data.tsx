import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import {
  api,
  ApiError,
  type AgentSummary,
  type BoardResponse,
  type ChatConversation,
  type DocumentSummary,
  type FolderTreeNode,
  type ProjectSummary,
  type SkillSummary,
  type WhoamiResponse,
} from '../../lib/api';
import type {
  AgentEntry,
  ChatSession,
  FolderNode,
  MemoryDoc,
  Skill,
  T5TProject,
  T5TStatus,
} from './mock';

export interface CurrentUser {
  name: string;
  email: string;
  authMethod: string;
  whitelisted: boolean;
  role: string;
}

interface RealDataState {
  currentUser: CurrentUser;
  documents: MemoryDoc[];
  /** Complete per-user favorites, independent of the bounded recent-documents preview. */
  favoriteDocuments: MemoryDoc[];
  memoryTree: FolderNode[];
  /** Total documents across the whole folder tree (null until the tree loads). */
  memoryDocTotal: number | null;
  skills: Skill[];
  projects: T5TProject[];
  board: BoardResponse | null;
  agents: AgentEntry[];
  conversations: ChatConversation[];
  chatSessions: ChatSession[];
  health: { ok: true; uptime: number; version: string } | null;
  loading: boolean;
  errors: Record<string, string>;
  refresh: () => Promise<void>;
  refreshMemory: () => Promise<void>;
  refreshT5T: () => Promise<void>;
  refreshChat: () => Promise<void>;
  toggleStar: (doc: MemoryDoc) => Promise<void>;
}

const FALLBACK_USER: CurrentUser = {
  name: '—',
  email: '正在确认身份…',
  authMethod: 'Bearer Token',
  whitelisted: false,
  role: 'member',
};

const RealDataContext = createContext<RealDataState | null>(null);

type BackgroundSection = 'memory' | 't5t' | 'chat';

const WHOAMI_CACHE_KEY = 'xvi:whoami:v1';

function readCachedUser(): CurrentUser {
  try {
    const raw = window.sessionStorage?.getItem(WHOAMI_CACHE_KEY);
    if (!raw) return FALLBACK_USER;
    const parsed = JSON.parse(raw) as CurrentUser;
    if (parsed && typeof parsed.email === 'string' && parsed.whitelisted) return parsed;
  } catch {
    // ignore
  }
  return FALLBACK_USER;
}

export function backgroundSectionOrder(pathname: string): BackgroundSection[] {
  if (pathname === '/') return [];
  if (
    pathname === '/memory' ||
    pathname.startsWith('/memory/') ||
    pathname === '/users' ||
    pathname.startsWith('/users/')
  ) return ['memory'];
  if (pathname === '/chat' || pathname.startsWith('/chat/')) return [];
  if (
    pathname === '/agents' ||
    pathname.startsWith('/agents/') ||
    pathname === '/skills' ||
    pathname.startsWith('/skills/') ||
    pathname === '/cli' ||
    pathname === '/bridge' ||
    pathname === '/workspace' ||
    pathname === '/projects' ||
    pathname.startsWith('/projects/') ||
    pathname === '/milestones' ||
    pathname.startsWith('/milestones/') ||
    pathname === '/analytics' ||
    pathname === '/people'
  ) {
    return [];
  }
  return ['t5t', 'chat', 'memory'];
}

export function routeDataKey(pathname: string): string {
  if (
    pathname === '/' ||
    pathname === '/workspace' ||
    pathname === '/projects' ||
    pathname.startsWith('/projects/') ||
    pathname === '/milestones' ||
    pathname.startsWith('/milestones/') ||
    pathname === '/analytics'
  ) {
    return 'pm';
  }
  if (pathname === '/memory' || pathname.startsWith('/memory/') || pathname.startsWith('/users')) {
    return 'memory';
  }
  if (pathname === '/t5t' || pathname.startsWith('/t5t/') || pathname === '/milestone-1') return 't5t';
  if (pathname === '/chat' || pathname.startsWith('/chat/')) return 'chat';
  if (pathname === '/search') return 'search';
  return 'shell';
}

function routeNeedsSkills(pathname: string): boolean {
  return pathname === '/skills' || pathname.startsWith('/skills/') || pathname === '/search' || pathname === '/memory' || pathname.startsWith('/memory/');
}

function routeNeedsAgents(pathname: string): boolean {
  return (
    pathname === '/agents' ||
    pathname.startsWith('/agents/') ||
    pathname === '/chat' ||
    pathname.startsWith('/chat/') ||
    pathname === '/people' ||
    pathname === '/search'
  );
}

function routeNeedsHealth(pathname: string): boolean {
  return pathname === '/cli' || pathname === '/bridge';
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toMemoryDoc(doc: DocumentSummary): MemoryDoc {
  return {
    id: doc.id,
    title: doc.title,
    path: doc.path,
    contentType: doc.content_type === 'text/html' ? 'html' : 'md',
    tags: doc.tags ?? [],
    updatedAt: doc.updated_at,
    starred: Boolean(doc.starred),
    author: doc.created_by,
  };
}

function folderCount(node: FolderTreeNode): number {
  return node.document_count + node.children.reduce((sum, child) => sum + folderCount(child), 0);
}

function toFolderNode(node: FolderTreeNode): FolderNode {
  return {
    id: node.id,
    name: node.name,
    path: node.path,
    count: folderCount(node),
    children: node.children.length ? node.children.map(toFolderNode) : undefined,
  };
}

function mergeMemoryDocs(current: MemoryDoc[], incoming: MemoryDoc[]): MemoryDoc[] {
  const byId = new Map(current.map((doc) => [doc.id, doc]));
  for (const doc of incoming) byId.set(doc.id, doc);
  return [...byId.values()].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime() || b.id.localeCompare(a.id),
  );
}

function deepestFolder(nodes: FolderNode[], targetPath: string): FolderNode | null {
  let best: FolderNode | null = null;
  const visit = (node: FolderNode) => {
    if (targetPath === node.path || targetPath.startsWith(`${node.path}/`)) {
      if (!best || node.path.length > best.path.length) best = node;
      node.children?.forEach(visit);
    }
  };
  nodes.forEach(visit);
  return best;
}

const MEMORY_FOLDER_PREVIEW_LIMIT = 100;

async function loadFolderDocuments(folderId: string): Promise<MemoryDoc[]> {
  const page = await api.listDocumentsByFolder(folderId, MEMORY_FOLDER_PREVIEW_LIMIT, 0);
  return page.documents.map(toMemoryDoc);
}

type MemoryRouteTarget =
  | { path: string; kind: 'probing' }
  | { path: string; kind: 'document'; folderId: string }
  | { path: string; kind: 'folder' };

function toSkill(skill: SkillSummary): Skill {
  return {
    name: skill.name,
    version: String(skill.version),
    visibility: skill.visibility,
    description: skill.description,
    author: skill.author,
    ownerBot: skill.ownerBotName || '—',
    tags: skill.tags ?? [],
    installs: skill.usageCount ?? 0,
    updatedAt: skill.updatedAt || skill.publishedAt,
  };
}

function toStatus(status: ProjectSummary['status'], lastPush: string | null): T5TStatus {
  if (status === 'green') return 'ok';
  if (status === 'yellow') return 'warn';
  if (status === 'red') return 'danger';
  if (status === 'killed') return 'terminated';
  if (status === 'unknown' && lastPush) {
    const pushedAt = Date.parse(lastPush);
    if (Number.isFinite(pushedAt) && Date.now() - pushedAt <= 7 * 86_400_000) return 'ok';
  }
  return 'unknown';
}

export function toT5TProject(project: ProjectSummary): T5TProject {
  const updatedAt = project.lastPush || project.bottleneck?.createdAt || new Date(0).toISOString();
  return {
    slug: project.slug,
    name: project.name,
    goal: project.goal ?? '',
    owner: project.leaderEmail,
    status: toStatus(project.status, project.lastPush),
    updatedAt,
    parentSlug: project.parentSlug ?? undefined,
    unresolvedBlockers: project.bottleneck ? 1 : 0,
    bottleneck: project.bottleneck
      ? {
          text: project.bottleneck.text,
          stalledDays: Math.max(0, Math.floor((Date.now() - new Date(project.bottleneck.createdAt).getTime()) / 86_400_000)),
          markedBy: project.bottleneck.authorCanonical || project.bottleneck.author,
        }
      : undefined,
    acceptance: project.evaluators.map((item) => ({
      text: item.description,
      done: item.met,
      doneAt: item.met ? item.createdAt : undefined,
    })),
    todos: [],
    wip: [],
    clicks: project.clickCount ?? 0,
    lastClickAt: project.lastClickedAt || updatedAt,
    createdAt: updatedAt,
    terminationCondition: project.killCriteria ?? undefined,
    terminatedAt: project.status === 'killed' ? updatedAt : undefined,
    comments: [],
    collaborators: [
      ...(project.leaderEmail
        ? [{ id: project.leaderEmail, type: 'user' as const, role: '负责人' as const }]
        : []),
      ...project.collaborators.map((id) => ({ id, type: 'agent' as const, role: 'Agent' as const })),
    ],
    linkedMemory: [],
  };
}

function toAgent(agent: AgentSummary): AgentEntry {
  const lastSeen = agent.lastSeenAt || new Date(0).toISOString();
  return {
    name: agent.botName,
    owner: agent.ownerName || '未分配',
    description: agent.description || agent.host || agent.url,
    visibility: agent.visible ? 'public' : 'private',
    online: Date.now() - new Date(lastSeen).getTime() < 5 * 60_000,
    lastSeen,
    engine: 'codex-cli',
    model: '—',
  };
}

function toCurrentUser(identity: WhoamiResponse): CurrentUser {
  const email = identity.ownerName || identity.botName;
  return {
    name: email.split('@')[0] || email,
    email,
    authMethod: identity.authSource === 'web' ? 'Web Session' : identity.authSource,
    whitelisted: true,
    role: identity.role,
  };
}

function toChatSession(conversation: ChatConversation): ChatSession {
  const agent = conversation.participants.find((p) => p.kind === 'agent');
  const other = conversation.participants.find((p) => p.kind === 'user' && p.ref !== conversation.createdBy);
  const kind: ChatSession['kind'] = conversation.kind === 'group' ? 'group' : agent ? 'agent' : 'user';
  const name = conversation.title || agent?.displayName || other?.displayName || '未命名会话';
  return {
    id: conversation.id,
    kind,
    name,
    unread: conversation.unreadCount ?? 0,
    lastMessage: conversation.lastMessage?.content || '暂无消息',
    lastTime: conversation.lastMessageAt || conversation.updatedAt,
    running: false,
    online: true,
    engine: 'codex-cli',
    model: '—',
    participants: conversation.participants.map((p) => p.ref),
  };
}

function setSectionError(
  setter: React.Dispatch<React.SetStateAction<Record<string, string>>>,
  section: string,
  error?: unknown,
) {
  setter((current) => {
    const next = { ...current };
    if (error === undefined) delete next[section];
    else next[section] = errorText(error);
    return next;
  });
}

export function RealDataProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const [currentUser, setCurrentUser] = useState<CurrentUser>(() => readCachedUser());
  const [documents, setDocuments] = useState<MemoryDoc[]>([]);
  const [favoriteDocuments, setFavoriteDocuments] = useState<MemoryDoc[]>([]);
  const [memoryTree, setMemoryTree] = useState<FolderNode[]>([]);
  const [memoryDocTotal, setMemoryDocTotal] = useState<number | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [projects, setProjects] = useState<T5TProject[]>([]);
  const [board, setBoard] = useState<BoardResponse | null>(null);
  const [agents, setAgents] = useState<AgentEntry[]>([]);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [health, setHealth] = useState<RealDataState['health']>(null);
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const memoryWarmupRef = useRef<Promise<void> | null>(null);
  const [memoryRouteTarget, setMemoryRouteTarget] = useState<MemoryRouteTarget | null>(null);

  const refreshMemory = useCallback(async () => {
    const sections = await Promise.allSettled([
      api
        .listDocuments(100, 0)
        .then((page) => setDocuments((current) => mergeMemoryDocs(current, page.documents.map(toMemoryDoc)))),
      api
        .listFavoriteDocuments()
        .then((page) => setFavoriteDocuments(page.documents.map(toMemoryDoc))),
      api.folderTree().then((tree) => {
        // The tree carries per-folder document counts, so it doubles as the
        // total-documents source — listDocuments above only loads one page.
        setMemoryDocTotal(folderCount(tree));
        setMemoryTree(tree.path === '/' ? tree.children.map(toFolderNode) : [toFolderNode(tree)]);
      }),
    ]);
    const rejected = sections.find((section) => section.status === 'rejected');
    if (rejected?.status === 'rejected') setSectionError(setErrors, 'memory', rejected.reason);
    else setSectionError(setErrors, 'memory');
  }, []);

  const refreshMemoryTree = useCallback(async () => {
    try {
      const tree = await api.folderTree();
      setMemoryDocTotal(folderCount(tree));
      setMemoryTree(tree.path === '/' ? tree.children.map(toFolderNode) : [toFolderNode(tree)]);
      setSectionError(setErrors, 'memory');
    } catch (error) {
      setSectionError(setErrors, 'memory', error);
    }
  }, []);

  const startMemoryWarmup = useCallback(() => {
    if (!memoryWarmupRef.current) {
      const path = location.pathname;
      const isDirectMemoryRoute = path.startsWith('/memory/');
      memoryWarmupRef.current = isDirectMemoryRoute ? refreshMemoryTree() : refreshMemory();
    }
    return memoryWarmupRef.current;
  }, [location.pathname, refreshMemory, refreshMemoryTree]);

  useEffect(() => {
    if (backgroundSectionOrder(location.pathname)[0] === 'memory') void startMemoryWarmup();
  }, [location.pathname, startMemoryWarmup]);

  useEffect(() => {
    if (location.pathname !== '/memory' && !location.pathname.startsWith('/memory/')) return undefined;
    if (!currentUser.whitelisted) return undefined;
    let active = true;
    let targetPath = location.pathname.slice('/memory'.length) || `/users/${currentUser.email}`;
    try {
      targetPath = decodeURIComponent(targetPath);
    } catch {
      // Keep the encoded path; the regular route will surface invalid input.
    }

    if (location.pathname === '/memory') {
      setMemoryRouteTarget({ path: targetPath, kind: 'folder' });
      return () => {
        active = false;
      };
    }

    // A direct document URL must not wait for the archive index. The old flow
    // scanned every descendant below the nearest ancestor folder (often 500+
    // rows over multiple pages) before it could identify the requested doc.
    // Probe the exact path first, publish its summary immediately, then fetch
    // only the direct siblings from its folder.
    setMemoryRouteTarget({ path: targetPath, kind: 'probing' });
    void api.getDocument(targetPath).then(
      async (doc) => {
        if (!active) return;
        setDocuments((current) => mergeMemoryDocs(current, [toMemoryDoc(doc)]));
        setMemoryRouteTarget({ path: targetPath, kind: 'document', folderId: doc.folder_id });
        try {
          const docs = await loadFolderDocuments(doc.folder_id);
          if (active) {
            setDocuments((current) => mergeMemoryDocs(current, docs));
            setSectionError(setErrors, 'memoryFolder');
          }
        } catch (error) {
          if (active) setSectionError(setErrors, 'memoryFolder', error);
        }
      },
      (error) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 404) {
          setMemoryRouteTarget({ path: targetPath, kind: 'folder' });
          return;
        }
        setSectionError(setErrors, 'memoryFolder', error);
      },
    );
    return () => {
      active = false;
    };
  }, [currentUser.email, currentUser.whitelisted, location.pathname]);

  useEffect(() => {
    if (!memoryRouteTarget || memoryRouteTarget.kind !== 'folder') return undefined;
    const folder = deepestFolder(memoryTree, memoryRouteTarget.path);
    if (!folder?.id || folder.path !== memoryRouteTarget.path) return undefined;
    let active = true;
    void loadFolderDocuments(folder.id).then(
      (docs) => {
        if (active) {
          setDocuments((current) => mergeMemoryDocs(current, docs));
          setSectionError(setErrors, 'memoryFolder');
        }
      },
      (error) => active && setSectionError(setErrors, 'memoryFolder', error),
    );
    return () => {
      active = false;
    };
  }, [memoryRouteTarget, memoryTree]);

  useEffect(() => {
    if (!location.pathname.startsWith('/memory') || !location.search.includes('view=favorites')) return;
    let active = true;
    void api.listFavoriteDocuments().then(
      (page) => {
        if (!active) return;
        const favorites = page.documents.map(toMemoryDoc);
        setFavoriteDocuments(favorites);
        setDocuments((current) => mergeMemoryDocs(current, favorites));
      },
      (error) => active && setSectionError(setErrors, 'memoryFavorites', error),
    );
    return () => {
      active = false;
    };
  }, [location.pathname, location.search]);

  const refreshT5T = useCallback(async () => {
    try {
      const next = await api.getT5tBoard();
      setBoard(next);
      setProjects(next.projects.map(toT5TProject));
      setSectionError(setErrors, 't5t');
    } catch (error) {
      setSectionError(setErrors, 't5t', error);
    }
  }, []);

  const refreshChat = useCallback(async () => {
    try {
      const next = await api.listChatConversations();
      setConversations(next.conversations);
      setSectionError(setErrors, 'chat');
    } catch (error) {
      setSectionError(setErrors, 'chat', error);
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    const pathname = location.pathname;
    const primarySections: Promise<void>[] = [
      api.whoami().then(
        (identity) => {
          const nextUser = toCurrentUser(identity);
          setCurrentUser(nextUser);
          try {
            window.sessionStorage?.setItem(WHOAMI_CACHE_KEY, JSON.stringify(nextUser));
          } catch {
            // ignore
          }
          setSectionError(setErrors, 'identity');
        },
        (error) => setSectionError(setErrors, 'identity', error),
      ),
    ];

    if (routeNeedsSkills(pathname)) {
      primarySections.push(
        api.listSkills().then(
          (skillList) => {
            setSkills(skillList.skills.map(toSkill));
            setSectionError(setErrors, 'skills');
          },
          (error) => setSectionError(setErrors, 'skills', error),
        ),
      );
    }

    if (routeNeedsAgents(pathname)) {
      primarySections.push(
        api.listAgents().then(
          (agentList) => {
            setAgents(agentList.agents.map(toAgent));
            setSectionError(setErrors, 'agents');
          },
          (error) => setSectionError(setErrors, 'agents', error),
        ),
      );
    }

    if (routeNeedsHealth(pathname)) {
      primarySections.push(
        api.health().then(
          (nextHealth) => {
            setHealth(nextHealth);
            setSectionError(setErrors, 'health');
          },
          (error) => setSectionError(setErrors, 'health', error),
        ),
      );
    }
    const backgroundTasks: Record<BackgroundSection, () => Promise<void>> = {
      memory: startMemoryWarmup,
      t5t: refreshT5T,
      chat: refreshChat,
    };
    const [prioritySection, ...deferredSections] = backgroundSectionOrder(location.pathname);
    const backgroundPromise = prioritySection ? (async () => {
      const priorityPromise = backgroundTasks[prioritySection]();
      if (prioritySection === 'memory') {
        // Memory pagination spans thousands of documents. Give its tree/docs a
        // head start, then allow other workspaces to warm in the background.
        await Promise.race([
          priorityPromise,
          new Promise<void>((resolve) => window.setTimeout(resolve, 150)),
        ]);
      } else {
        // Small route-local payloads should not compete with Memory's paged
        // fetches on a cold direct visit.
        await priorityPromise;
      }
      const deferredPromises = deferredSections.map((section) => {
        if (section !== 'memory') return backgroundTasks[section]();
        return new Promise<void>((resolve) => {
          window.setTimeout(() => void startMemoryWarmup().then(resolve), 1200);
        });
      });
      await Promise.allSettled([priorityPromise, ...deferredPromises]);
    })() : Promise.resolve();

    // Shell-level routes should become interactive as soon as their small,
    // independent datasets arrive. Memory pagination can continue in the
    // background without holding Skills, identity, Agents, or health hostage.
    await Promise.allSettled(primarySections);
    setLoading(false);
    await backgroundPromise;
  }, [location.pathname, refreshChat, refreshT5T, startMemoryWarmup]);

  const dataKey = routeDataKey(location.pathname);
  useEffect(() => {
    void refresh();
  }, [dataKey, refresh]);

  const toggleStar = useCallback(async (doc: MemoryDoc) => {
    const next = !doc.starred;
    setDocuments((items) => items.map((item) => (item.id === doc.id ? { ...item, starred: next } : item)));
    setFavoriteDocuments((items) =>
      next ? mergeMemoryDocs(items, [{ ...doc, starred: true }]) : items.filter((item) => item.id !== doc.id),
    );
    try {
      if (next) await api.starDocument(doc.id);
      else await api.unstarDocument(doc.id);
      setSectionError(setErrors, 'memoryMutation');
    } catch (error) {
      setDocuments((items) => items.map((item) => (item.id === doc.id ? { ...item, starred: !next } : item)));
      setFavoriteDocuments((items) =>
        next ? items.filter((item) => item.id !== doc.id) : mergeMemoryDocs(items, [{ ...doc, starred: true }]),
      );
      setSectionError(setErrors, 'memoryMutation', error);
      throw error;
    }
  }, []);

  const chatSessions = useMemo(() => conversations.map(toChatSession), [conversations]);
  const value = useMemo<RealDataState>(
    () => ({
      currentUser,
      documents,
      favoriteDocuments,
      memoryTree,
      memoryDocTotal,
      skills,
      projects,
      board,
      agents,
      conversations,
      chatSessions,
      health,
      loading,
      errors,
      refresh,
      refreshMemory,
      refreshT5T,
      refreshChat,
      toggleStar,
    }),
    [
      agents,
      board,
      chatSessions,
      conversations,
      currentUser,
      documents,
      favoriteDocuments,
      errors,
      health,
      loading,
      memoryTree,
      memoryDocTotal,
      projects,
      refresh,
      refreshChat,
      refreshMemory,
      refreshT5T,
      skills,
      toggleStar,
    ],
  );

  return <RealDataContext.Provider value={value}>{children}</RealDataContext.Provider>;
}

export function useRealData(): RealDataState {
  const value = useContext(RealDataContext);
  if (!value) throw new Error('useRealData must be used inside RealDataProvider');
  return value;
}
