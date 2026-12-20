import { useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ToastCtx } from './toast-context';

/**
 * Toast — 右上角滑入，accent 左边条，3s 消失（纯 CSS 零 framer-motion 开销）
 * 配合 useToast() 使用。
 */

interface ToastItem {
  id: number;
  message: string;
}

export default function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const push = useCallback((message: string) => {
    const id = ++nextId.current;
    setItems((list) => [...list, { id, message }]);
    window.setTimeout(() => {
      setItems((list) => list.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-4 top-16 z-[100] flex w-[280px] flex-col gap-2">
        {items.map((t) => (
          <div
            key={t.id}
            style={{ animation: 'toast-in 0.2s ease-out both' }}
            className="glass pointer-events-auto relative overflow-hidden rounded-lg px-4 py-3 text-[13px] text-1 shadow-modal"
          >
            <span className="absolute left-0 top-0 h-full w-0.5 bg-accent" />
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
