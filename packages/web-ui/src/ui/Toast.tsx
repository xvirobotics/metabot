import { CircleAlert, CircleCheck, X } from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from './cn';
import styles from './Toast.module.css';

/** Auto-dismiss delay for every toast (§6: stack bottom-right, 4s). */
export const TOAST_DISMISS_MS = 4000;

export type ToastVariant = 'default' | 'success' | 'error';

export interface ToastInput {
  title: string;
  variant?: ToastVariant;
}

interface ToastItem {
  id: number;
  title: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  toast: (input: ToastInput) => void;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const VARIANT_ICON: Record<ToastVariant, ReactNode> = {
  default: null,
  success: <CircleCheck size={16} aria-hidden />,
  error: <CircleAlert size={16} aria-hidden />,
};

/**
 * Lightweight toast stack: bottom-right viewport, aria-live="polite",
 * auto-dismiss after 4s, click to dismiss. Variants carry an icon so the
 * signal is never hue alone.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (input: ToastInput) => {
      const id = ++nextId.current;
      setToasts((current) => [...current, { id, title: input.title, variant: input.variant ?? 'default' }]);
      setTimeout(() => dismiss(id), TOAST_DISMISS_MS);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ toast, dismiss }}>
      {children}
      {createPortal(
        <div className={styles.viewport} aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} data-variant={t.variant} className={styles.toast}>
              {VARIANT_ICON[t.variant] ? <span className={styles.icon}>{VARIANT_ICON[t.variant]}</span> : null}
              <span className={styles.title}>{t.title}</span>
              <button
                type="button"
                className={cn(styles.close)}
                aria-label="Dismiss notification"
                onClick={() => dismiss(t.id)}
              >
                <X size={14} aria-hidden />
              </button>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within <ToastProvider>');
  return ctx;
}
