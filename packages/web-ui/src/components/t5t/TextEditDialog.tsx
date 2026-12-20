import { useState, type ReactNode } from 'react';
import { ApiError } from '../../lib/api';
import { t5tError } from '../../lib/t5t-api';
import { Button, Dialog } from '../../ui';
import formStyles from './forms.module.css';

export interface TextEditDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Full-chain naming: the button, this title and the success toast share
      the same verb (§2.2.6). */
  title: string;
  description?: ReactNode;
  /** Field label above the textarea. */
  label: string;
  /** Prefilled value (edit) or empty (create). */
  initial?: string;
  placeholder?: string;
  /** Submit button label; defaults to "Save". */
  submitLabel?: string;
  /** Receives the trimmed text; throw to keep the dialog open and show the
      error inline. */
  onSubmit: (text: string) => Promise<void>;
}

/** Generic single-text-field edit dialog (goal / bottleneck / evaluator
    description). Local validation + inline what/why/how errors. */
export function TextEditDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  initial = '',
  placeholder,
  submitLabel = 'Save',
  onSubmit,
}: TextEditDialogProps) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; hint?: string } | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  // Reset the draft every time the dialog is (re)opened — mirrors the
  // current server value, so reopening never resurrects a stale edit.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setText(initial);
      setErr(null);
    }
  }

  const trimmed = text.trim();
  const canSubmit = trimmed.length > 0 && trimmed !== initial.trim() && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setErr(null);
    try {
      await onSubmit(trimmed);
      onOpenChange(false);
    } catch (e) {
      const copy = e instanceof ApiError ? t5tError(e, title) : { message: `${title} failed.` };
      setErr(copy);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!canSubmit}>
            {busy ? 'Saving…' : submitLabel}
          </Button>
        </>
      }
    >
      <div className={formStyles.dialogStack}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-text-edit">
            {label}
          </label>
          <textarea
            id="t5t-text-edit"
            className={formStyles.textarea}
            value={text}
            placeholder={placeholder}
            rows={4}
            spellCheck={false}
            disabled={busy}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void submit();
              }
            }}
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
