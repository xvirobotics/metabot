import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { ApiError } from '../../lib/api';
import { t5tError } from '../../lib/t5t-api';
import { Button, Dialog, IconButton, Tooltip } from '../../ui';
import formStyles from './forms.module.css';
import styles from './CollaboratorBar.module.css';

interface CollaboratorBarProps {
  collaborators?: string[];
  /** Manager gate (leader or admin) — shows add/remove affordances. */
  canManage: boolean;
  /** Mutation owned by the parent (toast + refresh there). Throw to keep the
      add dialog open and show the error inline. */
  onChange: (action: 'add' | 'remove', agent: string) => Promise<void>;
}

/** Collaborator ACL chips (shared agents) with manager-only add/remove —
    previously CLI-only (`metabot t5t collaborators`). */
export function CollaboratorBar({ collaborators = [], canManage, onChange }: CollaboratorBarProps) {
  const agents = [...new Set(collaborators.map((a) => a.trim()).filter(Boolean))];
  const [addOpen, setAddOpen] = useState(false);
  const [agent, setAgent] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [err, setErr] = useState<{ message: string; hint?: string } | null>(null);
  const [wasOpen, setWasOpen] = useState(addOpen);
  if (addOpen !== wasOpen) {
    setWasOpen(addOpen);
    if (addOpen) {
      setAgent('');
      setErr(null);
    }
  }

  const trimmed = agent.trim().toLowerCase();
  const canSubmit = trimmed.length > 0 && !agents.includes(trimmed) && !busy;

  const submitAdd = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setErr(null);
    try {
      await onChange('add', trimmed);
      setAddOpen(false);
    } catch (e) {
      const copy = e instanceof ApiError ? t5tError(e, 'Add collaborator') : { message: 'Add collaborator failed.' };
      setErr(copy);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (name: string) => {
    if (removing) return;
    setRemoving(name);
    try {
      await onChange('remove', name);
    } catch {
      /* parent already toasted; nothing to roll back here */
    } finally {
      setRemoving(null);
    }
  };

  if (agents.length === 0 && !canManage) return null;

  return (
    <div className={styles.bar}>
      <span className="ds-eyebrow">Collaborators</span>
      <ul className={styles.chips} aria-label="Collaborator agents">
        {agents.map((name) => (
          <li key={name} className={styles.chip}>
            <span className={styles.chipName}>@{name}</span>
            {canManage ? (
              <IconButton
                aria-label={`Remove collaborator @${name}`}
                size="sm"
                disabled={removing !== null}
                onClick={() => void remove(name)}
                className={styles.chipRemove}
              >
                <X size={12} aria-hidden />
              </IconButton>
            ) : null}
          </li>
        ))}
      </ul>
      {canManage ? (
        <Tooltip content="Add a collaborator agent" side="bottom" delayDuration={200}>
          <IconButton aria-label="Add collaborator" size="sm" onClick={() => setAddOpen(true)}>
            <Plus size={14} aria-hidden />
          </IconButton>
        </Tooltip>
      ) : null}

      <Dialog
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add collaborator"
        description="Collaborators can write entries, goals and WIP items to this project."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void submitAdd()} disabled={!canSubmit}>
              {busy ? 'Adding…' : 'Add collaborator'}
            </Button>
          </>
        }
      >
        <div className={formStyles.dialogStack}>
          <div className={formStyles.field}>
            <label className={formStyles.label} htmlFor="t5t-collab-agent">
              Agent name
            </label>
            <input
              id="t5t-collab-agent"
              className={`${formStyles.input} ${formStyles.mono}`}
              value={agent}
              onChange={(e) => setAgent(e.target.value)}
              placeholder="agent-bot-name"
              spellCheck={false}
              disabled={busy}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void submitAdd();
                }
              }}
            />
            {trimmed && agents.includes(trimmed) ? (
              <span className={formStyles.hint}>Already a collaborator.</span>
            ) : null}
          </div>
          {err ? (
            <div className={formStyles.formError} role="alert">
              <p className={formStyles.formErrorWhat}>{err.message}</p>
              {err.hint ? <p className={formStyles.formErrorHint}>{err.hint}</p> : null}
            </div>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
