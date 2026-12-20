import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';

/**
 * T5T 页面级玻璃拟态 Modal（瓶颈编辑 / 终止确认共用）
 * scale 0.96→1 200ms，blur 遮罩，Esc 关闭。
 */

export default function Modal({
  open,
  title,
  eyebrow: _eyebrow,
  danger = false,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  eyebrow: string;
  danger?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[80]"
            style={{ background: 'rgba(5,8,15,0.55)', backdropFilter: 'blur(4px)' }}
            onClick={onClose}
          />
          <div className="pointer-events-none fixed inset-0 z-[85] flex items-end justify-center p-0 sm:items-center sm:p-6">
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className="glass pointer-events-auto max-h-[88dvh] w-full overflow-y-auto rounded-t-2xl shadow-modal sm:max-w-[480px] sm:rounded-xl"
              style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
              role="dialog"
              aria-modal
            >
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-3.5">
                <div>
                  <h3 className="text-[16px] font-semibold text-1" style={danger ? { color: 'var(--danger)' } : undefined}>
                    {title}
                  </h3>
                </div>
                <button
                  onClick={onClose}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-3 transition-colors hover:bg-[var(--bg-3)] hover:text-1"
                  aria-label="关闭"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="px-5 py-4">{children}</div>
            </motion.div>
          </div>
        </>
      )}
    </AnimatePresence>
  );
}
