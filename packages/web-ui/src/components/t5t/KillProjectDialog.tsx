import { useState } from 'react';
import { api, ApiError } from '../../lib/api';
import { t5tError } from '../../lib/t5t-api';
import { Button, Dialog } from '../../ui';
import formStyles from './forms.module.css';

export interface KillProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  name?: string | null;
  killCriteria?: string | null;
  onKilled: () => void;
}

/**
 * Kill flow (redesign §5.4): component Dialog replaces window.confirm/alert,
 * shows the kill criteria for review, and requires typing the project slug so
 * a project cannot be killed by accident. History stays append-only — kill
 * only flips status; nothing is deleted.
 */
export function KillProjectDialog({ open, onOpenChange, slug, name, killCriteria, onKilled }: KillProjectDialogProps) {
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; hint?: string } | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setConfirmText('');
      setErr(null);
    }
  }

  const confirmed = confirmText.trim() === slug;
  const canSubmit = confirmed && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setErr(null);
    try {
      await api.killT5tProject(slug);
      onOpenChange(false);
      onKilled();
    } catch (e) {
      const copy = e instanceof ApiError ? t5tError(e, 'Kill project') : { message: 'Kill project failed.' };
      setErr(copy);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Kill project?"
      description={
        <>
          <span className={formStyles.mono}>{name || slug}</span> will be marked{' '}
          <strong>killed</strong>. Entries, docs and history are preserved (append-only) — the project
          can be reopened later.
        </>
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={!canSubmit}>
            {busy ? 'Killing…' : 'Kill project'}
          </Button>
        </>
      }
    >
      <div className={formStyles.dialogStack}>
        <div className={formStyles.field}>
          <span className={formStyles.label}>Kill criteria review</span>
          {killCriteria ? (
            <p className={formStyles.hint}>{killCriteria}</p>
          ) : (
            <p className={formStyles.hint}>No kill criteria recorded for this project.</p>
          )}
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-kill-confirm">
            Type <span className={formStyles.mono}>{slug}</span> to confirm
          </label>
          <input
            id="t5t-kill-confirm"
            className={`${formStyles.input} ${formStyles.mono}`}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={slug}
            spellCheck={false}
            autoComplete="off"
            disabled={busy}
          />
        </div>
        {err ? (
          <div className={formStyles.formError} role="alert">
            <p className={formStyles.formErrorWhat}>{err.message}</p>
            {err.hint ? <p className={formStyles.formErrorHint}>{err.hint}</p> : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
