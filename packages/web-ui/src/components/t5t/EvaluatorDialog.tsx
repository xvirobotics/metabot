import { useState } from 'react';
import { ApiError } from '../../lib/api';
import { t5tError } from '../../lib/t5t-api';
import { Button, Dialog } from '../../ui';
import formStyles from './forms.module.css';

export interface EvaluatorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingIds: string[];
  /** Throw to keep the dialog open and show the error inline. */
  onSubmit: (input: { evaluatorId: string; description: string }) => Promise<void>;
}

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;

/** Add an evaluator (kill-criteria check) to a project. New evaluators
    require a description (contract §D). */
export function EvaluatorDialog({ open, onOpenChange, existingIds, onSubmit }: EvaluatorDialogProps) {
  const [evaluatorId, setEvaluatorId] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; hint?: string } | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setEvaluatorId('');
      setDescription('');
      setErr(null);
    }
  }

  const id = evaluatorId.trim().toLowerCase();
  const idValid = ID_RE.test(id);
  const idTaken = existingIds.some((e) => e.toLowerCase() === id);
  const canSubmit = idValid && !idTaken && description.trim().length > 0 && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setErr(null);
    try {
      await onSubmit({ evaluatorId: id, description: description.trim() });
      onOpenChange(false);
    } catch (e) {
      const copy = e instanceof ApiError ? t5tError(e, 'Add evaluator') : { message: 'Add evaluator failed.' };
      setErr(copy);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add evaluator"
      description="An evaluator is one kill-criteria check; WIP items live in its column on the board."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!canSubmit}>
            {busy ? 'Adding…' : 'Add evaluator'}
          </Button>
        </>
      }
    >
      <div className={formStyles.dialogStack}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-eval-id">
            Evaluator id
          </label>
          <input
            id="t5t-eval-id"
            className={`${formStyles.input} ${formStyles.mono}`}
            value={evaluatorId}
            onChange={(e) => setEvaluatorId(e.target.value)}
            placeholder="kebab-case-id"
            spellCheck={false}
            disabled={busy}
          />
          {evaluatorId && !idValid ? (
            <span className={formStyles.hint}>Lowercase letters, digits and dashes only.</span>
          ) : null}
          {idValid && idTaken ? <span className={formStyles.hint}>This id already exists.</span> : null}
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-eval-desc">
            Description
          </label>
          <textarea
            id="t5t-eval-desc"
            className={formStyles.textarea}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What must be true for this project to pass?"
            rows={3}
            spellCheck={false}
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
