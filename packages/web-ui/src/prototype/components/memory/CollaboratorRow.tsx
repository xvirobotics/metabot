import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { DocCollaborator } from '@/data/memory';
import { Avatar, Badge } from '@/components/shared';

/**
 * CollaboratorRow — 阅读器头部协作者展示（memory.md §3.1）
 * Avatar 堆叠（重叠 -8px，最多 5 个 + 「+N」）+ mono 标签「协作者」
 * hover 单个头像 tooltip；点击整行 Popover 完整列表（用户 / Agent 分两组）
 */
const MAX_STACK = 5;

export default function CollaboratorRow({ collaborators }: { collaborators: DocCollaborator[] }) {
  const [open, setOpen] = useState(false);
  const visible = collaborators.slice(0, MAX_STACK);
  const overflow = collaborators.length - visible.length;
  const users = collaborators.filter((c) => c.type === 'user');
  const agents = collaborators.filter((c) => c.type === 'agent');

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="group flex items-center gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-[var(--bg-3)]"
      >
        <span className="flex items-center">
          {visible.map((c) => (
            <span key={c.id} className="group/item relative -ml-2 first:ml-0">
              <Avatar
                id={c.id}
                type={c.type}
                size={26}
                className="ring-2 ring-[var(--bg-2)] transition-transform duration-200 group-hover/item:-translate-y-0.5"
              />
              {/* 单头像 tooltip */}
              <span className="pointer-events-none absolute -top-8 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)] px-2 py-1 font-mono text-[11px] text-2 opacity-0 shadow-modal transition-opacity duration-150 group-hover/item:opacity-100">
                {c.id} · {c.role}
              </span>
            </span>
          ))}
          {overflow > 0 && (
            <span className="-ml-2 flex h-[26px] min-w-[26px] items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-3)] px-1 font-mono text-[11px] text-2 ring-2 ring-[var(--bg-2)]">
              +{overflow}
            </span>
          )}
        </span>
        <span className="text-[12px] font-medium text-3">协作者</span>
        <ChevronDown
          size={13}
          className={cn('text-3 transition-transform duration-200', open && 'rotate-180')}
        />
      </button>

      {/* 完整列表 Popover */}
      <AnimatePresence>
        {open && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.18 }}
              className="glass absolute left-0 top-full z-40 mt-1 w-[280px] rounded-xl p-3 shadow-modal"
            >
              {[
                { label: '// USERS', list: users },
                { label: '// AGENTS', list: agents },
              ]
                .filter((g) => g.list.length > 0)
                .map((g) => (
                  <div key={g.label} className="mb-2 last:mb-0">
                    <span className="hud-label">{g.label}</span>
                    <div className="mt-1.5 flex flex-col">
                      {g.list.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-[var(--bg-3)]"
                        >
                          <Avatar id={c.id} type={c.type} size={24} />
                          <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-2">
                            {c.id}
                          </span>
                          {c.role === '可编辑' ? (
                            <Badge variant="vis-published">编辑权限</Badge>
                          ) : (
                            <Badge variant={c.type === 'agent' ? 'violet' : 'neutral'}>{c.role}</Badge>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
