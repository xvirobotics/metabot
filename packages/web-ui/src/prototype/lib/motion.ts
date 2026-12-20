import type { Transition } from 'framer-motion';

/** Bound long-list entrance delays so large real datasets never feel stuck. */
export function cappedStagger(index: number, step = 0.015, maxIndex = 12): number {
  return Math.min(index, maxIndex) * step;
}

/**
 * V2 弹簧与缓动库（design.md §6.1）
 * 全站动效必须使用下列参数之一，禁止默认 ease 平铺。
 */
export const springSnappy = { type: 'spring', stiffness: 380, damping: 30 } satisfies Transition; // 小控件、选中态
export const springGentle = { type: 'spring', stiffness: 260, damping: 26 } satisfies Transition; // 卡片、面板
export const springBouncy = { type: 'spring', stiffness: 340, damping: 22 } satisfies Transition; // 徽标出现、星标
export const springSlow = { type: 'spring', stiffness: 180, damping: 24 } satisfies Transition; // 抽屉、侧栏

export const easeOutExpo = [0.16, 1, 0.3, 1] as [number, number, number, number]; // 页面/区块进场
export const easeInOutSoft = [0.65, 0, 0.35, 1] as [number, number, number, number]; // 状态过渡

/** 页面转场 V2（§6.2）：配合 AnimatePresence mode="wait" */
export const pageEnter = {
  initial: { opacity: 0, y: 14, scale: 0.995, filter: 'blur(6px)' },
  animate: { opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.34, ease: easeOutExpo },
};
