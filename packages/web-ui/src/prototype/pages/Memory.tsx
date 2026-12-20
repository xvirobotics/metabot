import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  FolderTree as FolderTreeIcon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { cn } from '@/lib/utils';
import type { MemoryDoc } from '@/data/mock';
import { NS_LABEL, docsInDir, namespaceOfPath, parentDir } from '@/data/memory';
import type { Namespace } from '@/data/memory';
import { useRealData } from '@/data/real-data';
import { EmptyState, FolderTree, useToast } from '@/components/shared';
import DocCard from '@/components/memory/DocCard';
import DocReader from '@/components/memory/DocReader';
import ReadingProgress from '@/components/memory/ReadingProgress';
import Modal from '@/components/t5t/Modal';
import { useShell } from '@/lib/shell';
import { api } from '../../lib/api';
import { decodeMemoryRouteSplat } from '../../lib/memory-link';

/**
 * Memory 浏览 `/memory/*` — Notion / Linear / 飞书文档风格双栏工作台
 * - 无套娃卡片边框、无重复面包屑、平齐边到边排布
 * - 分割栏支持鼠标拖拽实时调节宽度（200px–460px，localStorage 持久化，双击复位，拖过 iframe 零卡顿）
 * - 左栏默认 264px，初次打开正文/网站即占整屏 60%–75%，支持一键收起或 100% 沉浸阅读模式
 */

const NS_ORDER: Namespace[] = ['personal', 'bots', 'shared'];

type SortKey = 'time' | 'title';
const SORT_LABEL: Record<SortKey, string> = { time: '按时间', title: '按标题' };
const LIST_BATCH_SIZE = 60;

const EXPLORER_WIDTH_KEY = 'metabot:memory-explorer-width';
const DEFAULT_EXPLORER_WIDTH = 284;
const MIN_EXPLORER_WIDTH = 200;
const MAX_EXPLORER_WIDTH = 460;

function readSavedExplorerWidth(): number {
  try {
    const raw = Number(window.localStorage.getItem(EXPLORER_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= MIN_EXPLORER_WIDTH && raw <= MAX_EXPLORER_WIDTH) return raw;
  } catch {
    /* ignore storage failures */
  }
  return DEFAULT_EXPLORER_WIDTH;
}

export function memoryGridClass(explorerCollapsed: boolean, readingMode = false): string {
  if (readingMode) return 'lg:grid-cols-[0px_minmax(0,1fr)]';
  if (explorerCollapsed) return 'lg:grid-cols-[40px_minmax(0,1fr)]';
  return 'lg:grid-cols-[264px_minmax(0,1fr)]';
}

export default function Memory() {
  const params = useParams();
  const splat = decodeMemoryRouteSplat(params['*'] ?? '');
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { sidebarCollapsed, setSidebarCollapsed } = useShell();
  const { currentUser, documents, memoryTree, refreshMemory, toggleStar: persistStar } = useRealData();

  const [newDocOpen, setNewDocOpen] = useState(searchParams.get('new') === '1');
  const [newTitle, setNewTitle] = useState('');
  const [newPath, setNewPath] = useState('');
  const [newContent, setNewContent] = useState('');
  const [creating, setCreating] = useState(false);

  const [explorerCollapsed, setExplorerCollapsed] = useState(false);
  const [explorerWidth, setExplorerWidth] = useState<number>(() => readSavedExplorerWidth());
  const [resizing, setResizing] = useState(false);
  const [folderTreeOpen, setFolderTreeOpen] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? !window.matchMedia('(max-width: 1023px)').matches
      : true,
  );
  const [filterQuery, setFilterQuery] = useState('');
  const [sortOpen, setSortOpen] = useState(false);
  const [readingMode, setReadingMode] = useState(false);

  const shellBeforeReading = useRef(sidebarCollapsed);
  const readingModeRef = useRef(false);
  const readerScrollRef = useRef<HTMLElement>(null);
  const splitRootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    readingModeRef.current = readingMode;
  }, [readingMode]);

  useEffect(
    () => () => {
      if (readingModeRef.current) setSidebarCollapsed(shellBeforeReading.current);
    },
    [setSidebarCollapsed],
  );

  // ---- 可拖拽分割栏 ----
  const startResize = useCallback((event: React.MouseEvent) => {
    event.preventDefault();
    setResizing(true);
    const rootLeft = splitRootRef.current?.getBoundingClientRect().left ?? 0;
    let latestWidth = explorerWidth;

    const onMouseMove = (moveEvent: MouseEvent) => {
      const next = Math.round(
        Math.min(MAX_EXPLORER_WIDTH, Math.max(MIN_EXPLORER_WIDTH, moveEvent.clientX - rootLeft)),
      );
      latestWidth = next;
      setExplorerWidth(next);
    };

    const onMouseUp = () => {
      setResizing(false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      try {
        window.localStorage.setItem(EXPLORER_WIDTH_KEY, String(latestWidth));
      } catch {
        /* ignore */
      }
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }, [explorerWidth]);

  const resetExplorerWidth = useCallback(() => {
    setExplorerWidth(DEFAULT_EXPLORER_WIDTH);
    try {
      window.localStorage.setItem(EXPLORER_WIDTH_KEY, String(DEFAULT_EXPLORER_WIDTH));
    } catch {
      /* ignore */
    }
  }, []);

  const enterReadingMode = () => {
    shellBeforeReading.current = sidebarCollapsed;
    setExplorerCollapsed(true);
    setReadingMode(true);
    setSidebarCollapsed(true);
  };

  const exitReadingMode = () => {
    setExplorerCollapsed(false);
    setReadingMode(false);
    setSidebarCollapsed(shellBeforeReading.current);
  };

  const leaveReadingMode = () => {
    if (readingMode) setSidebarCollapsed(shellBeforeReading.current);
    setReadingMode(false);
  };

  const toggleReadingMode = () => {
    if (readingMode) exitReadingMode();
    else enterReadingMode();
  };

  useEffect(() => {
    if (!readingMode || newDocOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExplorerCollapsed(false);
        setReadingMode(false);
        setSidebarCollapsed(shellBeforeReading.current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [readingMode, newDocOpen, setSidebarCollapsed]);

  useEffect(() => {
    setNewDocOpen(searchParams.get('new') === '1');
  }, [searchParams]);

  const closeNewDocument = () => {
    setNewDocOpen(false);
    if (searchParams.has('new')) {
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  };

  const createDocument = async () => {
    const title = newTitle.trim();
    if (!title) return;
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
        .replace(/^-|-$/g, '') || `document-${Date.now()}`;
    const path = newPath.trim() || `/users/${currentUser.email}/${slug}`;
    setCreating(true);
    try {
      const created = await api.createDocument({
        title,
        path,
        content: newContent || `# ${title}\n`,
        content_type: 'text/markdown',
        tags: [],
      });
      await refreshMemory();
      closeNewDocument();
      setNewTitle('');
      setNewPath('');
      setNewContent('');
      navigate(`/memory${created.path}`);
      toast('文档已创建');
    } catch {
      toast('文档创建失败，请检查路径权限后重试');
    } finally {
      setCreating(false);
    }
  };

  const favoritesMode = searchParams.get('view') === 'favorites';
  const fullPath = splat ? `/${splat}` : '';

  const pathNs: Namespace = fullPath ? namespaceOfPath(fullPath) : 'personal';
  const [ns, setNs] = useState<Namespace>(pathNs);
  const [prevPathNs, setPrevPathNs] = useState(pathNs);
  if (pathNs !== prevPathNs) {
    setPrevPathNs(pathNs);
    setNs(pathNs);
  }

  const starredIds = useMemo(() => new Set(documents.filter((doc) => doc.starred).map((doc) => doc.id)), [documents]);
  const toggleStar = async (doc: MemoryDoc) => {
    try {
      await persistStar(doc);
      toast(doc.starred ? '已取消收藏' : '已收藏');
    } catch {
      toast('收藏更新失败，请重试');
    }
  };

  const [sort, setSort] = useState<SortKey>('time');
  const [mobileTab, setMobileTab] = useState<'explorer' | 'reader'>('explorer');
  const autoReaderRef = useRef(false);
  const [visibleDocs, setVisibleDocs] = useState(LIST_BATCH_SIZE);
  const listSentinelRef = useRef<HTMLDivElement>(null);

  const urlDoc = useMemo(() => documents.find((d) => d.path === fullPath), [documents, fullPath]);

  useEffect(() => {
    if (!autoReaderRef.current && splat && urlDoc) {
      autoReaderRef.current = true;
      setMobileTab('reader');
    }
  }, [splat, urlDoc]);

  const namespaceTrees = useMemo<Record<Namespace, typeof memoryTree>>(() => {
    const users = memoryTree.find((node) => node.path === '/users');
    const bots = memoryTree.find((node) => node.path === '/agents');
    const shared = memoryTree.filter((node) => node.path !== '/users' && node.path !== '/agents');
    return {
      personal: users?.children ?? (users ? [users] : []),
      bots: bots?.children ?? (bots ? [bots] : []),
      shared,
    };
  }, [memoryTree]);

  const defaultDirs = useMemo<Record<Namespace, string>>(
    () => ({
      personal:
        namespaceTrees.personal.find((node) => node.path === `/users/${currentUser.email}`)?.path ||
        namespaceTrees.personal[0]?.path ||
        '/users',
      bots: namespaceTrees.bots[0]?.path || '/agents',
      shared: namespaceTrees.shared[0]?.path || '/',
    }),
    [currentUser.email, namespaceTrees],
  );

  const currentDir = useMemo(() => {
    if (urlDoc) return parentDir(urlDoc.path);
    if (fullPath) return fullPath;
    if (currentUser.whitelisted === false) return '__identity_pending__';
    return defaultDirs[ns];
  }, [currentUser.whitelisted, defaultDirs, urlDoc, fullPath, ns]);

  const dirDocs = useMemo(() => {
    const list = docsInDir(documents, currentDir);
    return sort === 'title' ? [...list].sort((a, b) => a.title.localeCompare(b.title)) : list;
  }, [currentDir, documents, sort]);

  const favorites = useMemo(() => {
    const list = documents.filter((d) => starredIds.has(d.id));
    return sort === 'title' ? [...list].sort((a, b) => a.title.localeCompare(b.title)) : list;
  }, [documents, starredIds, sort]);

  const baseListDocs = favoritesMode ? favorites : dirDocs;
  const trimmedQuery = filterQuery.trim().toLowerCase();
  const listDocs = useMemo(() => {
    if (!trimmedQuery) return baseListDocs;
    return baseListDocs.filter(
      (d) => d.title.toLowerCase().includes(trimmedQuery) || d.path.toLowerCase().includes(trimmedQuery),
    );
  }, [baseListDocs, trimmedQuery]);

  const readerDoc =
    urlDoc ??
    listDocs.find((d) => d.contentType !== 'html') ??
    listDocs[0] ??
    baseListDocs.find((d) => d.contentType !== 'html') ??
    baseListDocs[0];
  const listKey = `${favoritesMode ? 'favorites' : currentDir}:${sort}:${trimmedQuery}`;
  const [previousListKey, setPreviousListKey] = useState(listKey);
  if (previousListKey !== listKey) {
    setPreviousListKey(listKey);
    setVisibleDocs(LIST_BATCH_SIZE);
  }

  useEffect(() => {
    const sentinel = listSentinelRef.current;
    if (!sentinel || visibleDocs >= listDocs.length) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setVisibleDocs((count) => Math.min(count + LIST_BATCH_SIZE, listDocs.length));
      },
      { rootMargin: '240px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [listDocs.length, visibleDocs]);

  const switchNs = (next: Namespace) => {
    if (next === ns && !favoritesMode) return;
    setNs(next);
    setFilterQuery('');
    navigate(`/memory${defaultDirs[next]}`);
    setMobileTab('explorer');
  };

  const openDoc = (doc: MemoryDoc) => {
    navigate(`/memory${doc.path}${favoritesMode ? '?view=favorites' : ''}`);
    setMobileTab('reader');
  };

  const toggleFavoritesMode = () => {
    if (favoritesMode) {
      const next = new URLSearchParams(searchParams);
      next.delete('view');
      setSearchParams(next, { replace: true });
    } else {
      setSearchParams({ view: 'favorites' });
    }
    setMobileTab('explorer');
  };

  const desktopExplorerStyle =
    !readingMode && !explorerCollapsed
      ? ({ '--explorer-w': `${explorerWidth}px` } as React.CSSProperties)
      : undefined;

  return (
    <div className="bg-[var(--bg-0)] lg:h-[100dvh] lg:overflow-hidden">
      {/* 窄屏双 Tab 切换 */}
      <div className="flex gap-1 border-b border-[var(--border-subtle)] px-3 py-1.5 lg:hidden">
        {(
          [
            { key: 'explorer', label: '目录与文档', icon: FolderTreeIcon },
            { key: 'reader', label: '阅读', icon: BookOpen },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setMobileTab(t.key)}
              className={cn(
                'flex h-9 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-medium transition-colors',
                mobileTab === t.key ? 'bg-accent-soft text-accent' : 'text-3 hover:text-2',
              )}
            >
              <Icon size={13} /> {t.label}
            </button>
          );
        })}
      </div>

      {/* 边到边双栏工作区 + 可拖拽分割线 */}
      <div ref={splitRootRef} className="relative flex h-full w-full">
        {/* 左栏：极简知识库导航 */}
        {!readingMode && (
        <aside
          style={desktopExplorerStyle}
          className={cn(
            'relative shrink-0 flex-col border-r-0 border-[var(--border-subtle)] bg-[var(--bg-0)] lg:flex lg:h-full lg:overflow-hidden lg:border-r',
            explorerCollapsed ? 'hidden lg:flex lg:w-[40px]' : 'w-full lg:w-[var(--explorer-w)]',
            mobileTab === 'explorer' ? 'flex' : 'hidden',
          )}
        >
          {explorerCollapsed ? (
            <div className="hidden h-full flex-col items-center gap-2 py-2.5 lg:flex">
              <button
                type="button"
                onClick={() => {
                  setExplorerCollapsed(false);
                  leaveReadingMode();
                }}
                className="flex h-7 w-7 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
                title="展开导航"
                aria-label="展开导航"
              >
                <PanelLeftOpen size={15} />
              </button>
              <button
                type="button"
                onClick={() => setNewDocOpen(true)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
                title="新建文档"
                aria-label="新建文档"
              >
                <Plus size={15} />
              </button>
            </div>
          ) : (
            <div className="flex h-full min-h-0 flex-col">
              {/* Row 1：极简文字标签页（个人 · Bots · 共享）+ 收藏/新建/收起 */}
              <div className="flex h-12 shrink-0 items-center gap-1 border-b border-[var(--border-subtle)] px-3">
                <div className="flex min-w-0 flex-1 items-center gap-0.5">
                  {NS_ORDER.map((key) => {
                    const active = !favoritesMode && ns === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => switchNs(key)}
                        className={cn(
                          'relative shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[12.5px] transition-colors',
                          active ? 'font-semibold text-1' : 'text-3 hover:bg-[var(--bg-2)] hover:text-2',
                        )}
                      >
                        {NS_LABEL[key]}
                        {active && (
                          <span className="absolute inset-x-2 -bottom-[11px] h-[2px] rounded-full bg-accent" />
                        )}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={toggleFavoritesMode}
                  title={favoritesMode ? '返回目录' : `我的收藏 (${favorites.length})`}
                  aria-label="收藏视图"
                  className={cn(
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors',
                    favoritesMode ? 'bg-accent-soft text-accent' : 'text-3 hover:bg-[var(--bg-2)] hover:text-1',
                  )}
                >
                  <Star size={14} className={favoritesMode ? 'fill-accent text-accent' : ''} />
                </button>

                <button
                  type="button"
                  onClick={() => setNewDocOpen(true)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
                  title="新建文档"
                  aria-label="新建文档"
                >
                  <Plus size={15} />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setExplorerCollapsed(true);
                    leaveReadingMode();
                  }}
                  className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1 lg:flex"
                  title="收起导航"
                  aria-label="收起导航"
                >
                  <PanelLeftClose size={14} />
                </button>
              </div>

              {/* Row 2：无硬边框轻筛选框 */}
              <div className="shrink-0 px-2.5 py-2">
                <div className="relative">
                  <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-3" />
                  <input
                    value={filterQuery}
                    onChange={(event) => setFilterQuery(event.target.value)}
                    placeholder={favoritesMode ? '筛选收藏…' : '筛选文档…'}
                    aria-label="筛选文档"
                    className="h-8 w-full rounded-full border border-[var(--border-subtle)] bg-[var(--bg-1)] pl-8 pr-7 text-[12.5px] text-1 placeholder:text-3 outline-none transition-colors focus:border-[var(--accent)] focus:bg-[var(--bg-elev)] focus-visible:shadow-none"
                  />
                  {filterQuery && (
                    <button
                      type="button"
                      onClick={() => setFilterQuery('')}
                      aria-label="清空筛选"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-3 hover:text-1"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>

              {/* 可折叠目录树（极简区段头，无冗余标签） */}
              {!favoritesMode && (
                <div className="shrink-0 border-b border-[var(--border-subtle)]/70 pb-1.5">
                  <button
                    type="button"
                    onClick={() => setFolderTreeOpen((open) => !open)}
                    className="flex w-full items-center gap-1 px-3 py-1 text-left text-[11px] font-medium text-3 transition-colors hover:text-1"
                    aria-expanded={folderTreeOpen}
                  >
                    <ChevronDown
                      size={12}
                      className={cn('shrink-0 transition-transform duration-150', !folderTreeOpen && '-rotate-90')}
                    />
                    <span className="shrink-0">目录</span>
                    {!folderTreeOpen && currentDir && currentDir !== '__identity_pending__' && (
                      <span className="ml-1 min-w-0 flex-1 truncate font-mono text-[11px] font-normal text-3">
                        · {currentDir}
                      </span>
                    )}
                  </button>
                  {folderTreeOpen && (
                    <div className="max-h-[210px] overflow-y-auto px-2 lg:max-h-[33vh]">
                      <FolderTree nodes={namespaceTrees[ns]} selectedPath={currentDir} />
                    </div>
                  )}
                </div>
              )}

              {/* 文档列表 */}
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex shrink-0 items-center justify-between px-3 pb-1 pt-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-3">
                    {favoritesMode ? (
                      <>
                        <span className="text-accent">我的收藏 · {listDocs.length}</span>
                        <button
                          type="button"
                          onClick={toggleFavoritesMode}
                          className="rounded px-1.5 py-0.5 text-[11px] text-3 hover:bg-[var(--bg-2)] hover:text-1"
                        >
                          返回
                        </button>
                      </>
                    ) : (
                      <span>文档 · {listDocs.length}</span>
                    )}
                  </div>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setSortOpen((o) => !o)}
                      className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
                    >
                      {SORT_LABEL[sort]}
                      <ChevronDown size={11} className={cn('transition-transform', sortOpen && 'rotate-180')} />
                    </button>
                    {sortOpen && (
                      <>
                        <div className="fixed inset-0 z-20" onClick={() => setSortOpen(false)} />
                        <div className="glass absolute right-0 top-full z-30 mt-1 w-[104px] rounded-lg p-1 shadow-modal">
                          {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => {
                                setSort(k);
                                setSortOpen(false);
                              }}
                              className={cn(
                                'flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[11.5px] transition-colors',
                                sort === k ? 'bg-accent-soft text-accent' : 'text-2 hover:bg-[var(--bg-3)]',
                              )}
                            >
                              {SORT_LABEL[k]}
                              {sort === k && <Check size={11} />}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto pb-3">
                  {listDocs.length === 0 ? (
                    trimmedQuery ? (
                      <EmptyState title="未找到匹配文档" description="换一个关键词试试" className="py-14" />
                    ) : favoritesMode ? (
                      <EmptyState title="收藏为空" description="星标任意文档后会汇集到这里" className="py-14" />
                    ) : (
                      <EmptyState title="此目录暂无文档" description="切换上方目录或点击 + 新建" className="py-14" />
                    )
                  ) : (
                    <div>
                      {listDocs.slice(0, visibleDocs).map((d) => (
                        <DocCard
                          key={d.id}
                          doc={d}
                          starred={starredIds.has(d.id)}
                          selected={readerDoc?.id === d.id}
                          showFullPath={favoritesMode}
                          onSelect={openDoc}
                          onToggleStar={favoritesMode ? undefined : toggleStar}
                          onUnstar={favoritesMode ? toggleStar : undefined}
                        />
                      ))}
                      {visibleDocs < listDocs.length && (
                        <div
                          ref={listSentinelRef}
                          className="flex h-10 items-center justify-center font-mono text-[11px] text-3"
                        >
                          加载更多 · {visibleDocs} / {listDocs.length}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 拖拽分割线（8px 隐形热区，hover/拖拽时亮起 2px 细线，双击复位） */}
          {!explorerCollapsed && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖拽调整导航栏宽度"
              title="拖拽调整宽度（双击复位）"
              onMouseDown={startResize}
              onDoubleClick={resetExplorerWidth}
              className="group/resizer absolute -right-1 top-0 z-20 hidden h-full w-2 cursor-col-resize select-none lg:block"
            >
              <div
                className={cn(
                  'mx-auto h-full w-[2px] transition-colors duration-150',
                  resizing
                    ? 'bg-accent/40'
                    : 'bg-transparent group-hover/resizer:bg-[var(--border-strong)]',
                )}
              />
            </div>
          )}
        </aside>
        )}

        {/* 右栏：全幅阅读与交互工作室 */}
        <section
          className={cn(
            'relative min-w-0 flex-1 flex-col bg-[var(--bg-0)] lg:flex lg:h-full lg:overflow-hidden',
            mobileTab === 'reader' ? 'flex' : 'hidden',
            resizing && 'pointer-events-none select-none',
          )}
        >
          <section ref={readerScrollRef} className="min-w-0 flex-1 lg:h-full lg:overflow-y-auto">
            {readerDoc ? (
              <DocReader
                doc={readerDoc}
                siblings={baseListDocs}
                starred={starredIds.has(readerDoc.id)}
                onToggleStar={toggleStar}
                readingMode={readingMode}
                onToggleReadingMode={toggleReadingMode}
                scrollContainerRef={readerScrollRef}
              />
            ) : (
              <EmptyState
                title="选择一篇文档开始阅读"
                description="在左侧目录与文档列表中选择一篇，或点击 + 新建文档"
                className="py-24"
              />
            )}
          </section>
          <ReadingProgress containerRef={readerScrollRef} resetKey={readerDoc?.id} />
        </section>
      </div>

      <Modal open={newDocOpen} title="新建 Memory 文档" eyebrow="NEW DOCUMENT" onClose={closeNewDocument}>
        <div className="space-y-3">
          <input
            autoFocus
            value={newTitle}
            onChange={(event) => setNewTitle(event.target.value)}
            placeholder="标题"
            className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 text-[13px] text-1 outline-none focus:border-accent"
          />
          <input
            value={newPath}
            onChange={(event) => setNewPath(event.target.value)}
            placeholder={`/users/${currentUser.email}/文档路径（可选）`}
            className="h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 font-mono text-[12px] text-1 outline-none focus:border-accent"
          />
          <textarea
            value={newContent}
            onChange={(event) => setNewContent(event.target.value)}
            rows={8}
            placeholder="Markdown 正文"
            className="w-full resize-y rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 py-2 text-[13px] text-1 outline-none focus:border-accent"
          />
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={closeNewDocument}
            className="xvi-btn-ghost px-3.5 py-2 text-[12.5px]"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void createDocument()}
            disabled={!newTitle.trim() || creating}
            className="xvi-btn-primary px-3.5 py-2 text-[12.5px] disabled:opacity-40"
          >
            {creating ? '创建中…' : '创建文档'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
