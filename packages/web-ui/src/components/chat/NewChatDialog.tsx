/* ============================================================
   NewChatDialog — open an agent DM or create a group conversation
   (DM = findOrCreateAgentDm; group = multi agents + people with
   debounced participant search). Ported from the legacy New panel.
   ============================================================ */

import { useMemo, useState } from 'react';
import type { AgentSummary } from '../../lib/api';
import {
  chatApi,
  type ChatConversationSummary,
  type ChatParticipantInput,
} from '../../lib/chat-api';
import { Button, cn, Dialog } from '../../ui';
import { useParticipantSearch } from './use-participant-search';
import styles from './NewChatDialog.module.css';

export interface NewChatDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agents: AgentSummary[];
  /** Emails seen across the user's existing conversations. */
  knownUsers: string[];
  onCreated: (conversation: ChatConversationSummary) => void;
}

type Mode = 'dm' | 'group';

function parseUserRefs(value: string): string[] {
  return value
    .split(/[\s,;]+/)
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}

function activeSearchToken(value: string): string {
  const parts = value.split(/[\s,;]+/).filter(Boolean);
  return parts[parts.length - 1]?.trim() || '';
}

function addUserToList(value: string, ref: string): string {
  const refs = new Set(parseUserRefs(value));
  refs.add(ref.toLowerCase());
  return [...refs].join(', ');
}

export function NewChatDialog({ open, onOpenChange, agents, knownUsers, onCreated }: NewChatDialogProps) {
  const [mode, setMode] = useState<Mode>('dm');
  const [title, setTitle] = useState('');
  const [selectedAgents, setSelectedAgents] = useState<string[]>([]);
  const [userText, setUserText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedUsers = useMemo(() => parseUserRefs(userText), [userText]);
  const searchedUsers = useParticipantSearch(activeSearchToken(userText), 'user');
  const suggestedUsers = useMemo(() => {
    const refs = new Set<string>();
    for (const item of searchedUsers) refs.add(item.ref);
    for (const item of knownUsers) refs.add(item);
    return [...refs].filter((ref) => !selectedUsers.includes(ref)).slice(0, 6);
  }, [searchedUsers, knownUsers, selectedUsers]);

  const canCreate = mode === 'dm' ? selectedAgents.length === 1 : selectedAgents.length + selectedUsers.length > 0;

  const toggleAgent = (ref: string) => {
    setSelectedAgents((current) => {
      if (mode === 'dm') return current[0] === ref ? [] : [ref];
      return current.includes(ref) ? current.filter((item) => item !== ref) : [...current, ref];
    });
  };

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
    if (next === 'dm') setSelectedAgents((current) => current.slice(0, 1));
  };

  const create = async () => {
    if (!canCreate || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'dm') {
        const conv = await chatApi.findOrCreateAgentDm(selectedAgents[0]);
        setSelectedAgents([]);
        onCreated(conv);
        return;
      }
      const participants: ChatParticipantInput[] = [
        ...selectedAgents.map((ref) => ({ kind: 'agent' as const, ref })),
        ...selectedUsers.map((ref) => ({ kind: 'user' as const, ref })),
      ];
      const conv = await chatApi.createConversation('group', title.trim() || undefined, participants);
      setTitle('');
      setUserText('');
      setSelectedAgents([]);
      onCreated(conv);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'unknown error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New chat"
      description="Open a direct line to one agent, or create a group with agents and people."
    >
      <div className={styles.body}>
        <div className={styles.modeSwitch} role="group" aria-label="Conversation kind">
          <button
            type="button"
            className={cn(styles.modeButton, mode === 'dm' && styles.modeActive)}
            aria-pressed={mode === 'dm'}
            onClick={() => switchMode('dm')}
          >
            Agent DM
          </button>
          <button
            type="button"
            className={cn(styles.modeButton, mode === 'group' && styles.modeActive)}
            aria-pressed={mode === 'group'}
            onClick={() => switchMode('group')}
          >
            Group
          </button>
        </div>

        {mode === 'group' ? (
          <label className={styles.field}>
            <span className={styles.label}>Group title</span>
            <input
              className={styles.input}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Optional — defaults to participant names"
            />
          </label>
        ) : null}

        <div className={styles.field}>
          <span className={styles.label}>{mode === 'dm' ? 'Pick one agent' : 'Agents'}</span>
          {agents.length === 0 ? (
            <p className={styles.hint}>No visible agents on this instance.</p>
          ) : (
            <div className={styles.pickerGrid}>
              {agents.map((agent) => {
                const checked = selectedAgents.includes(agent.botName);
                return (
                  <button
                    key={agent.botName}
                    type="button"
                    className={cn(styles.agentOption, checked && styles.agentOptionSelected)}
                    aria-pressed={checked}
                    onClick={() => toggleAgent(agent.botName)}
                  >
                    <span className={styles.agentName}>@{agent.botName}</span>
                    <span className={styles.agentHost}>{agent.host}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {mode === 'group' ? (
          <div className={styles.field}>
            <label className={styles.label} htmlFor="new-chat-people">
              People
            </label>
            <input
              id="new-chat-people"
              className={styles.input}
              value={userText}
              onChange={(event) => setUserText(event.target.value)}
              placeholder="Emails, separated by commas"
            />
            {suggestedUsers.length > 0 ? (
              <div className={styles.suggestions}>
                {suggestedUsers.map((ref) => (
                  <button
                    key={ref}
                    type="button"
                    className={styles.suggestionChip}
                    onClick={() => setUserText((current) => addUserToList(current, ref))}
                  >
                    {ref}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? (
          <div className={styles.error} role="alert">
            <p className={styles.errorWhat}>Could not create the conversation ({error}).</p>
            <p className={styles.errorHow}>Nothing was created — check the participants and try again.</p>
          </div>
        ) : null}

        <div className={styles.actions}>
          <Button variant="primary" disabled={!canCreate || busy} onClick={() => void create()}>
            {busy ? 'Opening…' : mode === 'dm' ? 'Open chat' : 'Create group'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
