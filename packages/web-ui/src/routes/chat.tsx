/* ============================================================
   routes/chat.tsx — thin assembly layer for the rebuilt chat
   (redesign §5.3). All state lives in components/chat/use-chat-state,
   all transport in lib/chat-api + lib/chat-stream; this file only
   wires URL params (?c= / ?agent= / ?list=1), toasts and panes.
   ============================================================ */

import { ArrowLeft, MessageSquare } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { api, ApiError, type AgentSummary } from '../lib/api';
import { chatApi, type ChatConversationSummary } from '../lib/chat-api';
import { agentRefs, knownUserRefs } from '../components/chat/chat-types';
import { ConversationList } from '../components/chat/ConversationList';
import { ConversationMenu } from '../components/chat/ConversationMenu';
import { Composer, type ComposerSeed } from '../components/chat/Composer';
import { MessageList } from '../components/chat/MessageList';
import { NewChatDialog } from '../components/chat/NewChatDialog';
import { ParticipantsMenu } from '../components/chat/ParticipantsMenu';
import { useConversationList, useConversationStream } from '../components/chat/use-chat-state';
import { Button, EmptyState, IconButton, useToast } from '../ui';
import styles from '../components/chat/ChatPage.module.css';

function openerSuggestions(agents: string[], kind: 'dm' | 'group'): string[] {
  const lead = agents.length > 0 ? `@${agents[0]} ` : '';
  if (kind === 'dm') {
    return [
      `${lead}What can you help me with?`.trim(),
      `${lead}Summarize what you are working on`.trim(),
      `${lead}List three things we could do next`.trim(),
    ];
  }
  return [
    `${lead}What can you help me with?`.trim(),
    `${lead}Give us a status summary`.trim(),
    `${lead}Propose a plan for this group`.trim(),
  ];
}

export function Chat() {
  const loc = useLocation();
  const nav = useNavigate();
  const { toast } = useToast();

  const params = new URLSearchParams(loc.search);
  const selectedId = params.get('c');
  const agentParam = params.get('agent');
  const listMode = params.get('list') === '1';

  const [availableAgents, setAvailableAgents] = useState<AgentSummary[]>([]);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  /** Conversations reachable by deep link but outside the current list
      filter (freshly created, archived while viewing, direct ?c= links). */
  const [override, setOverride] = useState<ChatConversationSummary | null>(null);
  const [seed, setSeed] = useState<ComposerSeed | null>(null);

  const reportMutationError = useCallback(
    (message: string) => toast({ title: message, variant: 'error' }),
    [toast],
  );

  const list = useConversationList({
    archived: showArchived ? 'only' : 'exclude',
    onMutationError: reportMutationError,
  });

  const selected = useMemo(() => {
    const found = list.conversations?.find((conv) => conv.id === selectedId) || null;
    if (found) return found;
    return override && override.id === selectedId ? override : null;
  }, [list.conversations, selectedId, override]);

  const stream = useConversationStream(selected?.id ?? null, {
    onConversationRead: list.markConversationRead,
    onActionError: reportMutationError,
  });

  // Visible agent registry (composer hints, new-chat + participants pickers).
  useEffect(() => {
    let live = true;
    api
      .listAgents()
      .then(({ agents }) => {
        if (live) setAvailableAgents(agents.filter((item) => item.visible));
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (live) setAvailableAgents([]);
      });
    return () => {
      live = false;
    };
  }, []);

  // ?agent=<bot> → open (or create) the agent DM, then land on ?c=<id>.
  useEffect(() => {
    if (!agentParam) return undefined;
    let live = true;
    setPageError(null);
    chatApi
      .findOrCreateAgentDm(agentParam)
      .then((conv) => {
        if (!live) return;
        list.upsertConversation(conv);
        setOverride(conv);
        nav(`/chat?c=${encodeURIComponent(conv.id)}`, { replace: true });
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (live) {
          setPageError(
            `Could not open the DM with @${agentParam} (${e instanceof Error ? e.message : 'unknown error'}). Pick a conversation on the left, or try again.`,
          );
        }
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentParam]);

  // Deep link fallback: ?c=<id> for a conversation outside the list filter.
  useEffect(() => {
    if (!selectedId || !list.conversations || selected) return undefined;
    let live = true;
    chatApi
      .getConversation(selectedId)
      .then((conv) => {
        if (live) setOverride(conv);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (live) {
          setPageError(
            `Could not open this conversation (${e instanceof Error ? e.message : 'unknown error'}). It may have been deleted — pick another one on the left.`,
          );
        }
      });
    return () => {
      live = false;
    };
  }, [selectedId, list.conversations, selected]);

  const selectConversation = (id: string) => {
    setOverride(null);
    nav(`/chat?c=${encodeURIComponent(id)}`);
  };

  const backToList = () => {
    setOverride(null);
    nav('/chat?list=1');
  };

  const conversationCreated = (conv: ChatConversationSummary) => {
    list.upsertConversation(conv);
    setOverride(conv);
    setNewChatOpen(false);
    nav(`/chat?c=${encodeURIComponent(conv.id)}`);
  };

  const handleSend = async (content: string, mentions: string[]) => {
    await stream.send(content, mentions);
    // Quiet list refresh so preview / ordering / unread stay truthful.
    void list.refresh().catch(() => undefined);
  };

  const handleRename = async (title: string): Promise<boolean> => {
    if (!selected) return false;
    const ok = await list.renameConversation(selected.id, title);
    if (ok) toast({ title: 'Conversation renamed', variant: 'success' });
    return ok;
  };

  const handleSetArchived = async (archived: boolean): Promise<boolean> => {
    if (!selected) return false;
    const ok = await list.setArchived(selected.id, archived);
    if (ok) {
      toast({ title: archived ? 'Conversation archived' : 'Conversation unarchived', variant: 'success' });
      if (archived && !showArchived) setOverride({ ...selected, archived });
    }
    return ok;
  };

  const handleDelete = async (): Promise<boolean> => {
    if (!selected) return false;
    const ok = await list.deleteConversation(selected.id);
    if (ok) {
      toast({ title: 'Conversation deleted', variant: 'success' });
      setOverride(null);
      nav('/chat?list=1');
    }
    return ok;
  };

  const agents = agentRefs(selected);
  const knownUsers = knownUserRefs(list.conversations);
  const pane = selected && !listMode ? 'thread' : 'list';

  return (
    <div className={styles.page} data-pane={pane}>
      <div className={styles.rail}>
        <ConversationList
          conversations={list.conversations}
          error={list.error}
          activeId={selected?.id ?? null}
          query={query}
          onQueryChange={setQuery}
          showArchived={showArchived}
          onShowArchivedChange={setShowArchived}
          onSelect={selectConversation}
          onNewChat={() => setNewChatOpen(true)}
          onRetry={() => void list.refresh().catch(() => undefined)}
        />
      </div>

      <div className={styles.thread}>
        <header className={styles.header}>
          <div className={styles.headerInner}>
            <IconButton aria-label="Back to conversations" className={styles.back} onClick={backToList}>
              <ArrowLeft size={16} aria-hidden />
            </IconButton>
            <div className={styles.titleBlock}>
              <h1 className={styles.title}>{selected?.title || 'Chat'}</h1>
              <span className={styles.meta}>
                {selected
                  ? `${selected.kind === 'dm' ? 'DM' : 'Group'} · ${selected.participants.length} participant${selected.participants.length === 1 ? '' : 's'}${selected.archived ? ' · archived' : ''}`
                  : 'Pick a conversation'}
              </span>
            </div>
            {selected ? (
              <>
                <ParticipantsMenu
                  conversation={selected}
                  agents={availableAgents}
                  knownUsers={knownUsers}
                  onAdd={(kind, ref) => list.addParticipant(selected.id, { kind, ref })}
                  onRemove={(ref) => list.removeParticipant(selected.id, ref)}
                />
                <ConversationMenu
                  conversation={selected}
                  onRename={handleRename}
                  onSetArchived={handleSetArchived}
                  onDelete={handleDelete}
                />
              </>
            ) : null}
          </div>
        </header>

        {pageError ? (
          <div className={styles.banner} role="alert">
            {pageError}
          </div>
        ) : null}
        {stream.error ? (
          <div className={styles.banner} role="alert">
            {stream.error}
          </div>
        ) : null}

        {!selected ? (
          <div className={styles.emptyWrap}>
            <EmptyState
              icon={<MessageSquare size={20} aria-hidden />}
              title={list.conversations && list.conversations.length === 0 && !showArchived ? 'No conversations yet' : 'Pick a conversation'}
              description={
                list.conversations && list.conversations.length === 0 && !showArchived
                  ? 'Open a direct line to an agent, or create a group with agents and people.'
                  : 'Choose a conversation on the left, or start a new one.'
              }
              action={
                <Button variant="primary" onClick={() => setNewChatOpen(true)}>
                  New chat
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <MessageList
              conversationId={selected.id}
              messages={stream.messages}
              outgoing={stream.outgoing}
              runsByTrigger={stream.runsByTrigger}
              files={stream.files}
              hasMore={stream.hasMore}
              loadingEarlier={stream.loadingEarlier}
              onLoadEarlier={() => void stream.loadEarlier()}
              onEnsureRunEvents={(runId) => void stream.ensureRunEvents(runId)}
              onAnswer={stream.answer}
              onCancel={stream.cancel}
              onRetryOutgoing={(localId) => void stream.retryOutgoing(localId)}
              onDismissOutgoing={stream.dismissOutgoing}
              emptyState={
                <EmptyState
                  icon={<MessageSquare size={20} aria-hidden />}
                  title="No messages yet"
                  description={
                    selected.kind === 'dm'
                      ? 'Send a message to start the agent run — or pick an opener.'
                      : agents.length > 0
                        ? `Mention @${agents[0]} to start an agent run — or pick an opener.`
                        : 'Add an agent from Participants, or use this group as a user chat.'
                  }
                  action={
                    <div className={styles.openers}>
                      {openerSuggestions(agents, selected.kind).map((text) => (
                        <Button
                          key={text}
                          variant="secondary"
                          size="sm"
                          onClick={() => setSeed({ text, nonce: Date.now() })}
                        >
                          {text}
                        </Button>
                      ))}
                    </div>
                  }
                />
              }
            />
            <Composer
              disabled={false}
              knownAgents={agents}
              engine={stream.engine}
              model={stream.model}
              onEngineModelChange={stream.setEngineModel}
              onSend={handleSend}
              seed={seed}
            />
          </>
        )}
      </div>

      <NewChatDialog
        open={newChatOpen}
        onOpenChange={setNewChatOpen}
        agents={availableAgents}
        knownUsers={knownUsers}
        onCreated={conversationCreated}
      />
    </div>
  );
}
