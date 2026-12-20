import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Archive, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ChatSession } from '@/data/mock';
import { relTime } from '@/data/mock';
import { Avatar } from '@/components/shared';

/**
 * SessionList — 左栏会话列表（280px）
 * 分组 AGENT / USER / GROUP；行 56px；选中 accent-soft + 2px accent 条；
 * 未读徽标 accent 实心圆（清除时 scale→0）；进行中 Run 名称旁脉冲青点。
 */

interface Props {
  sessions: ChatSession[];
  activeId: string;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onSelect: (id: string) => void;
  onNewSession: () => void;
  onRename?: (id: string, title: string) => void;
  onArchive?: (id: string) => void;
  onDelete?: (id: string) => void;
}

const GROUP_ORDER: { key: ChatSession['kind']; label: string }[] = [
  { key: 'agent', label: 'AGENT' },
  { key: 'user', label: 'USER' },
  { key: 'group', label: 'GROUP' },
];

/** 在线点（带运行中脉冲涟漪） */
function PresenceDot({ online, running }: { online: boolean; running?: boolean }) {
  if (!online) return null;
  return (
    <span className="absolute -bottom-0.5 -right-0.5 flex h-2.5 w-2.5">
      {running && (
        <span
          className="absolute inline-flex h-full w-full rounded-full bg-accent"
          style={{ animation: 'pulse-ring 1.6s ease-out infinite' }}
        />
      )}
      <span className="relative inline-flex h-2.5 w-2.5 rounded-full border-2 border-[var(--bg-1)] bg-ok" />
    </span>
  );
}

function GroupAvatarStack({ participants }: { participants: string[] }) {
  const shown = participants.slice(0, 3);
  return (
    <span className="relative flex h-8 w-8 shrink-0 items-center">
      {shown.map((p, i) => (
        <span key={p} className="absolute" style={{ left: i * 10, zIndex: 3 - i }}>
          <Avatar id={p} type={p.startsWith('metabot-') ? 'agent' : 'user'} size={20} />
        </span>
      ))}
    </span>
  );
}

export default function SessionList({
  sessions,
  activeId,
  collapsed = false,
  onToggleCollapsed,
  onSelect,
  onNewSession,
  onRename,
  onArchive,
  onDelete,
}: Props) {
  const [q, setQ] = useState('');
  const [menuId, setMenuId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    if (!kw) return sessions;
    return sessions.filter((s) => s.name.toLowerCase().includes(kw) || s.lastMessage.toLowerCase().includes(kw));
  }, [sessions, q]);

  return (
    <motion.aside
      initial={{ x: -16, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className="flex h-full w-full flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-1)]"
    >
      {/* 栏头 */}
      <div
        className={cn(
          'flex h-14 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3',
          collapsed && 'lg:justify-center lg:px-2',
        )}
      >
        <h3 className={cn('text-[15px] font-semibold text-1', collapsed && 'lg:hidden')}>会话</h3>
        <div className="flex items-center gap-1">
          <button
            onClick={onNewSession}
            className={cn(
              'flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[12px] text-accent transition-colors hover:border-accent/40 hover:bg-accent-soft',
              collapsed && 'lg:hidden',
            )}
          >
            <Plus size={13} /> 新会话
          </button>
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="hidden h-8 w-8 items-center justify-center rounded-lg text-3 transition-colors hover:bg-[var(--bg-3)] hover:text-1 lg:flex"
            title={collapsed ? '展开会话列表' : '收起会话列表'}
            aria-label={collapsed ? '展开会话列表' : '收起会话列表'}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>
      </div>

      {/* 搜索 */}
      <div className={cn('shrink-0 px-3 pt-3', collapsed && 'lg:px-2')}>
        <div
          className={cn(
            'flex h-8 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-2.5 transition-colors focus-within:border-accent/40',
            collapsed && 'lg:hidden',
          )}
        >
          <Search size={13} className="shrink-0 text-3" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索会话…"
            className="w-full bg-transparent text-[12px] text-1 outline-none placeholder:text-3"
          />
        </div>
        {collapsed && (
          <button
            type="button"
            onClick={onNewSession}
            className="hidden h-9 w-full items-center justify-center rounded-lg border border-[var(--border-subtle)] text-accent transition-colors hover:border-accent/40 hover:bg-accent-soft lg:flex"
            title="新会话"
            aria-label="新会话"
          >
            <Plus size={15} />
          </button>
        )}
      </div>

      {/* 分组列表 */}
      <div className={cn('flex-1 overflow-y-auto px-2 pb-4 pt-3', collapsed && 'lg:px-1.5')}>
        {GROUP_ORDER.map(({ key, label }) => {
          const rows = filtered.filter((s) => s.kind === key);
          if (rows.length === 0) return null;
          return (
            <div key={key} className="mb-3">
              <div className={cn('hud-label px-2 pb-1.5', collapsed && 'lg:hidden')}>{label}</div>
              <div className="space-y-0.5">
                {rows.map((s) => {
                  const active = s.id === activeId;
                  return (
                    <div
                      key={s.id}
                      onClick={() => onSelect(s.id)}
                      onKeyDown={(event) => event.key === 'Enter' && onSelect(s.id)}
                      role="button"
                      tabIndex={0}
                      title={collapsed ? s.name : undefined}
                      aria-label={collapsed ? `打开会话 ${s.name}` : undefined}
                      className={cn(
                        'group relative flex h-14 w-full items-center gap-2.5 rounded-lg px-2 text-left transition-colors duration-200',
                        active ? 'bg-accent-soft' : 'hover:bg-[var(--bg-3)]',
                        collapsed && 'lg:justify-center lg:px-0',
                      )}
                      style={{ contentVisibility: 'auto', containIntrinsicSize: '56px' }}
                    >
                      {active && (
                        <span className="absolute left-0 top-1/2 h-6 w-0.5 -translate-y-1/2 rounded-full bg-accent" />
                      )}
                      <span className="relative">
                        {s.kind === 'group' ? (
                          <GroupAvatarStack participants={s.participants} />
                        ) : (
                          <Avatar id={s.name} type={s.kind === 'agent' ? 'agent' : 'user'} size={32} />
                        )}
                        {s.kind !== 'group' && <PresenceDot online={s.online} running={s.running} />}
                      </span>
                      <span className={cn('min-w-0 flex-1', collapsed && 'lg:hidden')}>
                        <span className="flex items-center gap-1.5">
                          <span className={cn('truncate text-[13px] font-medium', active ? 'text-1' : 'text-2')}>
                            {s.name}
                          </span>
                          {s.running && (
                            <span className="relative flex h-1.5 w-1.5 shrink-0" title="Run 进行中">
                              <span
                                className="absolute h-full w-full rounded-full bg-accent"
                                style={{ animation: 'pulse-ring 1.6s ease-out infinite' }}
                              />
                              <span className="relative h-1.5 w-1.5 rounded-full bg-accent" />
                            </span>
                          )}
                          {s.kind === 'group' && (
                            <span className="mono shrink-0 text-[11px] text-3">{s.participants.length}</span>
                          )}
                        </span>
                        <span className="block truncate text-[12px] text-3">{s.lastMessage}</span>
                      </span>
                      <span className={cn('flex shrink-0 flex-col items-end gap-1', collapsed && 'lg:hidden')}>
                        <span className="mono text-[11px] text-3">{relTime(s.lastTime)}</span>
                        <AnimatePresence>
                          {s.unread > 0 && (
                            <motion.span
                              initial={{ scale: 0 }}
                              animate={{ scale: 1 }}
                              exit={{ scale: 0, opacity: 0 }}
                              transition={{ type: 'spring', stiffness: 500, damping: 24 }}
                              className="flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 font-mono text-[11px] font-semibold text-[var(--bg-0)]"
                            >
                              {s.unread}
                            </motion.span>
                          )}
                        </AnimatePresence>
                      </span>
                      {collapsed && s.unread > 0 && (
                        <span className="absolute right-0.5 top-0.5 hidden h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-0.5 font-mono text-[11px] font-semibold text-[var(--bg-0)] lg:flex">
                          {s.unread}
                        </span>
                      )}
                      <span className={cn('relative', collapsed && 'lg:hidden')}>
                        <button
                          onClick={(event) => {
                            event.stopPropagation();
                            setMenuId((id) => (id === s.id ? null : s.id));
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-md text-3 opacity-0 transition-opacity hover:bg-[var(--bg-3)] hover:text-1 group-hover:opacity-100"
                          aria-label="会话操作"
                        >
                          <MoreHorizontal size={14} />
                        </button>
                        {menuId === s.id && (
                          <span className="glass absolute right-0 top-8 z-30 block w-32 rounded-lg p-1 shadow-modal">
                            <button
                              onClick={(event) => {
                                event.stopPropagation();
                                const title = window.prompt('新的会话名称', s.name)?.trim();
                                if (title) onRename?.(s.id, title);
                                setMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-2 hover:bg-[var(--bg-3)]"
                            >
                              <Pencil size={12} /> 改名
                            </button>
                            <button
                              onClick={(event) => {
                                event.stopPropagation();
                                onArchive?.(s.id);
                                setMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-2 hover:bg-[var(--bg-3)]"
                            >
                              <Archive size={12} /> 归档
                            </button>
                            <button
                              onClick={(event) => {
                                event.stopPropagation();
                                if (window.confirm(`删除会话「${s.name}」？`)) onDelete?.(s.id);
                                setMenuId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-danger hover:bg-danger/10"
                            >
                              <Trash2 size={12} /> 删除
                            </button>
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && <div className="px-3 pt-8 text-center text-[12px] text-3">没有匹配的会话</div>}
      </div>
    </motion.aside>
  );
}
