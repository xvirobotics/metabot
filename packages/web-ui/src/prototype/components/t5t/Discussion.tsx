import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { SendHorizonal } from 'lucide-react';
import { Avatar, useToast } from '@/components/shared';
import { cn } from '@/lib/utils';
import { relTime } from '@/data/mock';
import type { T5TComment } from '@/data/mock';
import type { MentionTarget } from '@/data/t5t';
import { useRealData } from '@/data/real-data';

/**
 * 反馈评论区 — @提及高亮（用户 accent pill / Agent violet pill）、
 * Markdown 简渲染（行内代码 / 加粗）、@ 自动补全 Popover（↑↓ 选择）、发送插入列表顶部。
 */

const EASE = [0.16, 1, 0.3, 1] as [number, number, number, number];

// ---------------------------------------------------------------------------
// Markdown 简渲染 + @提及高亮
// ---------------------------------------------------------------------------

function renderSegment(seg: string, keyPrefix: string): React.ReactNode[] {
  // 行内代码
  return seg.split(/(`[^`]+`)/g).map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={`${keyPrefix}-c${i}`}
          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-3)] px-1 py-0.5 font-mono text-[12px] text-accent"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    // 加粗
    return part.split(/(\*\*[^*]+\*\*)/g).map((sub, j) =>
      sub.startsWith('**') && sub.endsWith('**') ? (
        <strong key={`${keyPrefix}-b${i}-${j}`} className="font-semibold text-1">
          {sub.slice(2, -2)}
        </strong>
      ) : (
        <span key={`${keyPrefix}-t${i}-${j}`}>{sub}</span>
      ),
    );
  });
}

export function renderCommentBody(body: string, targets: MentionTarget[] = []): React.ReactNode {
  return body.split(/(@[\w-]+)/g).map((part, i) => {
    if (part.startsWith('@')) {
      const id = part.slice(1);
      const target = targets.find((t) => t.id === id);
      if (target) {
        const isAgent = target.type === 'agent';
        return (
          <span
            key={`m${i}`}
            className={cn(
              'mx-0.5 inline-flex rounded-full px-1.5 py-0.5 font-mono text-[11px] leading-none',
              isAgent ? 'bg-violet-soft text-violet' : 'bg-accent-soft text-accent',
            )}
          >
            {part}
          </span>
        );
      }
    }
    return renderSegment(part, `s${i}`);
  });
}

// ---------------------------------------------------------------------------
// 评论区
// ---------------------------------------------------------------------------

export default function Discussion({
  initial,
  onSend,
}: {
  initial: T5TComment[];
  onSend: (comment: string, mentions: string[]) => Promise<void>;
}) {
  const { agents, currentUser, documents } = useRealData();
  const mentionTargets = useMemo<MentionTarget[]>(() => {
    const users = [...new Set(documents.map((doc) => doc.author).filter((id) => id.includes('@')))];
    return [
      ...users.map((id) => ({ id, type: 'user' as const, sub: id })),
      ...agents.map((agent) => ({ id: agent.name, type: 'agent' as const, sub: agent.owner })),
    ];
  }, [agents, documents]);
  const [comments, setComments] = useState<T5TComment[]>(initial);
  const [draft, setDraft] = useState('');
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const candidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return mentionTargets.filter((t) => t.id.toLowerCase().startsWith(q)).slice(0, 6);
  }, [mentionQuery, mentionTargets]);

  const syncMention = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const m = before.match(/@([\w-]*)$/);
    setMentionQuery(m ? (m[1] ?? '') : null);
    setMentionIndex(0);
  };

  const pickMention = (id: string) => {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? draft.length;
    const before = draft.slice(0, caret).replace(/@[\w-]*$/, `@${id} `);
    const after = draft.slice(caret);
    setDraft(before + after);
    setMentionQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  };

  const send = async () => {
    const body = draft.trim();
    if (!body) return;
    const mentions = [...body.matchAll(/@([^\s]+)/g)].map((match) => match[1]).filter(Boolean) as string[];
    const optimistic: T5TComment = {
      id: `pending-${Date.now()}`,
      author: currentUser.email,
      authorType: 'user',
      time: new Date().toISOString(),
      body,
    };
    setComments((list) => [optimistic, ...list]);
    try {
      await onSend(body, mentions);
      setDraft('');
      setMentionQuery(null);
      toast('已发布');
    } catch {
      setComments((list) => list.filter((comment) => comment.id !== optimistic.id));
      toast('反馈发布失败，请重试');
    }
  };

  return (
    <div>
      {/* 评论列表 */}
      <div className="flex flex-col gap-4">
        <AnimatePresence initial={false}>
          {comments.map((c, i) => (
            <motion.div
              key={c.id}
              layout
              initial={{ opacity: 0, y: i === 0 ? -12 : 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: Math.min(i, 6) * 0.05, ease: EASE }}
              className="flex gap-3"
            >
              <Avatar id={c.author} type={c.authorType} size={32} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span
                    className={cn(
                      'font-mono text-[12px]',
                      c.authorType === 'agent' ? 'text-violet' : 'text-1',
                    )}
                  >
                    {c.author}
                  </span>
                  <span className="font-mono text-[11px] text-3">{relTime(c.time)}</span>
                </div>
                <div className="mt-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3.5 py-2.5 text-[13px] leading-relaxed text-2">
                  {renderCommentBody(c.body, mentionTargets)}
                </div>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {comments.length === 0 && (
          <div className="rounded-lg border border-dashed border-[var(--border-subtle)] px-4 py-8 text-center font-mono text-[11px] text-3">
            NO DISCUSSION YET
          </div>
        )}
      </div>

      {/* 输入条 */}
      <div className="relative mt-5">
        <AnimatePresence>
          {candidates.length > 0 && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.15 }}
              className="glass absolute bottom-full left-0 z-40 mb-2 w-[260px] origin-bottom-left rounded-xl p-1 shadow-modal"
            >
              {candidates.map((t, i) => (
                <button
                  key={t.id}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickMention(t.id);
                  }}
                  className={cn(
                    'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors',
                    i === mentionIndex ? 'bg-accent-soft' : 'hover:bg-[var(--bg-3)]',
                  )}
                >
                  <Avatar id={t.id} type={t.type} size={20} />
                  <span className="font-mono text-[12px] text-1">@{t.id}</span>
                  <span className="ml-auto truncate font-mono text-[11px] text-3">{t.sub}</span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
        <div className="glass flex items-center gap-2 rounded-xl p-2">
          <Avatar id={currentUser.email} size={28} />
          <input
            ref={inputRef}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              syncMention(e.target.value, e.target.selectionStart ?? e.target.value.length);
            }}
            onKeyDown={(e) => {
              if (candidates.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setMentionIndex((i) => (i + 1) % candidates.length);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setMentionIndex((i) => (i - 1 + candidates.length) % candidates.length);
                  return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') {
                  e.preventDefault();
                  const target = candidates[mentionIndex];
                  if (target) pickMention(target.id);
                  return;
                }
                if (e.key === 'Escape') {
                  setMentionQuery(null);
                  return;
                }
              }
              if (e.key === 'Enter') void send();
            }}
            placeholder="写下反馈… 使用 @ 提及成员或 Agent"
            className="h-9 flex-1 bg-transparent px-1 text-[13px] text-1 outline-none placeholder:text-3"
          />
          <button
            onClick={() => void send()}
            disabled={!draft.trim()}
            aria-label="发送"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-[var(--bg-0)] transition-opacity disabled:opacity-40"
          >
            <SendHorizonal size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
