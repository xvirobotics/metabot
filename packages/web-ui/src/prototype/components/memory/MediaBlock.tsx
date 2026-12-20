import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { FileImage, Music, Pause, Play } from 'lucide-react';
import type { DocMedia } from '@/data/memory';

/**
 * MediaBlock — 正文内媒体资产内联（memory.md §3.2）
 * image：CSS 渐变占位卡，hover 轻 scale + 辉光
 * audio：玻璃拟态迷你播放器条（播放钮 + 波形占位渐变条 + mono 时长）
 * video：16:9 圆角播放器，mono 角标 STREAM · 签名 URL，深色渐变封面
 * 每块右下 mono 小字「signed-url · expires HH:MM」（now + 15min）
 */

/** 签名 URL 过期时间：当前 +15 分钟 */
function useExpiry(): string {
  return useMemo(() => {
    const t = new Date(Date.now() + 15 * 60_000);
    return t.toTimeString().slice(0, 5);
  }, []);
}

function SignedNote({ expiry }: { expiry: string }) {
  return (
    <div className="mt-1 text-right font-mono text-[11px] text-3">signed-url · expires {expiry}</div>
  );
}

function ImageMedia({ media, expiry }: { media: DocMedia; expiry: string }) {
  return (
    <figure>
      <motion.div
        whileHover={{ scale: 1.01 }}
        transition={{ duration: 0.2 }}
        className="relative flex h-[220px] items-center justify-center overflow-hidden rounded-lg border border-[var(--border-subtle)] transition-shadow duration-200 hover:shadow-glow"
        style={{
          background:
            'linear-gradient(135deg, rgba(34,211,238,0.14), rgba(14,21,34,0.9) 45%, rgba(167,139,250,0.12))',
        }}
      >
        {/* 伪图表线稿 */}
        <svg className="absolute inset-0 h-full w-full opacity-40" aria-hidden>
          <polyline
            points="0,170 80,140 160,150 240,100 320,116 400,70 480,86 560,40 640,52"
            fill="none"
            stroke="var(--accent)"
            strokeWidth="1.5"
          />
          <polyline
            points="0,190 80,176 160,182 240,150 320,160 400,128 480,140 560,110 640,120"
            fill="none"
            stroke="var(--accent-2)"
            strokeWidth="1.5"
            strokeDasharray="4 4"
          />
        </svg>
        <span className="relative flex items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-1)]/70 px-3 py-1.5 font-mono text-[11px] text-2 backdrop-blur-sm">
          <FileImage size={13} className="text-accent" /> {media.title}
        </span>
      </motion.div>
      <SignedNote expiry={expiry} />
    </figure>
  );
}

function AudioMedia({ media, expiry }: { media: DocMedia; expiry: string }) {
  const [playing, setPlaying] = useState(false);
  return (
    <figure>
      <div className="glass flex h-12 items-center gap-3 rounded-lg px-3">
        <button
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? '暂停' : '播放'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-accent-soft text-accent transition-colors hover:border-accent"
        >
          {playing ? <Pause size={13} /> : <Play size={13} className="ml-0.5" />}
        </button>
        {/* 波形占位渐变条 */}
        <span className="flex h-6 flex-1 items-end gap-[3px] overflow-hidden" aria-hidden>
          {Array.from({ length: 36 }).map((_, i) => {
            const h = 20 + 60 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.35));
            return (
              <motion.span
                key={i}
                animate={playing ? { scaleY: [1, 0.5, 1] } : { scaleY: 1 }}
                transition={
                  playing
                    ? { duration: 0.9, repeat: Infinity, delay: i * 0.04, ease: 'easeInOut' }
                    : { duration: 0.2 }
                }
                className="w-[3px] origin-bottom rounded-full"
                style={{
                  height: `${h}%`,
                  background: 'linear-gradient(180deg, var(--accent), var(--accent-2))',
                  opacity: playing ? 0.95 : 0.55,
                }}
              />
            );
          })}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px] text-3">
          <Music size={12} className="text-accent-2" />
          {media.duration ?? '--:--'}
        </span>
      </div>
      <SignedNote expiry={expiry} />
    </figure>
  );
}

function VideoMedia({ media, expiry }: { media: DocMedia; expiry: string }) {
  const [playing, setPlaying] = useState(false);
  return (
    <figure>
      <div
        className="group relative aspect-video overflow-hidden rounded-lg border border-[var(--border-subtle)]"
        style={{
          background:
            'radial-gradient(ellipse 80% 90% at 50% 20%, rgba(34,211,238,0.10), transparent 60%), linear-gradient(160deg, #0E1522, #05080F)',
        }}
      >
        {/* mock 流式视频本体（无真实源，深色渐变封面） */}
        <video className="absolute inset-0 h-full w-full" preload="none" aria-label={media.title} />
        {/* 角标 */}
        <span className="absolute right-3 top-3 rounded border border-[var(--border-subtle)] bg-[var(--bg-1)]/80 px-2 py-0.5 font-mono text-[11px] tracking-wider text-accent backdrop-blur-sm">
          STREAM · 签名 URL
        </span>
        {/* 中央播放钮 */}
        <button
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? '暂停' : '播放'}
          className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--bg-1)]/70 text-accent backdrop-blur-sm transition-all duration-200 hover:scale-105 hover:shadow-glow"
        >
          {playing ? <Pause size={20} /> : <Play size={20} className="ml-1" />}
        </button>
        {/* 底部控制条 */}
        <div className="absolute inset-x-0 bottom-0 flex h-9 items-center gap-3 bg-gradient-to-t from-[rgba(5,8,15,0.85)] to-transparent px-3">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--bg-3)]">
            <motion.span
              animate={playing ? { width: ['12%', '86%'] } : { width: '12%' }}
              transition={playing ? { duration: 24, ease: 'linear', repeat: Infinity } : { duration: 0.3 }}
              className="block h-full rounded-full"
              style={{ background: 'linear-gradient(90deg, var(--accent), var(--accent-2))' }}
            />
          </span>
          <span className="font-mono text-[11px] text-2">{media.duration ?? '--:--'}</span>
        </div>
      </div>
      <SignedNote expiry={expiry} />
    </figure>
  );
}

export default function MediaBlock({ media }: { media: DocMedia }) {
  const expiry = useExpiry();
  return (
    <motion.div
      initial={{ opacity: 0 }}
      whileInView={{ opacity: 1 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.4 }}
    >
      {media.kind === 'image' && <ImageMedia media={media} expiry={expiry} />}
      {media.kind === 'audio' && <AudioMedia media={media} expiry={expiry} />}
      {media.kind === 'video' && <VideoMedia media={media} expiry={expiry} />}
    </motion.div>
  );
}
