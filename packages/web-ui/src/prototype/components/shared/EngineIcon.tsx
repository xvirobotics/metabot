import { cn } from '@/lib/utils';
import type { Engine } from '@/data/mock';

/**
 * EngineIcon — 引擎标识
 * Codex CLI = 绿 >_；Kimi Code = 靛 K；Gemini Antigravity = 蓝 G
 */

const ENGINE_META: Record<Engine, { bg: string; fg: string; glyph: string; label: string }> = {
  'codex-cli': { bg: '#34D399', fg: '#0A0F1A', glyph: '>_', label: 'Codex CLI' },
  'kimi-code': { bg: '#818CF8', fg: '#0A0F1A', glyph: 'K', label: 'Kimi Code' },
  antigravity: { bg: '#38BDF8', fg: '#0A0F1A', glyph: 'G', label: 'Gemini Antigravity' },
};

export default function EngineIcon({
  engine,
  size = 18,
  className,
}: {
  engine: Engine;
  size?: number;
  className?: string;
}) {
  const meta = ENGINE_META[engine];
  return (
    <span
      className={cn('inline-flex shrink-0 items-center justify-center rounded font-mono font-semibold', className)}
      style={{
        width: size,
        height: size,
        background: meta.bg,
        color: meta.fg,
        fontSize: size * 0.5,
        lineHeight: 1,
      }}
      title={meta.label}
      aria-label={meta.label}
    >
      {meta.glyph}
    </span>
  );
}
