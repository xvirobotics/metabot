import { createContext } from 'react';

/** Toast 上下文（message → 右上角滑入，3s 消失） */
export const ToastCtx = createContext<(message: string) => void>(() => {});
