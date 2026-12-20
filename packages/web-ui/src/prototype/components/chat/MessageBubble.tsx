import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { ChatMessage } from '@/data/mock';
import { relTime } from '@/data/mock';
import { Avatar, CodeBlock } from '@/components/shared';
import ToolSummary, { type ToolSummaryData } from './ToolSummary';

/**
 * MessageBubble — 消息流气泡
 * 用户消息（右侧，accent-soft + accent 左边条）/ Agent 消息（左侧，bg-2 玻璃 + violet 左边条）
 * / 系统消息（居中 mono）。Markdown 渲染：代码块=CodeBlock、表格细线框、@mention=violet pill。
 */

const MENTION_RE = /(@metabot-[\w-]+|@[a-z]+(?=@|\s|$|,|，|。))/g;
const MENTION_TEST = /^@[\w-]+$/;

/** 把字符串里的 @提及 渲染为 violet pill */
function withMentions(text: string): ReactNode[] {
  const parts = text.split(MENTION_RE);
  return parts.map((part, i) =>
    MENTION_TEST.test(part) ? (
      <span
        key={i}
        className="mx-0.5 inline-flex items-center rounded-md border border-violet/30 bg-violet-soft px-1.5 py-px font-mono text-[12px] font-medium text-violet"
      >
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

/** 递归处理 children 中的字符串节点 */
function mentionize(node: ReactNode): ReactNode {
  if (typeof node === 'string') return withMentions(node);
  if (Array.isArray(node)) return node.map((n, i) => <span key={i}>{mentionize(n)}</span>);
  return node;
}

export function Markdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        p: ({ children }) => <p className="mb-2 leading-relaxed last:mb-0">{mentionize(children)}</p>,
        li: ({ children }) => <li className="ml-4 list-disc leading-relaxed">{mentionize(children)}</li>,
        ul: ({ children }) => <ul className="mb-2 space-y-0.5 last:mb-0">{children}</ul>,
        ol: ({ children }) => <ol className="mb-2 ml-4 list-decimal space-y-0.5 last:mb-0">{children}</ol>,
        strong: ({ children }) => <strong className="font-semibold text-1">{children}</strong>,
        code: ({ className, children }) => {
          const lang = /language-(\w+)/.exec(className ?? '')?.[1];
          const raw = String(children).replace(/\n$/, '');
          // 块级代码（带语言或多行）→ CodeBlock
          if (lang || raw.includes('\n')) {
            return <CodeBlock code={raw} language={lang ?? 'text'} className="my-2" />;
          }
          return (
            <code className="rounded border border-[var(--border-subtle)] bg-[var(--bg-3)] px-1.5 py-0.5 font-mono text-[12px] text-accent">
              {raw}
            </code>
          );
        },
        pre: ({ children }) => <>{children}</>,
        table: ({ children }) => (
          <div className="my-2 overflow-x-auto rounded-lg border border-[var(--border-subtle)]">
            <table className="w-full border-collapse font-mono text-[12px]">{children}</table>
          </div>
        ),
        th: ({ children }) => (
          <th className="border-b border-[var(--border-subtle)] bg-[var(--bg-3)] px-3 py-1.5 text-left font-medium text-2">
            {children}
          </th>
        ),
        td: ({ children }) => (
          <td className="border-b border-[var(--border-subtle)] px-3 py-1.5 text-2 last:border-b-0">{children}</td>
        ),
        a: ({ children, href }) => (
          <a
            href={href}
            className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
          >
            {children}
          </a>
        ),
        blockquote: ({ children }) => (
          <blockquote className="my-2 border-l-2 border-[var(--border-strong)] pl-3 text-2">{children}</blockquote>
        ),
      }}
    >
      {text}
    </ReactMarkdown>
  );
}

export default function MessageBubble({
  message,
  engineBadge,
  toolSummary,
}: {
  message: ChatMessage;
  /** Agent 消息的 mono 引擎小徽标，如 `codex-cli · gpt-6.3-astra` */
  engineBadge?: string;
  toolSummary?: ToolSummaryData;
}) {
  const { role, author, text, time, readReceipt } = message;

  if (role === 'system') {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3 }}
        className="py-2 text-center font-mono text-[12px] text-3"
      >
        {text}
      </motion.div>
    );
  }

  const isUser = role === 'user';
  const isAgent = role === 'agent';
  const authorName = author.includes('@') ? author.split('@')[0] : author;

  return (
    <motion.div
      initial={{ y: 16, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className={cn('flex w-full gap-2.5', isUser ? 'flex-row-reverse' : 'flex-row')}
    >
      <Avatar id={authorName} type={isAgent ? 'agent' : 'user'} size={30} className="mt-1" />
      <div className={cn('flex max-w-[720px] flex-col', isUser ? 'items-end' : 'items-start')}>
        <div className={cn('mb-1 flex items-baseline gap-2', isUser && 'flex-row-reverse')}>
          <span className={cn('text-[12px] font-medium', isAgent ? 'text-violet' : 'text-2')}>{authorName}</span>
          {isAgent && engineBadge && (
            <span className="mono rounded border border-[var(--border-subtle)] bg-[var(--bg-3)] px-1 py-px text-[11px] text-3">
              {engineBadge}
            </span>
          )}
          <span className="mono text-[11px] text-3">{relTime(time)}</span>
        </div>
        <div
          className={cn(
            'rounded-xl border border-[var(--border-subtle)] px-3.5 py-2.5 text-[14px]',
            isUser
              ? 'border-l-2 border-l-accent bg-accent-soft text-1'
              : 'border-l-2 border-l-violet bg-[var(--bg-2)]/80 text-2 backdrop-blur-sm',
          )}
        >
          {isAgent && toolSummary && <ToolSummary summary={toolSummary} className="mb-2" />}
          <Markdown text={text} />
        </div>
        {isUser && readReceipt && <span className="mono mt-1 text-[11px] text-3">{readReceipt}</span>}
      </div>
    </motion.div>
  );
}
