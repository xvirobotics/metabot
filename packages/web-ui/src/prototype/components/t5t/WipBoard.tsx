import { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { PanInfo } from 'framer-motion';
import { MoveRight } from 'lucide-react';
import { Avatar, useToast } from '@/components/shared';
import { cn } from '@/lib/utils';
import { relTime } from '@/data/mock';
import type { T5TWipCard } from '@/data/mock';

/**
 * WIP 看板（按验收人分组）— 验收人 Tab + 三列（QUEUED / DOING / DONE）。
 * 卡片支持 framer-motion 拖拽换列；另有「移动 →」菜单作为无障碍兜底。
 */

type Column = T5TWipCard['column'];

const COLUMNS: { id: Column; label: string; headClass: string }[] = [
  { id: 'queued', label: 'QUEUED', headClass: 'text-3' },
  { id: 'doing', label: 'DOING', headClass: 'text-accent' },
  { id: 'done', label: 'DONE', headClass: 'text-ok' },
];

const COLUMN_LABEL: Record<Column, string> = {
  queued: 'QUEUED',
  doing: 'DOING',
  done: 'DONE',
};

const EASE = [0.16, 1, 0.3, 1] as [number, number, number, number];

function shortMail(mail: string): string {
  const name = mail.split('@')[0] ?? mail;
  return `${name}@`;
}

export default function WipBoard({
  initial,
  onMove,
}: {
  initial: T5TWipCard[];
  onMove: (id: string, status: Column) => Promise<void>;
}) {
  const [cards, setCards] = useState<T5TWipCard[]>(initial);
  const acceptors = useMemo(() => [...new Set(cards.map((c) => c.acceptor))], [cards]);
  const [acceptor, setAcceptor] = useState<string>(acceptors[0] ?? '');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const columnRefs = useRef<Record<Column, HTMLDivElement | null>>({
    queued: null,
    doing: null,
    done: null,
  });
  const toast = useToast();

  const visible = cards.filter((c) => c.acceptor === acceptor);

  const moveCard = async (id: string, to: Column) => {
    const current = cards.find((card) => card.id === id);
    if (!current || current.column === to) return;
    setCards((list) => {
      return list.map((c) => (c.id === id ? { ...c, column: to } : c));
    });
    try {
      await onMove(id, to);
      toast(`已移动至 ${COLUMN_LABEL[to]}`);
    } catch {
      setCards((list) => list.map((card) => (card.id === id ? { ...card, column: current.column } : card)));
      toast('WIP 移动失败，请重试');
    }
  };

  const onDragEnd = (card: T5TWipCard) => (_: unknown, info: PanInfo) => {
    const { x, y } = info.point;
    for (const col of COLUMNS) {
      const el = columnRefs.current[col.id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        if (col.id !== card.column) void moveCard(card.id, col.id);
        return;
      }
    }
  };

  return (
    <div>
      {/* 验收人 Tab */}
      <div className="flex gap-4 border-b border-[var(--border-subtle)]">
        {acceptors.map((a) => (
          <button
            key={a}
            onClick={() => setAcceptor(a)}
            className={cn(
              'relative flex items-center gap-2 pb-2.5 pt-1 text-[13px] transition-colors',
              acceptor === a ? 'text-1' : 'text-3 hover:text-2',
            )}
          >
            <Avatar id={a} size={20} />
            <span className="font-mono text-[12px]">{shortMail(a)}</span>
            {acceptor === a && (
              <motion.span
                layoutId="wip-acceptor-underline"
                transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                className="absolute inset-x-0 bottom-0 h-0.5 bg-accent"
              />
            )}
          </button>
        ))}
      </div>

      {/* 三列看板 */}
      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        {COLUMNS.map((col, ci) => {
          const list = visible.filter((c) => c.column === col.id);
          return (
            <motion.div
              key={col.id}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ duration: 0.3, delay: ci * 0.08, ease: EASE }}
              ref={(el) => {
                columnRefs.current[col.id] = el;
              }}
              className="min-h-[180px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)] p-2.5"
            >
              <div className={cn('flex items-center gap-1.5 px-1 pb-2', col.headClass)}>
                {col.id === 'doing' && (
                  <span className="relative inline-flex h-1.5 w-1.5">
                    <span className="absolute inset-0 animate-pulse-ring rounded-full bg-accent" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-accent" />
                  </span>
                )}
                <span className="font-mono text-[11px] font-medium uppercase tracking-[0.12em]">
                  {col.label}
                </span>
                <span className="rounded-full bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[11px] leading-none text-3">
                  {list.length}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {list.map((card) => (
                  <motion.div
                    key={card.id}
                    layoutId={card.id}
                    layout
                    drag
                    dragMomentum={false}
                    onDragEnd={onDragEnd(card)}
                    whileDrag={{ scale: 1.03, boxShadow: '0 0 20px rgba(34,211,238,0.18)' }}
                    transition={{ type: 'spring', stiffness: 350, damping: 28 }}
                    className={cn(
                      'group relative cursor-grab rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-2)] p-3 transition-[border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-[var(--border-strong)] active:cursor-grabbing',
                      col.id === 'doing' && 'border-l-2 border-l-accent',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[14px] leading-snug text-1">{card.title}</span>
                      <span className="shrink-0 font-mono text-[11px] text-3">{card.no}</span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between">
                      <span className="font-mono text-[11px] text-3">
                        {relTime(card.updatedAt)}
                      </span>
                      {/* 移动 → 菜单（无障碍兜底） */}
                      <div className="relative">
                        <button
                          onClick={() => setMenuFor(menuFor === card.id ? null : card.id)}
                          className="flex items-center gap-1 rounded border border-[var(--border-subtle)] px-2 py-1.5 font-mono text-[11px] text-3 opacity-100 transition-all hover:border-accent hover:text-1 md:px-1.5 md:py-0.5 md:opacity-0 md:group-hover:opacity-100"
                        >
                          移动
                          <MoveRight size={10} />
                        </button>
                        {menuFor === card.id && (
                          <>
                            <div
                              className="fixed inset-0 z-40"
                              onClick={() => setMenuFor(null)}
                            />
                            <motion.div
                              initial={{ opacity: 0, scale: 0.96 }}
                              animate={{ opacity: 1, scale: 1 }}
                              transition={{ duration: 0.15 }}
                              className="glass absolute right-0 top-full z-50 mt-1 w-[120px] rounded-lg p-1 shadow-modal"
                            >
                              {COLUMNS.filter((c) => c.id !== card.column).map((c) => (
                                <button
                                  key={c.id}
                                  onClick={() => {
                                    void moveCard(card.id, c.id);
                                    setMenuFor(null);
                                  }}
                                  className="w-full rounded-md px-2.5 py-1.5 text-left font-mono text-[11px] text-2 transition-colors hover:bg-[var(--bg-3)] hover:text-1"
                                >
                                  → {c.label}
                                </button>
                              ))}
                            </motion.div>
                          </>
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))}
                {list.length === 0 && (
                  <div className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-6 text-center font-mono text-[11px] text-3">
                    EMPTY
                  </div>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
