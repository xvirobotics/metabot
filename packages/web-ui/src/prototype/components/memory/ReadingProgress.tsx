import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

/**
 * ReadingProgress — 阅读器右缘浮动阅读进度条（V2 §2 新增.9）
 * 仅 ≥1400px 视口显示：3px 宽、`--grad-accent`、高度 = 滚动进度。
 * 纯 scroll 监听 + transform scaleY（直接写 style，不走 state），无库。
 */
export default function ReadingProgress({
  containerRef,
  resetKey,
}: {
  /** 阅读器滚动容器 */
  containerRef: RefObject<HTMLElement | null>;
  /** 文档切换时重算进度 */
  resetKey?: string;
}) {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    const bar = barRef.current;
    if (!el || !bar) return undefined;
    const update = () => {
      const max = el.scrollHeight - el.clientHeight;
      const p = max > 0 ? Math.min(el.scrollTop / max, 1) : 1;
      bar.style.transform = `scaleY(${p})`;
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      el.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [containerRef, resetKey]);

  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-y-0 right-0 z-10 hidden w-[3px] min-[1400px]:block"
    >
      <div
        ref={barRef}
        className="h-full w-full origin-top rounded-full"
        style={{ background: 'var(--grad-accent)', transform: 'scaleY(0)' }}
      />
    </div>
  );
}
