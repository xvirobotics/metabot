/* ============================================================
   ParticipantsMenu — view / add / remove participants (contract §B).
   Remove is new in M4: optimistic, AlertDialog-confirmed, rolled
   back by the list hook on failure. The creator can never be
   removed (server: cannot_remove_creator) so the row hides it.
   ============================================================ */

import { UserPlus, Users, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AgentSummary } from '../../lib/api';
import type { ChatConversationSummary } from '../../lib/chat-api';
import { AlertDialog, Badge, Button, cn, Dialog, IconButton } from '../../ui';
import { participantLabel } from './chat-types';
import { useParticipantSearch } from './use-participant-search';
import styles from './ParticipantsMenu.module.css';

export interface ParticipantsMenuProps {
  conversation: ChatConversationSummary;
  agents: AgentSummary[];
  knownUsers: string[];
  onAdd: (kind: 'agent' | 'user', ref: string) => Promise<boolean>;
  onRemove: (ref: string) => Promise<boolean>;
}

export function ParticipantsMenu({
  conversation,
  agents,
  knownUsers,
  onAdd,
  onRemove,
}: ParticipantsMenuProps) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'agent' | 'user'>('agent');
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);

  const searched = useParticipantSearch(ref, kind);
  const existing = useMemo(
    () => new Set(conversation.participants.map((p) => `${p.kind}:${p.ref}`)),
    [conversation.participants],
  );

  const suggestions = useMemo(() => {
    const refs = new Set<string>();
    for (const item of searched) refs.add(item.ref);
    if (kind === 'agent') {
      for (const agent of agents) refs.add(agent.botName);
    } else {
      for (const user of knownUsers) refs.add(user);
    }
    return [...refs].filter((item) => !existing.has(`${kind}:${item}`)).slice(0, 6);
  }, [searched, agents, knownUsers, existing, kind]);

  const add = async (nextRef = ref) => {
    const clean = kind === 'user' ? nextRef.trim().toLowerCase() : nextRef.trim();
    if (!clean || busy) return;
    setBusy(true);
    try {
      const ok = await onAdd(kind, clean);
      if (ok) setRef('');
    } finally {
      setBusy(false);
    }
  };

  const confirmRemove = async () => {
    if (!pendingRemove) return;
    const target = pendingRemove;
    setPendingRemove(null);
    await onRemove(target);
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Participants"
        description={`${conversation.participants.length} in this conversation. The creator can remove anyone; others can only remove themselves.`}
        trigger={
          <Button variant="secondary" size="sm">
            <Users size={14} aria-hidden /> {conversation.participants.length}
          </Button>
        }
      >
        <div className={styles.body}>
          <ul className={styles.list}>
            {conversation.participants.map((p) => {
              const key = `${p.kind}:${p.ref}`;
              const isCreator = p.kind === 'user' && p.ref === conversation.createdBy;
              return (
                <li key={key} className={styles.row}>
                  <span className={styles.rowName}>
                    {p.kind === 'agent' ? '@' : ''}
                    {participantLabel(p)}
                  </span>
                  <Badge tone={p.kind === 'agent' ? 'info' : 'outline'}>{p.kind}</Badge>
                  {isCreator ? <Badge tone="outline">creator</Badge> : null}
                  {!isCreator ? (
                    <IconButton
                      aria-label={`Remove ${p.ref}`}
                      size="sm"
                      onClick={() => setPendingRemove(p.ref)}
                    >
                      <X size={14} aria-hidden />
                    </IconButton>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <div className={styles.addBox}>
            <div className={styles.modeSwitch} role="group" aria-label="Participant kind">
              <button
                type="button"
                className={cn(styles.modeButton, kind === 'agent' && styles.modeActive)}
                aria-pressed={kind === 'agent'}
                onClick={() => setKind('agent')}
              >
                Agent
              </button>
              <button
                type="button"
                className={cn(styles.modeButton, kind === 'user' && styles.modeActive)}
                aria-pressed={kind === 'user'}
                onClick={() => setKind('user')}
              >
                Person
              </button>
            </div>
            <div className={styles.addRow}>
              <input
                className={styles.input}
                value={ref}
                onChange={(event) => setRef(event.target.value)}
                placeholder={kind === 'agent' ? 'Agent name' : 'Person email'}
                aria-label={kind === 'agent' ? 'Agent name' : 'Person email'}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    void add();
                  }
                }}
              />
              <Button variant="secondary" size="sm" disabled={!ref.trim() || busy} onClick={() => void add()}>
                <UserPlus size={14} aria-hidden /> Add
              </Button>
            </div>
            {suggestions.length > 0 ? (
              <div className={styles.suggestions}>
                {suggestions.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={styles.suggestionChip}
                    onClick={() => void add(item)}
                  >
                    {kind === 'agent' ? '@' : ''}
                    {item}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </Dialog>

      <AlertDialog
        open={pendingRemove !== null}
        onOpenChange={(next) => {
          if (!next) setPendingRemove(null);
        }}
        title="Remove participant?"
        description={
          pendingRemove
            ? `${pendingRemove} loses access to this conversation and its history. They can be added back at any time.`
            : undefined
        }
        confirmLabel="Remove participant"
        destructive
        onConfirm={() => void confirmRemove()}
      />
    </>
  );
}
