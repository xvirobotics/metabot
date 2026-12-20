import { Radar } from 'lucide-react';

/** 子页面占位 stub —— 由对应页面 agent 替换为完整实现 */
export default function Stub({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div className="mx-auto max-w-[1280px] px-6 py-10">
      <div className="glass flex flex-col items-center rounded-xl px-8 py-20 text-center">
        <Radar size={28} className="text-accent" />
        <div className="hud-label mt-6">// {eyebrow}</div>
        <h2 className="mt-3 font-display text-[28px] font-semibold tracking-tight text-1">{title}</h2>
        <p className="mt-3 max-w-[420px] text-[13px] leading-relaxed text-2">{description}</p>
        <div className="mt-6 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-3)] px-3 py-1.5 font-mono text-[11px] text-3">
          scaffold stub · 等待页面实现
        </div>
      </div>
    </div>
  );
}
