import { useState } from 'react';
import { Check, Copy, Terminal } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * CodeBlock — Neutral ChatGPT / Claude style code container
 */
export default function CodeBlock({
  code,
  language = 'bash',
  title,
  lineNumbers = false,
  className,
}: {
  code: string;
  language?: string;
  title?: string;
  lineNumbers?: boolean;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      /* clipboard 不可用时静默 */
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const lines = code.replace(/\n$/, '').split('\n');

  return (
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-1)]',
        className,
      )}
    >
      <div className="flex h-9 items-center gap-2 border-b border-[var(--border-subtle)] px-3.5 text-3">
        <Terminal size={12} className="shrink-0 text-3" />
        {title && <span className="truncate font-mono text-[11px] text-2">{title}</span>}
        <span className="ml-auto flex items-center gap-2">
          <span className="text-[11px] font-medium text-3">{language}</span>
          <button
            type="button"
            onClick={copy}
            className="flex h-6 w-6 items-center justify-center rounded-md text-3 transition-colors hover:bg-[var(--bg-2)] hover:text-1"
            aria-label="复制代码"
          >
            {copied ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
          </button>
        </span>
      </div>
      <pre
        className="flex overflow-x-auto p-4 font-mono text-[12.5px] leading-[1.65] text-1"
        style={{ cursor: 'text' }}
      >
        {lineNumbers && (
          <span
            aria-hidden
            className="mr-4 select-none text-right font-mono text-[11px] leading-[1.86] text-3 opacity-60"
          >
            {lines.map((_, i) => (
              <span key={i} className="block">
                {i + 1}
              </span>
            ))}
          </span>
        )}
        <code className="flex-1">{code}</code>
      </pre>
    </div>
  );
}
