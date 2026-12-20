import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { FolderOutput, ArrowLeft, Play, Users } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { cn } from '@/lib/utils';
import { formatAgentDesc } from '@/lib/display-name';
import type { ChatMessage as PrototypeMessage, ChatSession, Engine } from '@/data/mock';
import type { ArtifactFile, Run, RunEntry } from '@/data/chat';
import { Avatar, Skeleton, useToast } from '@/components/shared';
import SessionList from '@/components/chat/SessionList';
import BusSessionList from '@/components/chat/BusSessionList';
import ChatHeader from '@/components/chat/ChatHeader';
import MessageBubble from '@/components/chat/MessageBubble';
import ActiveRunBubble from '@/components/chat/ActiveRunBubble';
import Composer from '@/components/chat/Composer';
import ContextPanel from '@/components/chat/ContextPanel';
import type { RightTab } from '@/components/chat/ContextPanel';
import NewSessionModal from '@/components/chat/NewSessionModal';
import type { NewSessionTarget } from '@/components/chat/NewSessionModal';
import { useRealData } from '@/data/real-data';
import { chatApi, type ChatConversationSummary, type ChatMessage, type ChatToolSummary, type MessageSession } from '../../lib/chat-api';
import { useConversationList, useConversationStream } from '../../components/chat/use-chat-state';
import {
  agentRefs,
  liveRunText,
  liveRunTools,
  parseMentionedAgents,
  pendingRunQuestions,
  runIsActive,
  type TimelineRun,
} from '../../components/chat/chat-types';

type MobileTab = 'sessions' | 'chat' | 'detail';

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOf(today) - startOf(d)) / 86_400_000);
  if (diffDays <= 0) return '今天';
  if (diffDays === 1) return '昨天';
  return `${diffDays} 天前`;
}

function toPrototypeEngine(engine?: string | null): Engine {
  if (engine === 'antigravity' || engine === 'agy' || engine === 'gemini') return 'antigravity';
  if (engine === 'kimi' || engine === 'kimi-code') return 'kimi-code';
  return 'codex-cli';
}

function fromPrototypeEngine(engine: Engine): 'kimi' | 'codex' | 'antigravity' {
  if (engine === 'antigravity') return 'antigravity';
  if (engine === 'kimi-code') return 'kimi';
  return 'codex';
}

function toSession(conversation: ChatConversationSummary, agentsOnline: Set<string>): ChatSession {
  const agent = conversation.participants.find((participant) => participant.kind === 'agent');
  const otherUser = conversation.participants.find((participant) => participant.kind === 'user');
  const kind: ChatSession['kind'] = conversation.kind === 'group' ? 'group' : agent ? 'agent' : 'user';
  return {
    id: conversation.id,
    kind,
    name: conversation.title || agent?.displayName || otherUser?.displayName || '未命名会话',
    unread: conversation.unreadCount || 0,
    lastMessage: conversation.lastMessage?.content || '暂无消息',
    lastTime: conversation.lastMessageAt || conversation.updatedAt,
    running: false,
    online: agent ? agentsOnline.has(agent.ref) : true,
    engine: 'codex-cli',
    model: '—',
    participants: conversation.participants.map((participant) => participant.ref),
  };
}

type RenderMessage = PrototypeMessage & { toolSummary?: ChatToolSummary };

function toMessage(message: import('../../lib/chat-api').ChatMessage): RenderMessage {
  return {
    id: message.id,
    sessionId: message.conversationId,
    role: message.kind === 'assistant' ? 'agent' : message.kind === 'system' ? 'system' : 'user',
    author: message.senderDisplayName || message.senderRef,
    text: message.content,
    time: message.createdAt,
    readReceipt: message.kind === 'user' ? '已发送' : undefined,
    ...(message.toolSummary ? { toolSummary: message.toolSummary } : {}),
  };
}

function toRun(run: TimelineRun, index: number): Run {
  const entries: RunEntry[] = [];
  for (const [toolIndex, tool] of liveRunTools(run).entries()) {
    entries.push({
      id: `${run.id}-tool-${toolIndex}`,
      kind: 'tool',
      tool: tool.name,
      args: tool.detail,
      state: tool.status === 'running' ? 'running' : 'done',
      result: tool.status === 'running' ? undefined : tool.status,
    });
  }
  for (const question of pendingRunQuestions(run)) {
    entries.push({
      id: question.toolUseId,
      kind: 'ask',
      question: question.question,
      options: question.options.map((option) => option.label),
    });
  }
  const text = liveRunText(run);
  if (text) {
    entries.push({
      id: `${run.id}-stream`,
      kind: 'stream',
      fullText: text,
      shown: text.length,
      done: !runIsActive(run),
    });
  }
  const status: Run['status'] =
    run.status === 'completed'
      ? 'completed'
      : run.status === 'failed'
        ? 'failed'
        : run.status === 'canceled'
          ? 'cancelled'
          : 'running';
  return {
    id: run.id,
    no: index + 1,
    sessionId: run.conversationId,
    agent: run.targetAgentRef,
    engine: toPrototypeEngine(run.engine),
    model: run.model || 'default',
    status,
    startedAt: new Date(run.updatedAt).getTime(),
    collapsed: false,
    entries,
  };
}

/** Only in-flight work belongs in the message stream; completed output is
 * already persisted as an Agent message and rendering its Run duplicates it. */
export function runsForMessageStream(runs: Run[]): Run[] {
  return runs.filter((run) => run.status === 'running');
}

function formatBytes(bytes: number | null): string {
  if (bytes == null) return '未知大小';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function Chat() {
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedAgent = searchParams.get('agent');
  const requestedSession = searchParams.get('session');
  const { agents, currentUser } = useRealData();
  const conversationList = useConversationList({
    onMutationError: (message) => toast(message),
  });
  const [activeId, setActiveId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<RightTab>('runs');
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(true);
  const [mobileTab, setMobileTab] = useState<MobileTab>('chat');
  const [modalOpen, setModalOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Bus 视图（?agent= / ?agent=&session=）不打开 conversation 维度的 SSE 流。
  const stream = useConversationStream(requestedAgent ? null : activeId, {
    onConversationRead: conversationList.markConversationRead,
    onActionError: (message) => toast(message),
  });

  const conversations = useMemo(() => conversationList.conversations ?? [], [conversationList.conversations]);
  const agentsOnline = useMemo(
    () => new Set(agents.filter((agent) => agent.online).map((agent) => agent.name)),
    [agents],
  );
  const activeRuns = useMemo(() => [...stream.runsByTrigger.values()].flat(), [stream.runsByTrigger]);
  const activeRunIds = useMemo(
    () => new Set(activeRuns.filter(runIsActive).map((run) => run.conversationId)),
    [activeRuns],
  );
  const sessions = useMemo(
    () =>
      conversations.map((conversation) => ({
        ...toSession(conversation, agentsOnline),
        running: activeRunIds.has(conversation.id),
      })),
    [activeRunIds, agentsOnline, conversations],
  );

  useEffect(() => {
    if (requestedAgent) return;
    if (!activeId && conversations[0]) setActiveId(conversations[0].id);
    if (activeId && !conversations.some((conversation) => conversation.id === activeId)) {
      setActiveId(conversations[0]?.id ?? null);
    }
  }, [activeId, conversations, requestedAgent]);

  // BusSessionList 的「发起新会话」入口：走原 findOrCreateAgentDm 进入 DM，
  // 并清掉 URL 上的 agent/session 参数回到标准对话视图。
  const startAgentDm = useCallback(
    (agentName: string) => {
      void chatApi.findOrCreateAgentDm(agentName).then(
        (conversation) => {
          conversationList.upsertConversation(conversation);
          setActiveId(conversation.id);
          setSearchParams({});
        },
        () => toast(`无法打开与 ${agentName} 的会话`),
      );
    },
    [conversationList, setSearchParams, toast],
  );

  const activeConversation = conversations.find((conversation) => conversation.id === activeId) ?? null;
  const session = sessions.find((item) => item.id === activeId) ?? sessions[0] ?? null;
  const messages = useMemo(() => (stream.messages ?? []).map(toMessage), [stream.messages]);
  const runs = useMemo(() => activeRuns.map((run, index) => toRun(run, index)), [activeRuns]);
  const messageRuns = useMemo(() => runsForMessageStream(runs), [runs]);
  const artifacts = useMemo<ArtifactFile[]>(
    () =>
      stream.files.map((file, index) => ({
        id: file.id,
        sessionId: file.conversationId,
        runNo: Math.max(1, activeRuns.findIndex((run) => run.id === file.runId) + 1 || index + 1),
        name: file.name,
        size: formatBytes(file.sizeBytes),
        path: file.storageKey,
        createdAt: file.createdAt,
      })),
    [activeRuns, stream.files],
  );
  const participants = activeConversation?.participants.map((participant) => participant.ref) ?? [];
  const engine = toPrototypeEngine(stream.engine);
  const model = stream.model || 'default';

  const selectSession = useCallback(
    (id: string) => {
      setActiveId(id);
      conversationList.markConversationRead(id);
      setMobileTab('chat');
    },
    [conversationList],
  );

  const handleSend = useCallback(
    (text: string) => {
      void stream.send(text, parseMentionedAgents(text, agentRefs(activeConversation)));
    },
    [activeConversation, stream],
  );

  const handlePickTarget = useCallback(
    async (target: NewSessionTarget) => {
      try {
        const sameTargetCount = conversations.filter((conversation) =>
          conversation.participants.some(
            (participant) => participant.kind === target.kind && participant.ref === target.id,
          ),
        ).length;
        const title = sameTargetCount > 0 ? `${target.label} · ${sameTargetCount + 1}` : target.label;
        const conversation = await chatApi.createConversation('dm', title, [
          { kind: target.kind, ref: target.id, displayName: target.label },
        ]);
        conversationList.upsertConversation(conversation);
        setActiveId(conversation.id);
        setMobileTab('chat');
      } catch {
        toast(`无法创建与 ${target.label} 的会话`);
      }
    },
    [conversationList, conversations, toast],
  );

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (el && el.scrollTop < 48 && stream.hasMore && !stream.loadingEarlier) void stream.loadEarlier();
  }, [stream]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 260;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }, [activeId, messageRuns.length, messages.length]);

  if (requestedAgent && requestedSession) {
    return (
      <BusSessionHistoryView
        agent={requestedAgent}
        sessionId={requestedSession}
        onBack={() => setSearchParams({ agent: requestedAgent })}
      />
    );
  }

  if (requestedAgent) {
    return (
      <div className="flex h-[calc(100dvh-3rem-env(safe-area-inset-top))] flex-col overflow-hidden md:h-[100dvh]">
        <BusSessionList
          agent={requestedAgent}
          onBack={() => setSearchParams({})}
          onSelect={(busSession) => setSearchParams({ agent: requestedAgent, session: busSession.id })}
          onNewSession={() => startAgentDm(requestedAgent)}
        />
      </div>
    );
  }

  if (!session || !activeConversation) {
    const loading = conversationList.conversations == null && !conversationList.error;
    const sortedAgents = [...agents].sort((a, b) => {
      const aMine = a.owner === currentUser.email ? 1 : 0;
      const bMine = b.owner === currentUser.email ? 1 : 0;
      if (aMine !== bMine) return bMine - aMine;
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    const pickable = sortedAgents.slice(0, 6);
    return (
      <div className="flex h-[calc(100dvh-3rem-env(safe-area-inset-top))] items-center justify-center overflow-y-auto px-6 md:h-[100dvh]">
        <div className="w-full max-w-[680px] py-12">
          {loading ? (
            <div role="status" aria-label="正在加载会话" className="space-y-4">
              <div className="skeleton mx-auto h-8 w-72" />
              <div className="skeleton mx-auto h-4 w-56" />
              <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="skeleton h-[74px] rounded-2xl" />
                ))}
              </div>
            </div>
          ) : (
            <>
              <h1 className="text-center text-[30px] font-semibold tracking-[-0.025em] text-1">今天想让哪个 Agent 帮你？</h1>
              <p className="mt-2 text-center text-[15px] text-2">选择一个 Agent 开始对话，任务会在它所在的机器上执行。</p>
              {conversationList.error && (
                <div role="alert" className="mx-auto mt-6 flex max-w-[540px] items-center gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-1)] px-4 py-3 text-left">
                  <span className="h-2 w-2 shrink-0 rounded-full bg-warn" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium text-1">
                      {conversationList.error.includes('web_identity') ? '请使用有效的本地访问令牌登录' : '暂时无法读取历史会话'}
                    </p>
                    <p className="mt-0.5 text-[12.5px] text-3">
                      {conversationList.error.includes('web_identity')
                        ? '当前令牌无权读取 Web 会话，请重新输入本地 Bearer Token。'
                        : '网络或服务暂时异常，可以刷新页面重试。'}
                    </p>
                  </div>
                  {conversationList.error.includes('web_identity') ? (
                    <a
                      href="/"
                      onClick={(e) => {
                        e.preventDefault();
                        window.location.reload();
                      }}
                      className="xvi-btn-primary h-8 shrink-0 px-3.5 text-[12.5px]"
                    >
                      重新登录
                    </a>
                  ) : (
                    <button type="button" onClick={() => window.location.reload()} className="xvi-btn-ghost h-8 shrink-0 px-3 text-[13px]">
                      刷新
                    </button>
                  )}
                </div>
              )}
              {(() => {
                const ssoLocked = Boolean(conversationList.error?.includes('web_identity'));
                return (
                  <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {pickable.map((agent) => (
                      <button
                        key={agent.name}
                        type="button"
                        onClick={() => {
                          if (ssoLocked) {
                            toast('请先登录后发起对话');
                            return;
                          }
                          startAgentDm(agent.name);
                        }}
                        title={ssoLocked ? '请先登录后发起对话' : agent.name}
                        className="group flex items-start gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elev)] p-3.5 text-left transition-all hover:border-[var(--border-strong)] hover:shadow-[var(--glow-md)]"
                      >
                        <Avatar id={agent.name} type="agent" size={36} className="shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-1">{agent.name}</span>
                            {agent.online && (
                              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-ok">
                                <span className="h-1.5 w-1.5 rounded-full bg-ok" /> 在线
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-2">
                            {formatAgentDesc(agent.description, agent.owner, agent.name)}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })()}
              <p className="mt-6 text-center text-[13px] text-3">
                也可以在 <a href="/agents" className="font-medium text-[var(--accent-ink)] hover:underline">Agents</a> 页面查看全部 {agents.length} 个 Agent
              </p>
            </>
          )}
        </div>
      </div>
    );
  }

  const engineBadge = `${engine} · ${model} · ${stream.streamMode.toUpperCase()}`;
  const centerColumn = (
    <div className={cn('h-full min-w-0 flex-1 flex-col', mobileTab === 'chat' ? 'flex' : 'hidden lg:flex')}>
      <ChatHeader
        session={{ ...session, participants }}
        engine={engine}
        model={model}
        onEngineChange={(nextEngine, nextModel) => {
          stream.setEngineModel(fromPrototypeEngine(nextEngine), nextModel);
          toast(`已切换引擎 · ${nextEngine} / ${nextModel} · 下个 Run 生效`);
        }}
        onShowParticipants={() => {
          setRightTab('people');
          setRightCollapsed(false);
          setMobileTab('detail');
        }}
        rightCollapsed={rightCollapsed}
        onToggleRight={() => setRightCollapsed((current) => !current)}
      />

      <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[860px] flex-col gap-4 px-4 py-5 sm:px-6 sm:py-6">
          <AnimatePresence>
            {stream.loadingEarlier && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-3">
                <Skeleton className="h-12 w-2/3 rounded-xl" />
                <Skeleton className="ml-auto h-10 w-1/2 rounded-xl" />
              </motion.div>
            )}
          </AnimatePresence>
          {stream.error && (
            <div className="rounded-xl bg-[var(--warn-soft)] px-3 py-2 text-[13px] text-warn">
              {stream.error}
            </div>
          )}
          {messages.map((message, index) => {
            const showDay = index === 0 || dayLabel(messages[index - 1].time) !== dayLabel(message.time);
            return (
              <div key={message.id} className="contents">
                {showDay && (
                  <div className="py-1 text-center text-[12px] font-medium text-3">{dayLabel(message.time)}</div>
                )}
                <MessageBubble message={message} engineBadge={engineBadge} toolSummary={message.toolSummary} />
              </div>
            );
          })}
          {messageRuns.map((run) => (
            <ActiveRunBubble
              key={run.id}
              run={run}
              onCancel={(runId) => void stream.cancel(runId)}
              onAnswer={(runId, toolUseId, answer) => void stream.answer(runId, toolUseId, answer)}
            />
          ))}
        </div>
      </div>
      <Composer onSend={handleSend} />
    </div>
  );

  const rightPanelInner = (
    <ContextPanel
      session={{ ...session, participants }}
      liveRuns={runs}
      history={[]}
      artifacts={artifacts}
      participants={participants}
      tab={rightTab}
      onTabChange={setRightTab}
      onLocateRun={(runId) =>
        document.getElementById(`run-${runId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      onRemoveParticipant={(ref) => void conversationList.removeParticipant(activeConversation.id, ref)}
      onAddParticipant={(ref, kind) => void conversationList.addParticipant(activeConversation.id, { kind, ref })}
    />
  );

  return (
    <div className="flex h-[calc(100dvh-3rem-env(safe-area-inset-top))] flex-col overflow-hidden md:h-[100dvh]">
      <div className="flex shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-1)] lg:hidden">
        {(['sessions', 'chat', 'detail'] as MobileTab[]).map((key) => (
          <button
            key={key}
            onClick={() => setMobileTab(key)}
            className={cn(
              'flex-1 border-b-2 py-2.5 text-[13px] font-medium min-h-[44px]',
              mobileTab === key ? 'border-[var(--accent)] text-1' : 'border-transparent text-3',
            )}
          >
            {key === 'sessions' ? '会话' : key === 'chat' ? '聊天' : '详情'}
          </button>
        ))}
      </div>
      <div className="flex min-h-0 flex-1">
        <div
          className={cn(
            'h-full w-full shrink-0 transition-[width] duration-200 ease-out',
            leftCollapsed ? 'lg:w-16' : 'lg:w-[280px]',
            mobileTab === 'sessions' ? 'block' : 'hidden lg:block',
          )}
        >
          <SessionList
            sessions={sessions}
            activeId={activeConversation.id}
            collapsed={leftCollapsed}
            onToggleCollapsed={() => setLeftCollapsed((current) => !current)}
            onSelect={selectSession}
            onNewSession={() => setModalOpen(true)}
            onRename={(id, title) => void conversationList.renameConversation(id, title)}
            onArchive={(id) => void conversationList.setArchived(id, true)}
            onDelete={(id) => void conversationList.deleteConversation(id)}
          />
        </div>
        {centerColumn}
        <motion.aside
          initial={{ x: 24, opacity: 0 }}
          animate={{ x: 0, opacity: 1, width: rightCollapsed ? 40 : 300 }}
          transition={{
            x: { duration: 0.35, delay: 0.2 },
            opacity: { duration: 0.35, delay: 0.2 },
            width: { type: 'spring', stiffness: 320, damping: 32 },
          }}
          className={cn(
            'h-full shrink-0 overflow-hidden border-l border-[var(--border-subtle)] bg-[var(--bg-1)]',
            mobileTab === 'detail' ? 'block w-full lg:w-auto' : 'hidden lg:block',
          )}
        >
          {rightCollapsed ? (
            <div className="hidden h-full flex-col items-center gap-2 pt-3 lg:flex">
              <button
                onClick={() => {
                  setRightCollapsed(false);
                  setRightTab('runs');
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-3 hover:text-1"
                title="运行"
              >
                <Play size={14} />
              </button>
              <button
                onClick={() => {
                  setRightCollapsed(false);
                  setRightTab('files');
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-3 hover:text-1"
                title="产出"
              >
                <FolderOutput size={14} />
              </button>
              <button
                onClick={() => {
                  setRightCollapsed(false);
                  setRightTab('people');
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-3 hover:text-1"
                title="参与者"
              >
                <Users size={14} />
              </button>
            </div>
          ) : (
            <div className="h-full">{rightPanelInner}</div>
          )}
        </motion.aside>
      </div>
      <NewSessionModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onPick={(target) => void handlePickTarget(target)}
      />
    </div>
  );
}

interface SessionOutgoingEntry {
  status: 'sending' | 'failed';
  text: string;
  error?: string;
}

/** 轮询合并：未向前翻页时用最新一页整体替换（保留尚未上屏的本地气泡）；
 * 已向前翻页时只把最新一页里未见过的消息 append 到尾部，不重排、不动翻页游标。 */
export function mergeSessionHistory(
  current: ChatMessage[] | null,
  latest: ChatMessage[],
  pagedBack: boolean,
): ChatMessage[] {
  const pending = (current ?? []).filter((m) => m.id.startsWith('local-'));
  if (!pagedBack) {
    const known = new Set(latest.map((m) => m.id));
    return [...latest, ...pending.filter((m) => !known.has(m.id))];
  }
  if (!current) return [...latest, ...pending];
  const known = new Set(current.map((m) => m.id));
  const fresh = latest.filter((m) => !known.has(m.id));
  return [...current, ...fresh];
}

/** 单个 Bus session 的对话视图（/chat?agent=<name>&session=<id>）。
 * 历史来自 GET /api/messages/history，10s 轮询增量刷新（翻页状态不被重置）；
 * 滚动到顶时用 oldestMessageId 作为 before 游标向前翻页；
 * 发送走 POST /api/messages，本地乐观气泡支持失败重试。 */
export function BusSessionHistoryView({
  agent,
  sessionId,
  onBack,
}: {
  agent: string;
  sessionId: string;
  onBack: () => void;
}) {
  const [rawMessages, setRawMessages] = useState<ChatMessage[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [oldestMessageId, setOldestMessageId] = useState<string | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<MessageSession['status'] | null>(null);
  const [sessionTitle, setSessionTitle] = useState<string | null>(null);
  const [agentName, setAgentName] = useState(agent);
  const [outgoing, setOutgoing] = useState<Map<string, SessionOutgoingEntry>>(new Map());
  const scrollRef = useRef<HTMLDivElement>(null);
  const initialScrolled = useRef(false);
  const stickToBottom = useRef(false);
  const pagedBackRef = useRef(false);
  const roomIdRef = useRef<string | null>(null);
  const outgoingRef = useRef(outgoing);
  outgoingRef.current = outgoing;

  const loadLatest = useCallback(
    () =>
      chatApi.listSessionHistory(sessionId, { limit: 50 }).then(
        (result) => {
          roomIdRef.current = result.roomId;
          setStatus(result.sessionStatus);
          setSessionTitle(result.sessionTitle ?? null);
          setAgentName(result.agentName || agent);
          setError(null);
          const pagedBack = pagedBackRef.current;
          setRawMessages((current) => mergeSessionHistory(current, result.messages, pagedBack));
          if (!pagedBack) {
            setHasMore(result.hasMore);
            setOldestMessageId(result.oldestMessageId);
          }
        },
        () => setError('会话历史加载失败'),
      ),
    [agent, sessionId],
  );

  useEffect(() => {
    setRawMessages(null);
    setHasMore(false);
    setOldestMessageId(null);
    setError(null);
    setSessionTitle(null);
    setOutgoing(new Map());
    initialScrolled.current = false;
    stickToBottom.current = false;
    pagedBackRef.current = false;
    roomIdRef.current = null;
    void loadLatest();
    const timer = setInterval(() => void loadLatest(), 10_000);
    return () => clearInterval(timer);
  }, [loadLatest]);

  const loadEarlier = useCallback(() => {
    if (!oldestMessageId || loadingEarlier) return;
    setLoadingEarlier(true);
    void chatApi.listSessionHistory(sessionId, { limit: 50, before: oldestMessageId }).then(
      (result) => {
        pagedBackRef.current = true;
        setRawMessages((current) => [...result.messages, ...(current ?? [])]);
        setHasMore(result.hasMore);
        setOldestMessageId(result.oldestMessageId);
        setLoadingEarlier(false);
      },
      () => {
        setError('更早的消息加载失败');
        setLoadingEarlier(false);
      },
    );
  }, [loadingEarlier, oldestMessageId, sessionId]);

  const deliver = useCallback(
    async (localId: string, text: string) => {
      try {
        const result = await chatApi.sendSessionMessage({ agentId: agent, sessionId, message: text });
        setOutgoing((current) => {
          const next = new Map(current);
          next.delete(localId);
          return next;
        });
        // 本地气泡换上服务端 messageId，轮询按 id 去重后不会重复出现
        setRawMessages((current) =>
          (current ?? []).map((m) => (m.id === localId ? { ...m, id: result.messageId } : m)),
        );
      } catch (err) {
        const detail = err instanceof Error ? err.message : 'send_failed';
        setOutgoing((current) => new Map(current).set(localId, { status: 'failed', text, error: detail }));
      }
    },
    [agent, sessionId],
  );

  const handleSend = useCallback(
    (text: string) => {
      const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const localMessage: ChatMessage = {
        id: localId,
        conversationId: roomIdRef.current ?? '',
        kind: 'user',
        senderKind: 'user',
        senderRef: 'me',
        senderDisplayName: 'You',
        content: text,
        mentionedAgentRefs: [],
        runId: null,
        createdAt: new Date().toISOString(),
      };
      setRawMessages((current) => [...(current ?? []), localMessage]);
      setOutgoing((current) => new Map(current).set(localId, { status: 'sending', text }));
      stickToBottom.current = true;
      void deliver(localId, text);
    },
    [deliver],
  );

  const retryOutgoing = useCallback(
    (localId: string) => {
      const entry = outgoingRef.current.get(localId);
      if (!entry) return;
      setOutgoing((current) => new Map(current).set(localId, { status: 'sending', text: entry.text }));
      void deliver(localId, entry.text);
    },
    [deliver],
  );

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (el && el.scrollTop < 48 && hasMore && !loadingEarlier) loadEarlier();
  }, [hasMore, loadEarlier, loadingEarlier]);

  const messages = useMemo(() => (rawMessages ?? []).map(toMessage), [rawMessages]);

  useEffect(() => {
    if (!rawMessages || initialScrolled.current) return;
    initialScrolled.current = true;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rawMessages]);

  // 发送后（本地气泡上屏）滚到底部
  useEffect(() => {
    if (!stickToBottom.current) return;
    stickToBottom.current = false;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [rawMessages]);

  const statusLabel =
    status === 'online' ? '在线' : status === 'resumable' ? '可恢复' : status === 'provisioning' ? '初始化中' : '离线';

  return (
    <div className="flex h-[calc(100dvh-3rem-env(safe-area-inset-top))] flex-col overflow-hidden bg-[var(--bg-1)] md:h-[100dvh]">
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-[var(--border-subtle)] px-4">
        <button
          type="button"
          onClick={onBack}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-3 transition-colors hover:bg-[var(--bg-3)] hover:text-1"
          title="返回会话列表"
          aria-label="返回会话列表"
        >
          <ArrowLeft size={15} />
        </button>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold text-1">{agentName}</h3>
          <p className="truncate font-mono text-[11px] text-3">
            {sessionTitle || `SESSION ${sessionId.slice(0, 8)}`} · {statusLabel}
          </p>
        </div>
      </div>

      <div ref={scrollRef} onScroll={onScroll} className="flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[860px] flex-col gap-4 px-4 py-5 sm:px-6 sm:py-6">
          <AnimatePresence>
            {loadingEarlier && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-3">
                <Skeleton className="h-12 w-2/3 rounded-xl" />
                <Skeleton className="ml-auto h-10 w-1/2 rounded-xl" />
              </motion.div>
            )}
          </AnimatePresence>
          {error && (
            <div className="rounded-xl bg-[var(--warn-soft)] px-3 py-2 text-[13px] text-warn">
              {error}
            </div>
          )}
          {!rawMessages && !error && (
            <div className="pt-8 text-center font-mono text-[12px] text-3">正在加载会话历史…</div>
          )}
          {rawMessages?.length === 0 && !error && (
            <div className="pt-8 text-center text-[12px] text-3">该会话暂无消息</div>
          )}
          {messages.map((message, index) => {
            const showDay = index === 0 || dayLabel(messages[index - 1].time) !== dayLabel(message.time);
            const pending = outgoing.get(message.id);
            return (
              <div key={message.id} className="contents">
                {showDay && (
                  <div className="py-1 text-center text-[12px] font-medium text-3">{dayLabel(message.time)}</div>
                )}
                <MessageBubble message={message} engineBadge={agentName} toolSummary={message.toolSummary} />
                {pending?.status === 'sending' && (
                  <div className="-mt-2 text-right font-mono text-[11px] text-3">发送中…</div>
                )}
                {pending?.status === 'failed' && (
                  <div className="-mt-2 flex items-center justify-end gap-2 font-mono text-[11px] text-danger">
                    <span className="truncate">发送失败{pending.error ? ` · ${pending.error}` : ''}</span>
                    <button
                      type="button"
                      onClick={() => retryOutgoing(message.id)}
                      className="shrink-0 rounded-md border border-danger/40 px-2 py-0.5 transition-colors hover:bg-danger/10"
                    >
                      重试
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <Composer onSend={handleSend} />
    </div>
  );
}
