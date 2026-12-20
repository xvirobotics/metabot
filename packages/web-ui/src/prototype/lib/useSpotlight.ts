import { useCallback, useRef } from 'react';

/**
 * useSpotlight — Spotlight 卡片跟随光（design.md §1 S3）
 *
 * 监听 pointermove，直接写 `--mx` / `--my` CSS 变量（相对卡片 px），
 * 不走 state，不触发重渲染。配合 `.spotlight` / `.spotlight--violet` /
 * `.spotlight-lite` 类使用。
 *
 * @example
 * const { ref, onPointerMove } = useSpotlight<HTMLDivElement>();
 * <div ref={ref} onPointerMove={onPointerMove} className="spotlight">…</div>
 */
export function useSpotlight<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);

  const onPointerMove = useCallback((e: React.PointerEvent<T>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }, []);

  return { ref, onPointerMove };
}
