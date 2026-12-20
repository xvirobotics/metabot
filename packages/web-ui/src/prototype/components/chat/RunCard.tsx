import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronRight,
  CircleSlash,
  Copy,
  FileCode,
  Loader2,
  Play,
  Send,
  SquareArrowOutUpRight,
  Wrench,
} from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '@/lib/utils';
import type { Engine } from '@/data/mock';
import type { ArtifactFile, Run, RunEntry } from '@/data/chat';
import { Badge, EngineIcon, useToast } from '@/components/shared';
import { ENGINE_LABELS, ENGINE_DOT } from '@/components/shared';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Markdown } from './MessageBubble';

/**
 * RunCard — 实时 Run 时间线卡（chat.md §2.3）
 * 卡头：▶ RUN #n + 引擎徽标 + 状态徽标 + mono 耗时 + 取消 Run（确认 Popover）
 * 卡体：工具调用条目（引擎着色左点 + spinner→✓）、流式文本（逐字 reveal + ▍ 光标）、
 *       运行状态条目、交互式问答条目、产出文件元数据卡片。
 */

const STATUS_META: Record<Run['status'], { label: string; variant: 'status-ok' | 'status-terminated' | 'status-danger' | 'neutral'; color: string }> = {
  running: { label: '运行中', variant: 'neutral', color: 'var(--accent)' },
  completed: { label: '已完成', variant: 'status-ok', color: 'var(--ok)' },
  cancelled: { label: '已取消', variant: 'status-terminated', color: 'var(--terminated)' },
  failed: { label: '失败', variant: 'status-danger', color: 'var(--danger)' },
};

function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

/** 运行中实时耗时（1s 步进） */
function Elapsed({ startedAt }: { startedAt: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  return <>{formatDuration(Date.now() - startedAt)}</>;
}

/** 闪烁光标（framer-motion，避免全局 CSS） */
function Cursor() {
  return (
    <motion.span
      animate={{ opacity: [1, 0, 1] }}
      transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }}
      className="ml-0.5 inline-block text-accent"
    >
      ▍
    </motion.span>
  );
}

function StatusBadge({ status }: { status: Run['status'] }) {
  const meta = STATUS_META[status];
  if (status === 'running') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none text-accent">
        <span className="relative flex h-1.5 w-1.5">
          <span
            className="absolute h-full w-full rounded-full bg-accent"
            style={{ animation: 'pulse-ring 1.6s ease-out infinite' }}
          />
          <span className="relative h-1.5 w-1.5 rounded-full bg-accent" />
        </span>
        运行中
      </span>
    );
  }
  return (
    <motion.span
      key={status}
      initial={{ rotateX: 90, opacity: 0 }}
      animate={{ rotateX: 0, opacity: 1 }}
      transition={{ duration: 0.3 }}
      className="inline-flex"
    >
      <Badge variant={meta.variant}>{meta.label}</Badge>
    </motion.span>
  );
}

// ---------------------------------------------------------------------------
// 时间线条目
// ---------------------------------------------------------------------------

function ToolEntry({ entry, engine }: { entry: Extract<RunEntry, { kind: 'tool' }>; engine: Engine }) {
  return (
    <motion.div
      initial={{ y: 8, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-2.5 py-1.5 font-mono text-[12px]"
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: ENGINE_DOT[engine] }} />
      <Wrench size={12} className="shrink-0 text-3" />
      <span className="text-2">
        tool: <span className="text-1">{entry.tool}</span>
      </span>
      <span className="truncate text-3">{entry.args}</span>
      <span className="ml-auto shrink-0">
        {entry.state === 'running' ? (
          <Loader2 size={12} className="animate-spin text-accent" />
        ) : (
          <span className="text-ok">{entry.result ?? '✓'}</span>
        )}
      </span>
    </motion.div>
  );
}

function StreamEntry({ entry }: { entry: Extract<RunEntry, { kind: 'stream' }> }) {
  if (!entry.done) {
    return (
      <div className="whitespace-pre-wrap px-1 text-[13px] leading-relaxed text-2">
        {entry.fullText.slice(0, entry.shown)}
        <Cursor />
      </div>
    );
  }
  return (
    <motion.div initial={{ opacity: 0.6 }} animate={{ opacity: 1 }} className="px-1 text-[13px] text-2">
      <Markdown text={entry.fullText} />
    </motion.div>
  );
}

function AskEntry({
  entry,
  runId,
  onAnswer,
}: {
  entry: Extract<RunEntry, { kind: 'ask' }>;
  runId: string;
  onAnswer: (runId: string, entryId: string, answer: string) => void;
}) {
  const [value, setValue] = useState('');

  if (entry.answer) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="px-1 font-mono text-[12px] text-3"
      >
        已作答：<span className="text-violet">{entry.answer}</span> · Run 继续
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ y: 8, opacity: 0 }}
      animate={{
        y: 0,
        opacity: 1,
        borderColor: ['rgba(167,139,250,0.35)', 'rgba(167,139,250,0.7)', 'rgba(167,139,250,0.35)'],
      }}
      transition={{
        y: { duration: 0.2 },
        opacity: { duration: 0.2 },
        borderColor: { duration: 2.4, repeat: Infinity, ease: 'easeInOut' },
      }}
      className="rounded-lg border bg-violet-soft p-3"
    >
      <div className="hud-label pb-2 text-violet">// AGENT ASKING</div>
      <p className="pb-2.5 text-[13px] leading-relaxed text-1">{entry.question}</p>
      <div className="flex flex-wrap gap-1.5 pb-2.5">
        {entry.options.map((opt) => (
          <button
            key={opt}
            onClick={() => onAnswer(runId, entry.id, opt)}
            className="rounded-full border border-violet/40 px-2.5 py-1 text-[12px] text-violet transition-colors hover:bg-violet/20"
          >
            {opt}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && value.trim()) onAnswer(runId, entry.id, value.trim());
          }}
          placeholder="直接输入回答…"
          className="h-8 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-2.5 text-[12px] text-1 outline-none placeholder:text-3 focus:border-violet/50"
        />
        <button
          onClick={() => value.trim() && onAnswer(runId, entry.id, value.trim())}
          disabled={!value.trim()}
          className="flex h-8 items-center gap-1 rounded-lg bg-accent px-3 text-[12px] font-medium text-[var(--bg-0)] transition-opacity disabled:opacity-50"
        >
          <Send size={12} /> 发送并继续
        </button>
      </div>
    </motion.div>
  );
}

export function ArtifactCard({
  file,
  compact,
}: {
  file: ArtifactFile;
  compact?: boolean;
}) {
  const toast = useToast();
  const navigate = useNavigate();
  const isMemoryPath = file.path.startsWith('/users/') || file.path.startsWith('/agents/') || file.path.startsWith('/shared/');
  return (
    <div
      className={cn(
        'flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)]',
        compact ? 'px-2.5 py-2' : 'px-3 py-2.5',
      )}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-3)] text-accent">
        <FileCode size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-1">{file.name}</span>
        <span className="mono block truncate text-[11px] text-3">
          {file.size} · 已归档到本会话
        </span>
      </span>
      <button
        onClick={() => {
          void navigator.clipboard.writeText(file.path);
          toast('文件存储键已复制');
        }}
        className="flex h-7 items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 text-[11px] text-2 transition-colors hover:border-accent/40 hover:text-1"
      >
        <Copy size={11} /> 复制路径
      </button>
      <button
        onClick={() => {
          if (isMemoryPath) navigate(`/memory${file.path}`);
          else toast('该产出仅有文件元数据，服务端未提供下载接口');
        }}
        className={cn(
          'h-7 items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 text-[11px] text-2 transition-colors hover:border-accent/40 hover:text-1',
          compact ? 'hidden sm:flex' : 'flex',
        )}
      >
        <SquareArrowOutUpRight size={11} /> {isMemoryPath ? '在 Memory 中打开' : '查看状态'}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// RunCard 主体
// ---------------------------------------------------------------------------

interface Props {
  run: Run;
  artifacts: ArtifactFile[];
  onCancel: (runId: string) => void;
  onAnswer: (runId: string, entryId: string, answer: string) => void;
  onToggle: (runId: string) => void;
}

export default function RunCard({ run, artifacts, onCancel, onAnswer, onToggle }: Props) {
  const [confirming, setConfirming] = useState(false);
  const running = run.status === 'running';
  const cancelled = run.status === 'cancelled';
  const accentColor = STATUS_META[run.status].color;

  return (
    <motion.section
      id={`run-${run.id}`}
      initial={{ scale: 0.98, opacity: 0 }}
      animate={{ scale: 1, opacity: cancelled ? 0.6 : 1 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)]"
      style={{ borderLeft: `2px solid ${accentColor}` }}
    >
      {/* 卡头 */}
      <div className="flex h-11 items-center gap-2.5 border-b border-[var(--border-subtle)] px-3.5">
        <button
          onClick={() => onToggle(run.id)}
          className="flex items-center gap-1.5 font-mono text-[12px] font-semibold text-1"
          aria-label={run.collapsed ? '展开 Run' : '折叠 Run'}
        >
          <motion.span animate={{ rotate: run.collapsed ? 0 : 90 }} transition={{ duration: 0.2 }} className="flex">
            <ChevronRight size={13} className="text-3" />
          </motion.span>
          <Play size={11} className="text-accent" />
          RUN #{run.no}
        </button>
        <span className="flex items-center gap-1.5 font-mono text-[11px] text-3">
          <EngineIcon engine={run.engine} size={14} />
          {ENGINE_LABELS[run.engine]}
        </span>
        <StatusBadge status={run.status} />
        <span className="mono ml-auto text-[11px] text-3">
          {run.durationMs != null ? formatDuration(run.durationMs) : running ? <Elapsed startedAt={run.startedAt} /> : '—'}
        </span>
        {running && (
          <Popover open={confirming} onOpenChange={setConfirming}>
            <PopoverTrigger asChild>
              <button
                className="flex h-7 items-center gap-1 rounded-lg border border-danger/40 px-2 text-[11px] text-danger transition-colors hover:bg-danger/10"
              >
                <CircleSlash size={11} /> 取消 Run
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              side="bottom"
              sideOffset={8}
              collisionPadding={12}
              className="glass z-[80] w-52 rounded-lg p-3 shadow-modal"
            >
              <p className="pb-2 text-[12px] text-2">确认取消 RUN #{run.no}？进行中的工具调用会被中断。</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirming(false);
                    onCancel(run.id);
                  }}
                  className="h-7 flex-1 rounded-md bg-[var(--danger)] text-[11px] font-medium text-white transition-opacity hover:opacity-90"
                >
                  确认取消
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="h-7 flex-1 rounded-md border border-[var(--border-subtle)] text-[11px] text-2 transition-colors hover:bg-[var(--bg-3)]"
                >
                  再想想
                </button>
              </div>
            </PopoverContent>
          </Popover>
        )}
      </div>

      {/* 卡体 */}
      <AnimatePresence initial={false}>
        {!run.collapsed && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="overflow-hidden"
          >
            <div className="space-y-2 p-3.5">
              {/* 运行状态条目：开始 */}
              <div className="px-1 font-mono text-[12px] text-3">
                <span style={{ color: accentColor }}>●</span> running · {run.agent} @ {run.model}
              </div>

              {run.entries.map((entry) => {
                switch (entry.kind) {
                  case 'tool':
                    return <ToolEntry key={entry.id} entry={entry} engine={run.engine} />;
                  case 'stream':
                    return <StreamEntry key={entry.id} entry={entry} />;
                  case 'ask':
                    return <AskEntry key={entry.id} entry={entry} runId={run.id} onAnswer={onAnswer} />;
                  case 'artifact': {
                    const file = artifacts.find((f) => f.id === entry.fileId);
                    return file ? (
                      <motion.div
                        key={entry.id}
                        initial={{ y: 8, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        transition={{ duration: 0.2 }}
                      >
                        <ArtifactCard file={file} />
                      </motion.div>
                    ) : null;
                  }
                  case 'status':
                    return (
                      <div key={entry.id} className="px-1 font-mono text-[12px] text-3">
                        {entry.text}
                      </div>
                    );
                }
              })}

              {/* 运行状态条目：结束 */}
              {run.status !== 'running' && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="px-1 font-mono text-[12px] text-3"
                >
                  ● running → <span style={{ color: accentColor }}>● {run.status}</span>
                </motion.div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
