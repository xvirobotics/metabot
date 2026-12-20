import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, PanelRightClose, PanelRightOpen, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ChatSession, Engine } from '@/data/mock';
import { relTime } from '@/data/mock';
import { CHAT_ENGINES, ENGINE_MODELS } from '@/data/chat';
import { Avatar, EngineIcon, ENGINE_LABELS } from '@/components/shared';

/**
 * ChatHeader — 会话头（sticky 玻璃拟态 56px）
 * 左：Avatar + 名称 + mono 状态；中：引擎/模型级联 pill 下拉（本会话独立）；
 * 右：参与者管理钮 + 右栏收起钮。
 */

interface Props {
  session: ChatSession;
  engine: Engine;
  model: string;
  onEngineChange: (engine: Engine, model: string) => void;
  onShowParticipants: () => void;
  rightCollapsed: boolean;
  onToggleRight: () => void;
}

/** 通用下拉 pill（点击外部关闭） */
function PillDropdown({
  label,
  open,
  onToggle,
  children,
  prefix,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
  prefix?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onToggle();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, onToggle]);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={onToggle}
        className={cn(
          'flex h-8 items-center gap-1.5 rounded-lg border bg-[var(--bg-2)] px-2.5 font-mono text-[12px] text-2 transition-colors',
          open ? 'border-accent/50 text-1' : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]',
        )}
      >
        {prefix}
        <span className="max-w-20 truncate sm:max-w-32">{label}</span>
        <ChevronDown size={12} className={cn('text-3 transition-transform duration-200', open && 'rotate-180')} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ scale: 0.97, opacity: 0, y: -4 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.97, opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
            className="glass absolute left-0 top-10 z-30 min-w-44 overflow-hidden rounded-lg p-1 shadow-modal"
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function DropdownRow({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-mono text-[12px] transition-colors',
        active ? 'bg-accent-soft text-accent' : 'text-2 hover:bg-[var(--bg-3)] hover:text-1',
      )}
    >
      {children}
      {active && <Check size={12} className="ml-auto" />}
    </button>
  );
}

export default function ChatHeader({
  session,
  engine,
  model,
  onEngineChange,
  onShowParticipants,
  rightCollapsed,
  onToggleRight,
}: Props) {
  const [openMenu, setOpenMenu] = useState<'engine' | 'model' | null>(null);
  const models = ENGINE_MODELS[engine];

  const status =
    session.kind === 'group'
      ? `${session.participants.length} participants`
      : session.online
        ? 'online'
        : `last_seen ${relTime(session.lastTime)}`;

  return (
    <header className="glass sticky top-0 z-20 flex h-14 shrink-0 items-center gap-3 border-x-0 border-t-0 px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <Avatar
          id={session.name}
          type={session.kind === 'agent' ? 'agent' : 'user'}
          size={30}
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold text-1">{session.name}</span>
            {session.running && (
              <span className="relative flex h-1.5 w-1.5" title="Run 进行中">
                <span
                  className="absolute h-full w-full rounded-full bg-accent"
                  style={{ animation: 'pulse-ring 1.6s ease-out infinite' }}
                />
                <span className="relative h-1.5 w-1.5 rounded-full bg-accent" />
              </span>
            )}
          </div>
          <div className="mono truncate text-[11px] text-3">{status}</div>
        </div>
      </div>

      {/* 引擎 / 模型级联 */}
      <div className="mx-auto flex items-center gap-2">
        <PillDropdown
          label={ENGINE_LABELS[engine]}
          open={openMenu === 'engine'}
          onToggle={() => setOpenMenu((m) => (m === 'engine' ? null : 'engine'))}
          prefix={<EngineIcon engine={engine} size={14} />}
        >
          {CHAT_ENGINES.map((e) => (
            <DropdownRow
              key={e}
              active={e === engine}
              onClick={() => {
                setOpenMenu(null);
                if (e !== engine) onEngineChange(e, ENGINE_MODELS[e][0]);
              }}
            >
              <EngineIcon engine={e} size={14} />
              {ENGINE_LABELS[e]}
            </DropdownRow>
          ))}
        </PillDropdown>

        <PillDropdown
          label={model}
          open={openMenu === 'model'}
          onToggle={() => setOpenMenu((m) => (m === 'model' ? null : 'model'))}
        >
          {models.map((m) => (
            <DropdownRow
              key={m}
              active={m === model}
              onClick={() => {
                setOpenMenu(null);
                if (m !== model) onEngineChange(engine, m);
              }}
            >
              {m}
            </DropdownRow>
          ))}
        </PillDropdown>
      </div>

      <div className="ml-auto flex items-center gap-1 lg:ml-0">
        <button
          onClick={onShowParticipants}
          className="flex h-10 w-10 items-center justify-center rounded-lg text-3 transition-colors hover:bg-[var(--bg-3)] hover:text-1 sm:h-8 sm:w-8"
          title="参与者管理"
          aria-label="参与者管理"
        >
          <Users size={15} />
        </button>
        <button
          onClick={onToggleRight}
          className="hidden h-8 w-8 items-center justify-center rounded-lg text-3 transition-colors hover:bg-[var(--bg-3)] hover:text-1 lg:flex"
          title={rightCollapsed ? '展开上下文栏' : '收起上下文栏'}
          aria-label="切换上下文栏"
        >
          {rightCollapsed ? <PanelRightOpen size={15} /> : <PanelRightClose size={15} />}
        </button>
      </div>
    </header>
  );
}
