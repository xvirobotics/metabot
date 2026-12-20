import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MessageSquarePlus, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useRealData } from '@/data/real-data';
import { Avatar } from '@/components/shared';

/**
 * NewSessionModal — ＋ 新会话：搜索用户/Agent → 始终创建独立会话
 */

export interface NewSessionTarget {
  id: string;
  label: string;
  kind: 'agent' | 'user';
}

interface Props {
  open: boolean;
  onClose: () => void;
  onPick: (target: NewSessionTarget) => void;
}

export default function NewSessionModal({ open, onClose, onPick }: Props) {
  const { agents: registeredAgents, documents } = useRealData();
  const [q, setQ] = useState('');

  const targets = useMemo<NewSessionTarget[]>(() => {
    const agents = registeredAgents.map((a) => ({ id: a.name, label: a.name, kind: 'agent' as const }));
    const users = [...new Set(documents.map((doc) => doc.author).filter((id) => id.includes('@')))]
      .map((id) => ({ id, label: id.split('@')[0], kind: 'user' as const }));
    return [...agents, ...users];
  }, [documents, registeredAgents]);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    if (!kw) return targets.slice(0, 8);
    return targets.filter((t) => t.label.toLowerCase().includes(kw) || t.id.toLowerCase().includes(kw)).slice(0, 8);
  }, [targets, q]);

  const agents = filtered.filter((t) => t.kind === 'agent');
  const users = filtered.filter((t) => t.kind === 'user');

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[70]"
            style={{ background: 'rgba(5,8,15,0.55)', backdropFilter: 'blur(4px)' }}
            onClick={onClose}
          />
          <motion.div
            initial={{ scale: 0.97, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.97, opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="glass fixed left-1/2 top-[18%] z-[75] w-[min(480px,calc(100vw-32px))] -translate-x-1/2 overflow-hidden rounded-xl shadow-modal"
            role="dialog"
            aria-label="新会话"
          >
            <div className="flex h-12 items-center justify-between border-b border-[var(--border-subtle)] px-4">
              <span className="flex items-center gap-2 text-[14px] font-semibold text-1">
                <MessageSquarePlus size={15} className="text-accent" /> 新会话
              </span>
              <button
                onClick={onClose}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-3 hover:bg-[var(--bg-3)] hover:text-1"
                aria-label="关闭"
              >
                <X size={14} />
              </button>
            </div>
            <div className="p-3">
              <div className="flex h-9 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 transition-colors focus-within:border-accent/50">
                <Search size={14} className="text-3" />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && filtered[0]) {
                      onPick(filtered[0]);
                      onClose();
                    }
                    if (e.key === 'Escape') onClose();
                  }}
                  placeholder="搜索用户或 Agent，创建独立会话…"
                  className="w-full bg-transparent text-[13px] text-1 outline-none placeholder:text-3"
                />
              </div>
              <div className="max-h-72 overflow-y-auto pt-2">
                {[
                  { label: 'AGENTS', rows: agents },
                  { label: 'USERS', rows: users },
                ].map(
                  (g) =>
                    g.rows.length > 0 && (
                      <div key={g.label}>
                        <div className="hud-label px-2 pb-1 pt-2">{g.label}</div>
                        {g.rows.map((t) => (
                          <button
                            key={t.id}
                            onClick={() => {
                              onPick(t);
                              onClose();
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent-soft"
                          >
                            <Avatar id={t.label} type={t.kind} size={26} />
                            <span className={cn('font-mono text-[13px]', t.kind === 'agent' ? 'text-violet' : 'text-1')}>
                              {t.label}
                            </span>
                            <span className="ml-auto font-mono text-[11px] uppercase text-3">{t.kind}</span>
                          </button>
                        ))}
                      </div>
                    ),
                )}
                {filtered.length === 0 && (
                  <p className="py-6 text-center text-[12px] text-3">没有匹配的用户或 Agent</p>
                )}
              </div>
            </div>
            <div className="border-t border-[var(--border-subtle)] px-4 py-2.5 font-mono text-[11px] text-3">
              ↵ 打开第一个结果 · esc 关闭
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
