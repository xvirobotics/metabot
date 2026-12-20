import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Blocks,
  Bot,
  CornerDownLeft,
  FilePlus2,
  FileText,
  FolderKanban,
  LayoutGrid,
  MessageSquare,
  Moon,
  Plus,
  Search,
  Sun,
  Target,
  Terminal,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '@/lib/utils';
import { useTheme } from '@/lib/theme-context';
import { useRealData } from '@/data/real-data';
import { api, type SearchResult } from '../../lib/api';
import { pmApi, type PmProjectSummary } from '../../lib/pm-api';

/**
 * CommandPalette — ⌘K 全局命令面板
 * 分组：操作 · 页面 · 项目 · 文档 · Skills · Agents；↑↓ 选择、Enter 执行、Esc 关闭。
 */

interface ResultItem {
  key: string;
  icon: React.ReactNode;
  primary: string;
  secondary?: string;
  right?: string;
  run: () => void;
}

interface Group {
  name: string;
  items: ResultItem[];
}

function cleanSearchSnippet(snippet: string | undefined, fallbackPath: string): string {
  if (!snippet) return fallbackPath;
  if (/<!doctype|<html|<head|<style|<script|data:image\/|;base64,/i.test(snippet)) {
    return fallbackPath;
  }
  const plain = snippet.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain || /[A-Za-z0-9+/=]{32,}/.test(plain)) {
    return fallbackPath;
  }
  return plain.slice(0, 88);
}

function renderHighlight(text: string, query: string) {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-[var(--accent-soft)] px-0.5 text-[var(--accent-ink)]">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

let projectCache: PmProjectSummary[] | null = null;

function iconBox(node: React.ReactNode, tone: 'accent' | 'neutral' = 'neutral') {
  return (
    <span
      className={cn(
        'flex h-8 w-8 items-center justify-center rounded-lg',
        tone === 'accent' ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]' : 'bg-[var(--bg-2)] text-2',
      )}
    >
      {node}
    </span>
  );
}

export default function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [pmProjects, setPmProjects] = useState<PmProjectSummary[]>(() => projectCache ?? []);
  const [remoteDocs, setRemoteDocs] = useState<SearchResult[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const { agents, documents, skills } = useRealData();

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setQuery('');
      setActiveIdx(0);
    }
  }

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    if (!projectCache) {
      pmApi
        .listProjects({ activeOnly: true })
        .then((r) => {
          projectCache = r.projects;
          setPmProjects(r.projects);
        })
        .catch(() => undefined);
    }
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) {
      setRemoteDocs([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void api
        .searchMemory(q, 6)
        .then(({ results }) => {
          if (active) setRemoteDocs(results);
        })
        .catch(() => undefined);
    }, 160);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const groups = useMemo<Group[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (...fields: (string | null | undefined)[]) => !q || fields.some((f) => f?.toLowerCase().includes(q));
    const go = (to: string) => () => {
      onClose();
      navigate(to);
    };

    const actions: ResultItem[] = [
      { key: 'a-register', icon: iconBox(<Plus size={15} />, 'accent'), primary: '注册项目', secondary: '登记 GitLab / 数据 / 文档三大路径', run: go('/projects?new=1'), kw: 'register project 注册 登记 新项目' },
      { key: 'a-newdoc', icon: iconBox(<FilePlus2 size={15} />, 'accent'), primary: '新建文档', secondary: '在自己的 Memory 空间创建文档', run: go('/memory?new=1'), kw: 'new document 新建 文档 memory' },
      {
        key: 'a-theme',
        icon: iconBox(theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />),
        primary: theme === 'dark' ? '切换到浅色外观' : '切换到深色外观',
        run: () => {
          toggleTheme();
          onClose();
        },
        kw: 'theme dark light 主题 深色 浅色 外观',
      },
    ]
      .filter((a) => match(a.primary, a.secondary, a.kw))
      .map(({ kw: _kw, ...rest }) => rest);

    const pages: ResultItem[] = [
      { key: 'p-home', icon: iconBox(<LayoutGrid size={15} />), primary: '项目星图', to: '/', kw: 'home atlas 星图 首页' },
      { key: 'p-projects', icon: iconBox(<FolderKanban size={15} />), primary: '全部项目', to: '/projects', kw: 'projects 项目 列表' },
      { key: 'p-milestones', icon: iconBox(<Target size={15} />), primary: '里程碑', to: '/milestones', kw: 'milestone 里程碑' },
      { key: 'p-analytics', icon: iconBox(<BarChart3 size={15} />), primary: '效能分析', to: '/analytics', kw: 'analytics 分析 健康' },
      { key: 'p-memory', icon: iconBox(<FileText size={15} />), primary: 'Memory 知识库', to: '/memory', kw: 'memory 文档 知识库' },
      { key: 'p-chat', icon: iconBox(<MessageSquare size={15} />), primary: 'Chat', to: '/chat', kw: 'chat 对话 聊天' },
      { key: 'p-agents', icon: iconBox(<Bot size={15} />), primary: 'Agents', to: '/agents', kw: 'agents 机器人' },
      { key: 'p-skills', icon: iconBox(<Blocks size={15} />), primary: 'Skills 技能库', to: '/skills', kw: 'skills 技能' },
      { key: 'p-cli', icon: iconBox(<Terminal size={15} />), primary: 'CLI 令牌', to: '/cli', kw: 'cli token 令牌 终端' },
    ]
      .filter((p) => (q ? match(p.primary, p.kw) : false))
      .map(({ kw: _kw, to, ...rest }) => ({ ...rest, run: go(to) }));

    const projects: ResultItem[] = pmProjects
      .filter((p) => match(p.name, p.slug, p.description, p.owners.join(' '), p.workstreamName))
      .slice(0, q ? 6 : 4)
      .map((p) => ({
        key: `pr-${p.slug}`,
        icon: iconBox(<FolderKanban size={15} />),
        primary: p.name,
        secondary: p.latestProgress || p.description || p.slug,
        right: p.workstreamName || undefined,
        run: go(`/projects/${encodeURIComponent(p.slug)}`),
      }));

    const localDocs: ResultItem[] = documents
      .filter((d) => match(d.title, d.path, d.tags.join(' ')))
      .slice(0, q ? 3 : 3)
      .map((d) => ({
        key: `m-${d.id}`,
        icon: iconBox(<FileText size={15} />),
        primary: d.title,
        secondary: d.path,
        right: d.contentType === 'md' ? '文档' : 'HTML',
        run: go(`/memory${d.path}`),
      }));

    const seenDocPaths = new Set(localDocs.map((d) => d.secondary));
    const mergedDocs: ResultItem[] = q
      ? [
          ...localDocs,
          ...remoteDocs
            .filter((d) => !seenDocPaths.has(d.path))
            .slice(0, Math.max(0, 3 - localDocs.length))
            .map((d) => ({
              key: `rm-${d.id}`,
              icon: iconBox(<FileText size={15} />),
              primary: d.title,
              secondary: cleanSearchSnippet(d.snippet, d.path),
              right: d.content_type === 'text/html' ? 'HTML' : '文档',
              run: go(`/memory${d.path}`),
            })),
        ]
      : localDocs;

    const skillResults: ResultItem[] = q
      ? skills
          .filter((s) => match(s.name, s.description, s.tags.join(' ')))
          .slice(0, 5)
          .map((s) => ({
            key: `s-${s.name}`,
            icon: iconBox(<Blocks size={15} />),
            primary: s.name,
            secondary: s.description,
            right: s.version ? `v${s.version}` : undefined,
            run: go(`/skills/${s.name}`),
          }))
      : [];

    const agentResults: ResultItem[] = q
      ? agents
          .filter((a) => match(a.name, a.owner, a.description))
          .slice(0, 5)
          .map((a) => ({
            key: `a-${a.name}`,
            icon: iconBox(<Bot size={15} />),
            primary: a.name,
            secondary: a.description || a.owner,
            right: a.online ? '在线' : undefined,
            run: go(`/chat?agent=${a.name}`),
          }))
      : [];

    return [
      { name: '操作', items: actions },
      { name: '页面', items: pages },
      { name: q ? '项目' : '最近项目', items: projects },
      { name: q ? '知识库' : '最近文档', items: mergedDocs },
      { name: '技能', items: skillResults },
      { name: 'Agents', items: agentResults },
    ].filter((g) => g.items.length > 0);
  }, [agents, documents, navigate, onClose, pmProjects, query, remoteDocs, skills, theme, toggleTheme]);

  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, flat.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      flat[activeIdx]?.run();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  if (!open) return null;
  let runningIdx = -1;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center bg-black/30 px-4 pt-[12vh] backdrop-blur-[2px] animate-in fade-in-0 duration-150"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-label="命令面板"
        className="w-[640px] max-w-full overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elev)] shadow-[var(--elev-shadow)] animate-in fade-in-0 zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-[var(--border-subtle)] px-4">
          <Search size={18} className="shrink-0 text-3" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="搜索项目、知识库、Agent，或输入命令…"
            aria-label="搜索"
            className="h-14 w-full bg-transparent text-[15px] text-1 outline-none placeholder:text-3 focus:outline-none focus-visible:shadow-none"
          />
          <kbd className="kbd">Esc</kbd>
        </div>

        <div className="relative">
          <div ref={listRef} className="max-h-[44vh] overflow-y-auto px-2 pb-8 pt-2">
          {groups.length === 0 && (
            <div className="px-4 py-12 text-center">
              <p className="text-[14px] font-medium text-1">没有找到「{query}」</p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate(`/search?q=${encodeURIComponent(query)}`);
                }}
                className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-[var(--accent-ink)] hover:underline"
              >
                在全局搜索中查找 <ArrowRight size={13} />
              </button>
            </div>
          )}
          {groups.map((group) => (
            <div key={group.name} className="mb-1.5">
              <div className="px-3 pb-1 pt-2 text-[12px] font-medium text-3">{group.name}</div>
              {group.items.map((item) => {
                runningIdx += 1;
                const idx = runningIdx;
                const active = idx === activeIdx;
                return (
                  <button
                    key={item.key}
                    type="button"
                    data-idx={idx}
                    onMouseMove={() => setActiveIdx(idx)}
                    onClick={item.run}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors',
                      active ? 'bg-[var(--bg-2)]' : 'bg-transparent',
                    )}
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-1">
                        {renderHighlight(item.primary, query)}
                      </span>
                      {item.secondary && (
                        <span className="block truncate text-[12.5px] text-3">
                          {renderHighlight(item.secondary, query)}
                        </span>
                      )}
                    </span>
                    {item.right && <span className="shrink-0 text-[12px] text-3">{item.right}</span>}
                    {active && <CornerDownLeft size={14} className="shrink-0 text-3" />}
                  </button>
                );
              })}
            </div>
          ))}
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-gradient-to-t from-[var(--bg-elev)] to-transparent"
          />
        </div>

        <div className="flex items-center gap-4 border-t border-[var(--border-subtle)] bg-[var(--bg-1)] px-4 py-2.5 text-[12px] text-3">
          <span className="flex items-center gap-1.5"><kbd className="kbd">↑</kbd><kbd className="kbd">↓</kbd> 选择</span>
          <span className="flex items-center gap-1.5"><kbd className="kbd">↵</kbd> 打开</span>
          <span className="flex items-center gap-1.5"><kbd className="kbd">Esc</kbd> 关闭</span>
          {query.trim() && (
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate(`/search?q=${encodeURIComponent(query.trim())}`);
              }}
              className="ml-auto inline-flex items-center gap-1 font-medium text-[var(--accent-ink)] hover:underline"
            >
              在全局搜索中查看全部 <ArrowRight size={12} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
