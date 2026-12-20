import { Check, Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { RunEntry } from '@/data/chat';

export interface ToolSummaryData {
  total: number;
  items: Array<{
    name: string;
    count: number;
  }>;
}

export function summarizeToolEntries(entries: RunEntry[]): ToolSummaryData | undefined {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    if (entry.kind !== 'tool') continue;
    counts.set(entry.tool, (counts.get(entry.tool) ?? 0) + 1);
  }
  const items = [...counts].map(([name, count]) => ({ name, count }));
  const total = items.reduce((sum, item) => sum + item.count, 0);
  return total > 0 ? { total, items } : undefined;
}

export default function ToolSummary({
  summary,
  status = 'completed',
  className,
}: {
  summary?: ToolSummaryData;
  status?: 'running' | 'completed';
  className?: string;
}) {
  if (!summary || summary.total === 0) return null;

  const shown = summary.items.slice(0, 6);
  const hiddenKinds = Math.max(0, summary.items.length - shown.length);
  const label = [
    ...shown.map((item) => `${item.name}${item.count > 1 ? `×${item.count}` : ''}`),
    ...(hiddenKinds > 0 ? [`+${hiddenKinds}`] : []),
    `${summary.total} tools`,
  ].join(' · ');

  return (
    <div
      className={cn(
        'flex max-w-full items-center gap-1.5 overflow-hidden whitespace-nowrap font-mono text-[11px] text-3',
        className,
      )}
      title={label}
      aria-label={`${status === 'completed' ? '工具调用完成' : '工具调用中'}：${label}`}
    >
      {status === 'completed' ? (
        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-ok/12 text-ok">
          <Check size={11} strokeWidth={2.5} />
        </span>
      ) : (
        <Loader2 size={13} className="shrink-0 animate-spin text-accent" />
      )}
      <span className="truncate">{label}</span>
    </div>
  );
}
