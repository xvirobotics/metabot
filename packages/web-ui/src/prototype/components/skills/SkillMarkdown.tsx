import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CodeBlock } from '@/components/shared';

/**
 * SkillMarkdown — SKILL.md 全文渲染（skill-detail.md §3）
 * 复用 memory 页 Markdown 规范：H1/H2 accent 竖线、表格细线框、CodeBlock、引用块。
 * 渲染前把全文按 `## ` 切分为小节，便于逐节 stagger 进场 + 锚点目录。
 */

export interface MdSection {
  id: string;
  /** 小节标题；首个小节为「概述」（含 H1 与引言段） */
  title: string;
  /** 该小节的 markdown 正文（不含 H2 标题行本身） */
  body: string;
}

export function splitSkillMarkdown(md: string): MdSection[] {
  const lines = md.split('\n');
  const sections: MdSection[] = [];
  let title = '概述';
  let buf: string[] = [];

  const flush = () => {
    const body = buf.join('\n').trim();
    if (body || sections.length === 0) {
      sections.push({ id: `sec-${sections.length}`, title, body });
    }
  };

  for (const line of lines) {
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      flush();
      title = (h2[1] ?? '').trim();
      buf = [];
    } else {
      buf.push(line);
    }
  }
  flush();
  return sections;
}

const MD_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h1 className="mb-4 border-l-2 border-accent pl-3 font-display text-[22px] font-semibold tracking-[-0.01em] text-1">
      {children}
    </h1>
  ),
  h3: ({ children }) => (
    <h3 className="mb-2 mt-5 text-[15px] font-semibold text-1">{children}</h3>
  ),
  p: ({ children }) => <p className="my-3 text-[14px] leading-relaxed text-2">{children}</p>,
  ul: ({ children }) => (
    <ul className="my-3 list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed text-2 marker:text-accent">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-3 list-decimal space-y-1.5 pl-5 text-[14px] leading-relaxed text-2 marker:text-accent">
      {children}
    </ol>
  ),
  strong: ({ children }) => <strong className="font-semibold text-1">{children}</strong>,
  a: ({ children, href }) => (
    <a href={href} className="text-accent underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-accent">
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-3 rounded-r-lg border-l-2 border-accent bg-accent-soft px-4 py-2 text-[13px] text-2 [&>p]:my-0">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="my-4 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
      <table className="w-full border-collapse text-[13px]">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border-b border-[var(--border-subtle)] bg-[var(--bg-3)] px-3 py-2 text-left font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-3">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border-b border-[var(--border-subtle)] px-3 py-2 text-2">{children}</td>
  ),
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const text = String(children).replace(/\n$/, '');
    const lang = /language-(\w+)/.exec(className ?? '')?.[1];
    if (lang || text.includes('\n')) {
      return <CodeBlock code={text} language={lang ?? 'text'} className="my-4" />;
    }
    return (
      <code className="rounded border border-[var(--border-subtle)] bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[12px] text-accent">
        {children}
      </code>
    );
  },
};

export function MarkdownBody({ body }: { body: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>
      {body}
    </ReactMarkdown>
  );
}

/** 便捷 hook：markdown → 小节数组（memo） */
export function useSkillSections(md: string): MdSection[] {
  return useMemo(() => splitSkillMarkdown(md), [md]);
}
