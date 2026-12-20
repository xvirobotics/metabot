import { useState } from 'react';
import { motion } from 'framer-motion';
import { CircleSlash, Loader2, Send } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Run, RunEntry } from '@/data/chat';
import { Avatar, EngineIcon, ENGINE_LABELS } from '@/components/shared';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Markdown } from './MessageBubble';
import ToolSummary, { summarizeToolEntries } from './ToolSummary';

interface Props {
  run: Run;
  onCancel: (runId: string) => void;
  onAnswer: (runId: string, entryId: string, answer: string) => void;
}

function StreamingCursor() {
  return (
    <motion.span
      aria-hidden="true"
      animate={{ opacity: [1, 0, 1] }}
      transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }}
      className="ml-0.5 inline-block text-accent"
    >
      ▍
    </motion.span>
  );
}

function InlineQuestion({
  entry,
  runId,
  onAnswer,
}: {
  entry: Extract<RunEntry, { kind: 'ask' }>;
  runId: string;
  onAnswer: (runId: string, entryId: string, answer: string) => void;
}) {
  const [value, setValue] = useState('');

  return (
    <div className="mt-3 border-t border-[var(--border-subtle)] pt-3">
      <p className="mb-2 text-[13px] font-medium text-1">{entry.question}</p>
      {entry.options.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {entry.options.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onAnswer(runId, entry.id, option)}
              className="rounded-full border border-violet/35 bg-violet-soft px-2.5 py-1 text-[12px] text-violet transition-colors hover:bg-violet/20"
            >
              {option}
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && value.trim()) onAnswer(runId, entry.id, value.trim());
          }}
          placeholder="回复 Agent…"
          aria-label="回复 Agent"
          className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-1)] px-2.5 text-[12px] text-1 outline-none placeholder:text-3 focus:border-violet/50"
        />
        <button
          type="button"
          onClick={() => value.trim() && onAnswer(runId, entry.id, value.trim())}
          disabled={!value.trim()}
          className="flex h-8 items-center gap-1 rounded-lg bg-accent px-3 text-[12px] font-medium text-[var(--bg-0)] disabled:opacity-45"
        >
          <Send size={12} /> 发送
        </button>
      </div>
    </div>
  );
}

/**
 * A live execution rendered as a regular Agent message. Run/tool metadata stays
 * in the optional context panel instead of becoming a second timeline card.
 */
export default function ActiveRunBubble({ run, onCancel, onAnswer }: Props) {
  const [confirming, setConfirming] = useState(false);
  const streamEntry = [...run.entries]
    .reverse()
    .find((entry): entry is Extract<RunEntry, { kind: 'stream' }> => entry.kind === 'stream');
  const questions = run.entries.filter((entry): entry is Extract<RunEntry, { kind: 'ask' }> => entry.kind === 'ask');
  const waitingForUser = questions.length > 0;
  const text = streamEntry?.fullText.slice(0, streamEntry.shown).trim() ?? '';
  const toolSummary = summarizeToolEntries(run.entries);

  return (
    <motion.div
      id={`run-${run.id}`}
      data-testid="active-agent-message"
      initial={{ y: 12, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      className="flex w-full gap-2.5"
    >
      <Avatar id={run.agent} type="agent" size={30} className="mt-1" />
      <div className="flex max-w-[720px] min-w-0 flex-1 flex-col items-start">
        <div className="mb-1 flex items-baseline gap-2">
          <span className="truncate text-[12px] font-medium text-violet">{run.agent}</span>
          <span className="mono inline-flex items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-3)] px-1 py-px text-[11px] text-3">
            <EngineIcon engine={run.engine} size={10} />
            {ENGINE_LABELS[run.engine]} · {run.model}
          </span>
        </div>

        <div className="w-full rounded-xl border border-l-2 border-[var(--border-subtle)] border-l-violet bg-[var(--bg-2)]/80 px-3.5 py-2.5 text-[14px] text-2 backdrop-blur-sm">
          <ToolSummary summary={toolSummary} status="running" className="mb-2" />
          {text ? (
            <div>
              <Markdown text={text} />
              {!waitingForUser && <StreamingCursor />}
            </div>
          ) : (
            <div className="flex items-center gap-2 py-0.5 text-[13px] text-3">
              <Loader2 size={13} className="animate-spin text-accent" />
              {waitingForUser ? '等待你的回复' : '正在思考…'}
            </div>
          )}

          {questions.map((entry) => (
            <InlineQuestion key={entry.id} entry={entry} runId={run.id} onAnswer={onAnswer} />
          ))}

          <div
            className={cn(
              'mt-2 flex items-center gap-2 border-t border-[var(--border-subtle)] pt-2',
              !text && questions.length === 0 && 'mt-1',
            )}
          >
            <span className="flex items-center gap-1.5 font-mono text-[11px] text-3">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute h-full w-full animate-ping rounded-full bg-accent opacity-60" />
                <span className="relative h-1.5 w-1.5 rounded-full bg-accent" />
              </span>
              {waitingForUser ? '等待回复' : '正在生成'}
            </span>

            <Popover open={confirming} onOpenChange={setConfirming}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="ml-auto flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] text-3 transition-colors hover:bg-danger/10 hover:text-danger"
                  aria-label="停止生成"
                >
                  <CircleSlash size={11} /> 停止
                </button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                side="top"
                sideOffset={8}
                collisionPadding={12}
                className="glass z-[80] w-52 rounded-lg p-3 shadow-modal"
              >
                <p className="pb-2 text-[12px] text-2">停止这次回复？正在进行的操作会被中断。</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirming(false);
                      onCancel(run.id);
                    }}
                    className="h-7 flex-1 rounded-md bg-[var(--danger)] text-[11px] font-medium text-white hover:opacity-90"
                  >
                    确认停止
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className="h-7 flex-1 rounded-md border border-[var(--border-subtle)] text-[11px] text-2 hover:bg-[var(--bg-3)]"
                  >
                    继续生成
                  </button>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
