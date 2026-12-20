import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ChatSession } from '@/data/mock';
import { useRealData } from '@/data/real-data';
import type { ArtifactFile, Run, RunHistoryItem } from '@/data/chat';
import { Avatar, EngineIcon, useToast } from '@/components/shared';
import { ArtifactCard } from './RunCard';

/**
 * ContextPanel — 右栏上下文栏（300px，可收起）
 * Tab 1 运行：Run 历史（最新 5 条，点击定位中栏 Run 卡）
 * Tab 2 产出：本会话归档产出文件卡
 * Tab 3 参与者：列表 + 移除（hover 浮现）+ 搜索添加用户/Agent
 */

export type RightTab = 'runs' | 'files' | 'people';

interface Props {
  session: ChatSession;
  liveRuns: Run[];
  history: RunHistoryItem[];
  artifacts: ArtifactFile[];
  participants: string[];
  tab: RightTab;
  onTabChange: (t: RightTab) => void;
  onLocateRun: (runId: string) => void;
  onRemoveParticipant: (id: string) => void;
  onAddParticipant: (id: string, kind: 'user' | 'agent') => void;
}

const RUN_DOT: Record<string, string> = {
  running: 'var(--accent)',
  completed: 'var(--ok)',
  cancelled: 'var(--terminated)',
  failed: 'var(--danger)',
};
const RUN_LABEL: Record<string, string> = {
  running: '运行中',
  completed: '已完成',
  cancelled: '已取消',
  failed: '失败',
};

const TABS: { key: RightTab; label: string }[] = [
  { key: 'runs', label: '运行' },
  { key: 'files', label: '产出' },
  { key: 'people', label: '参与者' },
];

export default function ContextPanel({
  session,
  liveRuns,
  history,
  artifacts,
  participants,
  tab,
  onTabChange,
  onLocateRun,
  onRemoveParticipant,
  onAddParticipant,
}: Props) {
  const { agents, currentUser, documents } = useRealData();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');

  /** 运行 Tab：live run（可定位）+ 历史种子，共取 5 条 */
  const runRows = useMemo(() => {
    const live = [...liveRuns]
      .sort((a, b) => b.no - a.no)
      .map((r) => ({
        key: `live-${r.id}`,
        no: r.no,
        status: r.status,
        duration: r.durationMs != null ? `${(r.durationMs / 1000).toFixed(1)}s` : '…',
        agent: r.agent,
        time: new Date(r.startedAt).toISOString(),
        runId: r.id as string | null,
      }));
    const hist = history
      .filter((h) => !live.some((l) => l.no === h.no))
      .map((h) => ({ key: `hist-${h.no}`, no: h.no, status: h.status, duration: h.duration, agent: h.agent, time: h.time, runId: null as string | null }));
    return [...live, ...hist].sort((a, b) => b.no - a.no).slice(0, 5);
  }, [liveRuns, history]);

  /** 可添加候选（排除已在会话中的） */
  const addable = useMemo(() => {
    const kw = q.trim().toLowerCase();
    const users = [...new Set(documents.map((doc) => doc.author).filter((id) => id.includes('@')))]
      .map((id) => ({ id, label: id.split('@')[0], kind: 'user' as const }));
    const agentRows = agents.map((a) => ({ id: a.name, label: a.name, kind: 'agent' as const }));
    return [...agentRows, ...users].filter(
      (c) => !participants.includes(c.id) && (!kw || c.label.toLowerCase().includes(kw) || c.id.toLowerCase().includes(kw)),
    );
  }, [agents, documents, participants, q]);

  const addableAgents = addable.filter((c) => c.kind === 'agent').slice(0, 5);
  const addableUsers = addable.filter((c) => c.kind === 'user').slice(0, 5);

  return (
    <div className="flex h-full flex-col">
      {/* Tab 段控 */}
      <div className="flex shrink-0 gap-1 border-b border-[var(--border-subtle)] p-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => onTabChange(t.key)}
            className={cn(
              'relative flex-1 rounded-lg px-2 py-1.5 font-mono text-[12px] transition-colors',
              tab === t.key ? 'text-accent' : 'text-3 hover:text-2',
            )}
          >
            {tab === t.key && (
              <motion.span
                layoutId={`chat-right-tab-${session.id}`}
                className="absolute inset-0 rounded-lg bg-accent-soft"
                transition={{ type: 'spring', stiffness: 400, damping: 32 }}
              />
            )}
            <span className="relative">{t.label}</span>
          </button>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="flex-1 overflow-y-auto p-3"
        >
          {tab === 'runs' && (
            <div className="space-y-1">
              <div className="hud-label px-1 pb-2">// RUN HISTORY</div>
              {runRows.length === 0 && <p className="px-1 pt-4 text-center text-[12px] text-3">暂无 Run 记录</p>}
              {runRows.map((r) => (
                <button
                  key={r.key}
                  onClick={() => (r.runId ? onLocateRun(r.runId) : toast(`RUN #${r.no} 已归档 · 仅展示摘要`))}
                  className="flex w-full items-center gap-2 rounded-lg border border-transparent px-2 py-2 text-left transition-colors hover:border-[var(--border-subtle)] hover:bg-[var(--bg-3)]"
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: RUN_DOT[r.status] }} />
                  <span className="mono text-[12px] font-semibold text-1">#{r.no}</span>
                  <span className="truncate text-[12px] text-2">{RUN_LABEL[r.status]}</span>
                  <span className="mono ml-auto shrink-0 text-[11px] text-3">{r.duration}</span>
                </button>
              ))}
            </div>
          )}

          {tab === 'files' && (
            <div>
              <div className="hud-label px-1 pb-2">// FILES {artifacts.length}</div>
              <div className="space-y-2">
                {artifacts.length === 0 && (
                  <p className="px-1 pt-4 text-center text-[12px] text-3">本会话还没有归档产出</p>
                )}
                {artifacts.map((f) => (
                  <ArtifactCard key={f.id} file={f} compact />
                ))}
              </div>
            </div>
          )}

          {tab === 'people' && (
            <div>
              <div className="hud-label px-1 pb-2">// PARTICIPANTS {participants.length}</div>
              <div className="space-y-0.5">
                {participants.map((p) => {
                  const agentEntry = agents.find((a) => a.name === p);
                  const agent = Boolean(agentEntry);
                  const isSelf = p === currentUser.email;
                  const removable = !isSelf && participants.length > 1;
                  return (
                    <div
                      key={p}
                      className="group flex items-center gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-[var(--bg-3)]"
                    >
                      <Avatar id={agent ? p : p.split('@')[0]} type={agent ? 'agent' : 'user'} size={28} />
                      <div className="min-w-0 flex-1">
                        <div className={cn('truncate text-[13px] font-medium', agent ? 'text-violet' : 'text-1')}>
                          {agent ? p : p.split('@')[0]}
                          {isSelf && <span className="mono ml-1.5 text-[11px] text-3">YOU</span>}
                        </div>
                        <div className="mono truncate text-[11px] text-3">{agent ? agentEntry?.description ?? 'agent' : p}</div>
                      </div>
                      {agentEntry && <EngineIcon engine={agentEntry.engine} size={14} />}
                      <button
                        onClick={() => removable && onRemoveParticipant(p)}
                        disabled={!removable}
                        className={cn(
                          'flex h-6 w-6 items-center justify-center rounded-md text-3 transition-all',
                          removable
                            ? 'opacity-0 hover:bg-danger/10 hover:text-danger group-hover:opacity-100'
                            : 'cursor-not-allowed opacity-0',
                        )}
                        title={isSelf ? '不能移除自己' : participants.length <= 1 ? '最后一人不可移除' : '移除参与者'}
                        aria-label={`移除 ${p}`}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* 添加参与者 */}
              <div className="pt-2">
                {!adding ? (
                  <button
                    onClick={() => setAdding(true)}
                    className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-[var(--border-strong)] py-2 text-[12px] text-3 transition-colors hover:border-accent/40 hover:text-1"
                  >
                    <Plus size={13} /> 添加参与者
                  </button>
                ) : (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] p-2"
                  >
                    <div className="flex h-8 items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] px-2.5 focus-within:border-accent/40">
                      <Search size={12} className="text-3" />
                      <input
                        autoFocus
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                        placeholder="搜索用户或 Agent…"
                        className="w-full bg-transparent text-[12px] text-1 outline-none placeholder:text-3"
                      />
                      <button onClick={() => setAdding(false)} className="text-3 hover:text-1" aria-label="关闭">
                        <X size={12} />
                      </button>
                    </div>
                    <div className="max-h-56 overflow-y-auto pt-1.5">
                      {[
                        { label: 'AGENTS', rows: addableAgents },
                        { label: 'USERS', rows: addableUsers },
                      ].map(
                        (g) =>
                          g.rows.length > 0 && (
                            <div key={g.label}>
                              <div className="hud-label px-2 pb-1 pt-1.5">{g.label}</div>
                              {g.rows.map((c) => (
                                <button
                                  key={c.id}
                                  onClick={() => {
                                    onAddParticipant(c.id, c.kind);
                                    setQ('');
                                  }}
                                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent-soft"
                                >
                                  <Avatar id={c.kind === 'agent' ? c.id : c.label} type={c.kind} size={20} />
                                  <span className={cn('truncate font-mono text-[12px]', c.kind === 'agent' ? 'text-violet' : 'text-2')}>
                                    {c.label}
                                  </span>
                                  <Plus size={11} className="ml-auto shrink-0 text-3" />
                                </button>
                              ))}
                            </div>
                          ),
                      )}
                      {addable.length === 0 && <p className="px-2 py-3 text-center text-[12px] text-3">没有可添加的对象</p>}
                    </div>
                  </motion.div>
                )}
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
