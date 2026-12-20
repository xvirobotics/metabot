import { FilePlus2, FileText } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { api, ApiError, type DocumentSummary, type WhoamiResponse } from '../../lib/api';
import { isHtmlContentType } from '../../lib/format';
import { AsyncState, Badge, Button, Dialog, EmptyState, Spinner, useToast } from '../../ui';
import formStyles from './forms.module.css';
import styles from './RelatedDocs.module.css';

interface Props {
  slug: string;
}

// A document "belongs" to a T5T project <slug> when either signal is present:
//   - it carries the tag `t5t:<slug>`  (primary — works regardless of path,
//     lets multiple people hang docs off one project), OR
//   - its path lives under any user's project folder `/users/<email>/t5t/<slug>/`.
// The server applies both signals before LIMIT; this exact client-side check is
// retained as a defense against incompatible older servers.
export function matchesProject(doc: Pick<DocumentSummary, 'tags' | 'path'>, slug: string): boolean {
  const tag = `t5t:${slug}`;
  if (doc.tags?.some((t) => t.toLowerCase() === tag.toLowerCase())) return true;
  // /users/<anything>/t5t/<slug>/...
  const re = new RegExp(`^/users/[^/]+/t5t/${escapeRe(slug)}/`, 'i');
  return re.test(doc.path);
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Slugify a title for the path segment. CJK / punctuation collapse to empty, so
// fall back to a deterministic-enough `doc-<base36 len>` token from the title.
function titleSlug(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (base) return base;
  // No ASCII survived (e.g. pure-CJK title): derive a stable-ish suffix from
  // the title's code points so two different titles rarely collide.
  let acc = 0;
  for (const ch of title) acc = (acc * 31 + ch.charCodeAt(0)) >>> 0;
  return `doc-${acc.toString(36)}`;
}

function NewDocDialog({
  open,
  onOpenChange,
  slug,
  me,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  me: WhoamiResponse | null;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; hint?: string } | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setTitle('');
      setContent('');
      setErr(null);
    }
  }

  const canSubmit = title.trim().length > 0 && Boolean(me) && !busy;

  const submit = async () => {
    const t = title.trim();
    if (!t || !me) return;
    setBusy(true);
    setErr(null);
    try {
      await api.createDocument({
        title: t,
        content,
        path: `/users/${me.botName}/t5t/${slug}/${titleSlug(t)}`,
        content_type: 'text/markdown',
        tags: [`t5t:${slug}`],
        shared: true,
      });
      onOpenChange(false);
      onCreated();
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        setErr({
          message: `You can only write under /users/${me.botName}/….`,
          hint: 'The server rejected this path. Nothing was created — check the namespace and retry.',
        });
      } else if (e instanceof ApiError) {
        setErr({ message: `Create document failed — ${e.status} ${e.code}.`, hint: 'Nothing was created.' });
      } else {
        setErr({ message: 'Create document failed — the request could not reach the server.' });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New document"
      description={
        me ? (
          <>
            Written to <span className={formStyles.mono}>/users/{me.botName}/t5t/{slug}/</span> and
            tagged <span className={formStyles.mono}>t5t:{slug}</span>, so it shows up here.
          </>
        ) : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!canSubmit}>
            {busy ? 'Creating…' : 'Create document'}
          </Button>
        </>
      }
    >
      <div className={formStyles.dialogStack}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-doc-title">
            Title
          </label>
          <input
            id="t5t-doc-title"
            className={formStyles.input}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Document title"
            disabled={busy}
          />
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="t5t-doc-content">
            Content <span className={formStyles.hint}>(Markdown)</span>
          </label>
          <textarea
            id="t5t-doc-content"
            className={`${formStyles.textarea} ${formStyles.mono}`}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="## Plan&#10;…"
            rows={6}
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

/** Documents related to this project (tag `t5t:<slug>` or the per-user t5t
    folder), with in-browser document creation. */
export function RelatedDocs({ slug }: Props) {
  const { toast } = useToast();
  const [docs, setDocs] = useState<DocumentSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [me, setMe] = useState<WhoamiResponse | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    setDocs(null);
    setErr(null);
    setHasMore(false);
    setNextOffset(0);
    const limit = 100;
    api
      // The project filter is an exact tag-or-path SQL lookup, so historical
      // path-only documents remain visible without scanning every document.
      .listProjectDocuments(slug, limit)
      .then(({ documents }) => {
        if (!alive) return;
        setDocs(documents);
        setNextOffset(documents.length);
        setHasMore(documents.length === limit);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return;
        if (alive) setErr(e instanceof Error ? e.message : 'failed');
      });
    api
      .whoami()
      .then((w) => {
        if (alive) setMe(w);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [slug, reloadKey]);

  const related = useMemo(() => (docs ? docs.filter((d) => matchesProject(d, slug)) : []), [docs, slug]);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    setErr(null);
    const offset = nextOffset;
    try {
      const { documents } = await api.listProjectDocuments(slug, 100, offset);
      setDocs((current) => {
        const byId = new Map((current ?? []).map((doc) => [doc.id, doc]));
        for (const doc of documents) byId.set(doc.id, doc);
        return [...byId.values()];
      });
      setNextOffset(offset + documents.length);
      setHasMore(documents.length === 100);
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) {
        setErr(e instanceof Error ? e.message : 'failed');
      }
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadingMore, nextOffset, slug]);

  const onCreated = useCallback(() => {
    setReloadKey((k) => k + 1);
    toast({ title: 'Document created', variant: 'success' });
  }, [toast]);

  return (
    <section className={styles.panel} aria-label="Related docs">
      <div className={styles.head}>
        <span className="ds-eyebrow">Related docs</span>
        <Badge tone="default">{related.length}</Badge>
        <Button variant="ghost" size="sm" className={styles.newBtn} onClick={() => setCreateOpen(true)}>
          <FilePlus2 size={14} aria-hidden /> New doc
        </Button>
      </div>

      <AsyncState loading={!docs && !err} error={err} onRetry={() => setReloadKey((k) => k + 1)}>
        {related.length === 0 ? (
          <EmptyState
            icon={<FileText size={20} aria-hidden />}
            title="No related docs"
            description={`Docs tagged t5t:${slug} or filed under a per-user t5t folder show up here.`}
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <FilePlus2 size={14} aria-hidden /> New document
              </Button>
            }
          />
        ) : (
          <>
            <ul className={styles.list}>
              {related.map((d) => (
                <li key={d.id}>
                  <Link to={`/memory${d.path}`} className={styles.doc}>
                    <span className={styles.kind} data-html={isHtmlContentType(d.content_type) ? '' : undefined}>
                      {isHtmlContentType(d.content_type) ? 'HTML' : 'MD'}
                    </span>
                    <span className={styles.title}>{d.title || d.path.split('/').pop()}</span>
                    <span className={`${styles.path} ds-mono`}>{d.path}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {hasMore ? (
              <Button variant="ghost" size="sm" onClick={() => void loadMore()} disabled={loadingMore}>
                {loadingMore ? (
                  <>
                    <Spinner size="sm" label="Loading more documents" /> Loading…
                  </>
                ) : (
                  `Load more · ${related.length} shown`
                )}
              </Button>
            ) : null}
          </>
        )}
      </AsyncState>

      <NewDocDialog open={createOpen} onOpenChange={setCreateOpen} slug={slug} me={me} onCreated={onCreated} />
    </section>
  );
}
