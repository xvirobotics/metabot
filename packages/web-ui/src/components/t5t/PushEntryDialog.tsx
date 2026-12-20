import { useState } from 'react';
import { ApiError } from '../../lib/api';
import { t5tApi, t5tError, type PushEntryInput } from '../../lib/t5t-api';
import { Button, Dialog } from '../../ui';
import formStyles from './forms.module.css';

export interface PushEntryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Project slugs offered in the picker. */
  projects: string[];
  /** When set the picker is locked to this project (project page). */
  fixedProject?: string;
  /** Called after a successful push so the parent can refresh. */
  onPushed: (project: string) => void;
}

/**
 * Push a T5T entry from the browser (§D `POST /api/t5t/web/push`). One item
 * per textarea line; blank lines are dropped. Pushing to an unknown slug
 * auto-creates the project with the caller as leader (contract behavior).
 */
export function PushEntryDialog({ open, onOpenChange, projects, fixedProject, onPushed }: PushEntryDialogProps) {
  const [project, setProject] = useState(fixedProject ?? '');
  const [text, setText] = useState('');
  const [retracts, setRetracts] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; hint?: string } | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setProject(fixedProject ?? '');
      setText('');
      setRetracts('');
      setErr(null);
    }
  }

  const items = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const slug = project.trim();
  const canSubmit = slug.length > 0 && items.length > 0 && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setErr(null);
    const input: PushEntryInput = {
      project: slug,
      items,
      ...(retracts.trim() ? { retracts: retracts.trim() } : {}),
    };
    try {
      await t5tApi.pushEntry(input);
      onOpenChange(false);
      onPushed(slug);
    } catch (e) {
      const copy = e instanceof ApiError ? t5tError(e, 'Push entry') : { message: 'Push entry failed.' };
      setErr(copy);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Push entry"
      description="Append today's T5T entry. One item per line. Pushing to a new slug creates the project with you as owner."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!canSubmit}>
            {busy ? 'Pushing…' : 'Push entry'}
          </Button>
        </>
      }
    >
      <div className={formStyles.dialogStack}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-push-project">
            Project
          </label>
          {fixedProject ? (
            <input
              id="t5t-push-project"
              className={`${formStyles.input} ${formStyles.mono}`}
              value={slug}
              disabled
              readOnly
            />
          ) : (
            <input
              id="t5t-push-project"
              className={`${formStyles.input} ${formStyles.mono}`}
              value={project}
              onChange={(e) => setProject(e.target.value)}
              placeholder="project-slug"
              spellCheck={false}
              list="t5t-push-project-list"
              disabled={busy}
            />
          )}
          {!fixedProject && projects.length > 0 ? (
            <datalist id="t5t-push-project-list">
              {projects.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          ) : null}
        </div>

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-push-items">
            Items
          </label>
          <textarea
            id="t5t-push-items"
            className={formStyles.textarea}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'Shipped the evaluator panel\nReviewed the anomaly zone'}
            rows={5}
            spellCheck={false}
            disabled={busy}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <span className={formStyles.hint}>
            {items.length > 0 ? `${items.length} item${items.length === 1 ? '' : 's'} to push` : 'One item per line.'}
          </span>
        </div>

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-push-retracts">
            Retracts entry id <span className={formStyles.hint}>(optional)</span>
          </label>
          <input
            id="t5t-push-retracts"
            className={`${formStyles.input} ${formStyles.mono}`}
            value={retracts}
            onChange={(e) => setRetracts(e.target.value)}
            placeholder="entry id this push supersedes"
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
