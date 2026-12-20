import { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Plus, RotateCcw } from 'lucide-react';
import { useToast } from '@/components/shared';
import { cn } from '@/lib/utils';
import type { T5TTodo } from '@/data/mock';

/**
 * TODO 待办 — 圆形 checkbox（spring 打勾 + 划线渐变）、重开、底部添加行。
 * 保留原型交互，同时将状态变更提交到真实 T5T API。
 */

const EASE = [0.16, 1, 0.3, 1] as [number, number, number, number];

export default function TodoList({
  initial,
  onAdd,
  onToggle,
}: {
  initial: T5TTodo[];
  onAdd: (text: string) => Promise<void>;
  onToggle: (id: string, done: boolean) => Promise<void>;
}) {
  const [todos, setTodos] = useState<T5TTodo[]>(initial);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const toggle = async (id: string) => {
    const current = todos.find((todo) => todo.id === id);
    if (!current) return;
    const nextDone = !current.done;
    setTodos((list) => list.map((t) => (t.id === id ? { ...t, done: nextDone } : t)));
    try {
      await onToggle(id, nextDone);
    } catch {
      setTodos((list) => list.map((t) => (t.id === id ? { ...t, done: current.done } : t)));
      toast('待办更新失败，请重试');
    }
  };

  const reopen = async (id: string) => {
    await toggle(id);
    toast('待办已重开');
  };

  const add = async () => {
    const text = draft.trim();
    if (!text) return;
    try {
      await onAdd(text);
      setDraft('');
      setAdding(false);
      toast('待办已添加');
    } catch {
      toast('待办添加失败，请重试');
    }
  };

  return (
    <div>
      <div className="flex flex-col">
        {todos.map((t, i) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{ duration: 0.3, delay: i * 0.04, ease: EASE }}
            className={cn(
              'group flex h-12 items-center gap-3 border-b border-[var(--border-subtle)] px-1 transition-opacity duration-300 last:border-0',
              t.done && 'opacity-55',
            )}
          >
            {/* 圆形 checkbox */}
            <button
              onClick={() => void toggle(t.id)}
              aria-label={t.done ? '标记未完成' : '标记完成'}
              className={cn(
                'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-200',
                t.done ? 'border-accent bg-accent' : 'border-[var(--border-strong)] hover:border-accent',
              )}
            >
              <AnimatePresence>
                {t.done && (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    transition={{ type: 'spring', stiffness: 500, damping: 22 }}
                    className="flex"
                  >
                    <Check size={12} strokeWidth={3} className="text-[var(--bg-0)]" />
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
            <span className="shrink-0 font-mono text-[11px] text-3">#{t.no}</span>
            {/* 文本 + 划线渐变 */}
            <span className="relative min-w-0 flex-1 truncate text-[14px] text-1">
              {t.text}
              <motion.span
                initial={false}
                animate={{ scaleX: t.done ? 1 : 0 }}
                transition={{ duration: 0.3, ease: 'easeOut' }}
                className="absolute left-0 top-1/2 h-px w-full origin-left bg-[var(--text-3)]"
              />
            </span>
            {t.done && (
              <button
                onClick={() => void reopen(t.id)}
                className="flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 font-mono text-[11px] text-3 opacity-0 transition-all hover:border-accent hover:text-1 group-hover:opacity-100"
              >
                <RotateCcw size={11} />
                重开
              </button>
            )}
          </motion.div>
        ))}
      </div>

      {/* 底部添加行 */}
      {todos.length < 5 && (
        <div className="mt-1">
          <AnimatePresence mode="wait" initial={false}>
            {adding ? (
              <motion.div
                key="input"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="overflow-hidden"
              >
                <div className="flex items-center gap-2 py-2">
                  <Plus size={14} className="shrink-0 text-accent" />
                  <input
                    ref={inputRef}
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void add();
                      if (e.key === 'Escape') {
                        setAdding(false);
                        setDraft('');
                      }
                    }}
                    placeholder="输入待办，Enter 添加 · Esc 取消"
                    className="h-8 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] px-3 text-[13px] text-1 outline-none transition-colors placeholder:text-3 focus:border-accent"
                  />
                  <button
                    onClick={() => void add()}
                    disabled={!draft.trim()}
                    className="h-8 shrink-0 rounded-lg bg-accent px-3 font-mono text-[12px] font-medium text-[var(--bg-0)] transition-opacity disabled:opacity-40"
                  >
                    添加
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.button
                key="trigger"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setAdding(true)}
                className="flex items-center gap-1.5 rounded-lg px-1 py-2 text-[13px] text-3 transition-colors hover:text-1"
              >
                <Plus size={14} />
                添加待办
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}
