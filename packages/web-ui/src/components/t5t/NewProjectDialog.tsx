import { useState } from 'react';
import { ApiError, type ProjectSummary } from '../../lib/api';
import { t5tApi, t5tError } from '../../lib/t5t-api';
import { Button, Dialog } from '../../ui';
import formStyles from './forms.module.css';

export interface NewProjectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Existing projects, used for the parent picker and slug validation. */
  projects: ProjectSummary[];
  onCreated: (slug: string) => void;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

/** Create a project via `POST /api/t5t/projects` — the caller becomes the
    leader server-side. Parent is optional (root when omitted). */
export function NewProjectDialog({ open, onOpenChange, projects, onCreated }: NewProjectDialogProps) {
  const [slug, setSlug] = useState('');
  const [name, setName] = useState('');
  const [parentSlug, setParentSlug] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; hint?: string } | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setSlug('');
      setName('');
      setParentSlug('');
      setErr(null);
    }
  }

  const trimmedSlug = slug.trim().toLowerCase();
  const slugValid = SLUG_RE.test(trimmedSlug);
  const slugTaken = projects.some((p) => p.slug.toLowerCase() === trimmedSlug);
  const portfolio = projects.some(p => p.slug === 'humanoid-foundation');
  const canSubmit = slugValid && !slugTaken && !busy && (!portfolio || !!parentSlug);

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setErr(null);
    try {
      await t5tApi.createProject({
        slug: trimmedSlug,
        name: name.trim() || undefined,
        parentSlug: parentSlug || null,
      });
      onOpenChange(false);
      onCreated(trimmedSlug);
    } catch (e) {
      const copy = e instanceof ApiError ? t5tError(e, 'Create project') : { message: 'Create project failed.' };
      setErr(copy);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New project"
      description="You become the project owner. The slug is the permanent id used in links and entries."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!canSubmit}>
            {busy ? 'Creating…' : 'Create project'}
          </Button>
        </>
      }
    >
      <div className={formStyles.dialogStack}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-new-slug">
            Slug
          </label>
          <input
            id="t5t-new-slug"
            className={`${formStyles.input} ${formStyles.mono}`}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="kebab-case-slug"
            spellCheck={false}
            disabled={busy}
          />
          {trimmedSlug && !slugValid ? (
            <span className={formStyles.hint}>Lowercase letters, digits and dashes only.</span>
          ) : null}
          {slugValid && slugTaken ? (
            <span className={formStyles.hint}>This slug is already taken.</span>
          ) : null}
        </div>

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-new-name">
            Name <span className={formStyles.hint}>(optional)</span>
          </label>
          <input
            id="t5t-new-name"
            className={formStyles.input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Human-readable project name"
            disabled={busy}
          />
        </div>

        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-new-parent">
            Parent project <span className={formStyles.hint}>{portfolio ? '(required)' : '(optional)'}</span>
          </label>
          <select
            id="t5t-new-parent"
            className={formStyles.select}
            value={parentSlug}
            onChange={(e) => setParentSlug(e.target.value)}
            disabled={busy}
          >
            <option value="">{portfolio ? 'Choose a core project or subproject' : 'No parent (root)'}</option>
            {projects
              .filter((p) => p.status !== 'killed' && p.status !== 'archived' && (!portfolio || p.slug !== 'humanoid-foundation'))
              .map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name || p.slug}
                </option>
              ))}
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
