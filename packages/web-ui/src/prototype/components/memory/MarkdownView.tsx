import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { Components } from 'react-markdown';
import { CodeBlock } from '@/components/shared';

/**
 * MarkdownView — 阅读器 Markdown 模式（memory.md §3.2）
 * react-markdown + GFM：H1/H2 左侧 accent 短竖线锚点；表格细线框 + 表头 bg-2；
 * 代码块 = CodeBlock 组件；引用块左侧 2px accent 条。
 */

const components: Components = {
  h1: ({ children }) => (
    <h1 className="mb-4 mt-12 text-[26px] font-bold leading-tight tracking-[-0.022em] text-1 first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-3 mt-10 border-b border-[var(--border-subtle)] pb-2 text-[21px] font-semibold leading-snug tracking-[-0.015em] text-1">
      {children}
    </h2>
  ),
  h3: ({ children }) => <h3 className="mb-3 mt-7 text-[18px] font-semibold text-1">{children}</h3>,
  p: ({ children }) => <p className="my-4 text-[16px] leading-[1.85] text-2">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-1">{children}</strong>,
  a: ({ children, href }) => (
    <a
      href={href}
      className="text-accent underline decoration-[var(--border-strong)] underline-offset-4 transition-colors hover:decoration-accent"
      onClick={(e) => e.preventDefault()}
    >
      {children}
    </a>
  ),
  ul: ({ children }) => (
    <ul className="my-4 list-disc space-y-2 pl-5 text-[16px] leading-[1.75] text-2 marker:text-3">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-4 list-decimal space-y-2 pl-5 text-[16px] leading-[1.75] text-2 marker:font-mono marker:text-3">
      {children}
    </ol>
  ),
  li: ({ children }) => <li>{children}</li>,
  input: (props) => (
    <input
      {...props}
      disabled
      className="mr-1.5 h-3.5 w-3.5 translate-y-[2px]"
      style={{ accentColor: 'var(--accent)' }}
    />
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-6 border-l-[3px] border-[var(--border-strong)] py-1 pl-5 pr-4 text-[16px] leading-[1.75] text-2 [&>p]:my-1">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-6 border-[var(--border-subtle)]" />,
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
      <table className="w-full border-collapse text-[13px]">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-[var(--bg-2)]">{children}</thead>,
  th: ({ children }) => (
    <th className="border-b border-[var(--border-subtle)] px-3 py-2 text-left font-mono text-[12px] font-medium text-1">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-b border-[var(--border-subtle)] px-3 py-2 text-2 last:border-b-0">{children}</td>
  ),
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const text = String(children ?? '').replace(/\n$/, '');
    const isBlock = Boolean(className) || text.includes('\n');
    if (!isBlock) {
      return (
        <code className="rounded-md bg-[var(--bg-2)] px-1.5 py-0.5 font-mono text-[0.86em] text-1">
          {text}
        </code>
      );
    }
    const language = /language-(\w+)/.exec(className ?? '')?.[1] ?? 'text';
    return <CodeBlock code={text} language={language} className="my-4" />;
  },
};

export default function MarkdownView({ markdown }: { markdown: string }) {
  return (
    <div className="mx-auto max-w-[720px]" style={{ maxInlineSize: '68ch' }}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {markdown}
      </ReactMarkdown>
    </div>
  );
}
