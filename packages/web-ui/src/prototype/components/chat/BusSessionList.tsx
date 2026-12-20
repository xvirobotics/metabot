import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { relTime } from '@/data/mock';
import { Avatar } from '@/components/shared';
import { chatApi, type MessageSession } from '../../../lib/chat-api';

/**
 * BusSessionList — /chat?agent=<name> 下的 Agent Bus session 列表。
 * 数据来自 GET /api/messages/sessions，与左侧 conversation SessionList 无关；
 * 空列表时提供「发起新会话」入口（走原 findOrCreateAgentDm → DM）。
 */

interface Props {
  agent: string;
  onBack?: () => void;
  onSelect: (session: MessageSession) => void;
  onNewSession: () => void;
}

const STATUS_STYLE: Record<MessageSession['status'], { label: string; className: string }> = {
  online: { label: '在线', className: 'bg-ok' },
  resumable: { label: '可恢复', className: 'bg-accent' },
  offline: { label: '离线', className: 'bg-text-3' },
  provisioning: { label: '初始化中', className: 'bg-warn' },
};

export default function BusSessionList({ agent, onBack, onSelect, onNewSession }: Props) {
  const [sessions, setSessions] = useState<MessageSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState<number | null>(null);

  const load = useCallback(
    (offset: number, append: boolean) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      void chatApi.listAgentSessions(agent, { limit: 30, offset }).then(
        (result) => {
          setSessions((current) => (append ? [...current, ...result.sessions] : result.sessions));
          setHasMore(result.hasMore);
          setNextOffset(result.nextOffset);
          setError(null);
          setLoading(false);
          setLoadingMore(false);
        },
        () => {
          setError('会话列表加载失败');
          setLoading(false);
          setLoadingMore(false);
        },
      );
    },
    [agent],
  );

  useEffect(() => {
    load(0, false);
  }, [load]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      className="flex h-full min-w-0 flex-1 flex-col bg-[var(--bg-1)]"
    >
      {/* 栏头 */}
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] px-4">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-3 transition-colors hover:bg-[var(--bg-3)] hover:text-1"
            title="返回会话列表"
            aria-label="返回会话列表"
          >
            <ArrowLeft size={15} />
          </button>
        )}
        <Avatar id={agent} type="agent" size={28} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold text-1">{agent}</h3>
          <p className="font-mono text-[11px] text-3">BUS SESSIONS</p>
        </div>
        <button
          type="button"
          onClick={onNewSession}
          className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[12px] text-accent transition-colors hover:border-accent/40 hover:bg-accent-soft"
        >
          <Plus size={13} /> 发起新会话
        </button>
      </div>

      {/* 列表 */}
      <div className="flex-1 overflow-y-auto px-3 pb-4 pt-3">
        {loading && <div className="px-3 pt-8 text-center font-mono text-[12px] text-3">正在加载会话…</div>}
        {!loading && error && (
          <div className="rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 font-mono text-[11px] text-warn">
            {error}
          </div>
        )}
        {!loading && !error && sessions.length === 0 && (
          <div className="flex flex-col items-center gap-3 pt-16">
            <p className="text-[12px] text-3">暂无会话</p>
            <button
              type="button"
              onClick={onNewSession}
              className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-[12px] text-accent transition-colors hover:border-accent/40 hover:bg-accent-soft"
            >
              <Plus size={13} /> 发起新会话
            </button>
          </div>
        )}
        <div className="space-y-0.5">
          {sessions.map((session) => {
            const status = STATUS_STYLE[session.status] ?? STATUS_STYLE.offline;
            const title = session.title?.trim() || session.id.slice(0, 8);
            return (
              <div
                key={session.id}
                onClick={() => onSelect(session)}
                onKeyDown={(event) => event.key === 'Enter' && onSelect(session)}
                role="button"
                tabIndex={0}
                className="group relative flex h-14 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left transition-colors duration-200 hover:bg-[var(--bg-3)]"
              >
                <span className={cn('h-2 w-2 shrink-0 rounded-full', status.className)} title={status.label} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-2 group-hover:text-1">{title}</span>
                  <span className="block truncate font-mono text-[11px] text-3">
                    {status.label}
                    {session.provider ? ` · ${session.provider}` : ''}
                  </span>
                </span>
                <span className="mono shrink-0 text-[11px] text-3">{relTime(session.updatedAt)}</span>
              </div>
            );
          })}
        </div>
        {hasMore && nextOffset != null && (
          <button
            type="button"
            onClick={() => load(nextOffset, true)}
            disabled={loadingMore}
            className="mt-2 w-full rounded-lg border border-[var(--border-subtle)] py-1.5 font-mono text-[11px] text-3 transition-colors hover:border-accent/40 hover:text-1 disabled:opacity-50"
          >
            {loadingMore ? '加载中…' : '加载更多'}
          </button>
        )}
      </div>
    </motion.div>
  );
}
