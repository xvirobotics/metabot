import { useState } from 'react';
import { ApiError, type WipStatus } from '../../lib/api';
import { t5tError } from '../../lib/t5t-api';
import { Button, Dialog } from '../../ui';
import formStyles from './forms.module.css';

export interface WipDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Evaluator column the item lands in (locked at creation, per contract). */
  evaluatorId: string;
  /** Throw to keep the dialog open and show the error inline. */
  onSubmit: (input: { title: string; status: WipStatus }) => Promise<void>;
}

/** Add a WIP item to an evaluator column (§D `POST …/wip`). */
export function WipDialog({ open, onOpenChange, evaluatorId, onSubmit }: WipDialogProps) {
  const [title, setTitle] = useState('');
  const [status, setStatus] = useState<WipStatus>('queued');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; hint?: string } | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTitle('');
      setStatus('queued');
      setErr(null);
    }
  }

  const canSubmit = title.trim().length > 0 && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setErr(null);
    try {
      await onSubmit({ title: title.trim(), status });
      onOpenChange(false);
    } catch (e) {
      const copy = e instanceof ApiError ? t5tError(e, 'Add WIP item') : { message: 'Add WIP item failed.' };
      setErr(copy);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add WIP item"
      description={
        <>
          Lands in the <span className={formStyles.mono}>{evaluatorId}</span> column. The column is
          fixed at creation — transitions move status only.
        </>
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!canSubmit}>
            {busy ? 'Adding…' : 'Add WIP item'}
          </Button>
        </>
      }
    >
      <div className={formStyles.dialogStack}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-wip-title">
            Title
          </label>
          <input
            id="t5t-wip-title"
            className={formStyles.input}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="What needs doing?"
            spellCheck={false}
            disabled={busy}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void submit();
              }
            }}
          />
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-wip-status">
            Status
          </label>
          <select
            id="t5t-wip-status"
            className={formStyles.select}
            value={status}
            onChange={(e) => setStatus(e.target.value as WipStatus)}
            disabled={busy}
          >
            <option value="queued">queued</option>
            <option value="doing">doing</option>
            <option value="done">done</option>
          </select>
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
