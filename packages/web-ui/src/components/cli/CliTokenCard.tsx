/* ============================================================
   CliTokenCard — self-service CLI token card (redesign §5.7).
   Self-contained and route-agnostic: the /cli route renders it
   directly, and Settings (M5) mounts the same card — no router,
   no props required, all state inside.
   ============================================================ */

import { useState } from 'react';
import { Check, Copy, TriangleAlert } from 'lucide-react';
import { api, ApiError, type IssueTokenResponse } from '../../lib/api';
import { Button, useToast } from '../../ui';
import styles from './CliTokenCard.module.css';

// Bare-root host the CLI hits — dedicated front-door domain. Matches the
// CLI's METABOT_CORE_URL default in `@xvirobotics/cli-core`; the shared
// multi-tenant metabot.xvirobotics.com is a different host. Old configs
// against `…/core` keep working.
export const CLI_ROOT_URL = typeof window !== 'undefined' && window.location.origin ? window.location.origin : 'http://localhost:9200';

export interface CliTokenCardProps {
  /** Injectable for tests; defaults to the real API. */
  issueToken?: () => Promise<IssueTokenResponse>;
  cliRootUrl?: string;
}

function CopyButton({ text, label, toastTitle }: { text: string; label: string; toastTitle: string }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast({ title: toastTitle, variant: 'success' });
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      toast({ title: 'Copy failed — select the text and copy it manually.', variant: 'error' });
    }
  };

  return (
    <Button variant="secondary" size="sm" onClick={copy} aria-label={label}>
      {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}

export function CliTokenCard({ issueToken = api.issueWebToken, cliRootUrl = CLI_ROOT_URL }: CliTokenCardProps) {
  const { toast } = useToast();
  const [issued, setIssued] = useState<IssueTokenResponse | null>(null);
  const [err, setErr] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);

  const generate = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await issueToken();
      setIssued(res);
      toast({ title: 'Token generated. Existing tokens remain active.', variant: 'success' });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return; // api.ts bounces to sign-in
      setErr(e instanceof Error ? e : new Error(String(e)));
    } finally {
      setBusy(false);
    }
  };

  const envBlock = issued ? `METABOT_CORE_URL=${cliRootUrl}\nMETABOT_CORE_TOKEN=${issued.token}` : '';
  const installCmd = issued ? `curl -fsSL ${cliRootUrl}/cli/install.sh | METABOT_CORE_TOKEN=${issued.token} bash` : '';

  return (
    <div className={styles.card}>
      <div className={styles.head}>
        <div className={styles.headText}>
          <h2 className={styles.title}>CLI token</h2>
          <p className={styles.lead}>
            Personal tokens for the <code>metabot</code> CLI. Paste a token into your
            project&apos;s <code>.env</code> and the CLI is ready. Issuing another token does not revoke your existing
            tokens; revoke each token independently when needed.
          </p>
        </div>
        <Button onClick={generate} variant={issued ? 'secondary' : 'primary'} disabled={busy}>
          {busy ? 'Generating…' : issued ? 'Issue another token' : 'Generate token'}
        </Button>
      </div>

      {err ? (
        <div className={styles.error} role="alert">
          <p className={styles.errorWhat}>{err.message}</p>
          <p className={styles.errorText}>The token could not be issued, so nothing changed.</p>
          <p className={styles.errorText}>Check your connection, then try again.</p>
          <Button variant="secondary" size="sm" onClick={generate} disabled={busy}>
            Retry
          </Button>
        </div>
      ) : null}

      {issued ? (
        <div className={styles.result}>
          <div className={styles.onceBanner} role="note">
            <TriangleAlert size={16} aria-hidden className={styles.onceIcon} />
            <p>Keep this token private. You can reveal it again from CLI Access.</p>
          </div>

          <div className={styles.block}>
            <div className={styles.blockHead}>
              <span className="ds-eyebrow">.env</span>
              <CopyButton text={envBlock} label="Copy .env block" toastTitle=".env block copied." />
            </div>
            <pre className={styles.pre}>{envBlock}</pre>
          </div>

          <div className={styles.block}>
            <div className={styles.blockHead}>
              <span className="ds-eyebrow">One-liner install (CLI only)</span>
              <CopyButton text={installCmd} label="Copy install one-liner" toastTitle="Install command copied." />
            </div>
            <pre className={styles.pre}>{installCmd}</pre>
            <p className={styles.note}>
              Local / self-hosted endpoint · the token lands in your shell history · requires node ≥ 22.19.
            </p>
          </div>

          <dl className={styles.meta}>
            <div className={styles.metaItem}>
              <dt className={styles.metaKey}>Identity</dt>
              <dd className={styles.metaValue}>{issued.botName}</dd>
            </div>
            <div className={styles.metaItem}>
              <dt className={styles.metaKey}>Credential</dt>
              <dd className={styles.metaValue}>
                <code>{issued.credentialId}</code>
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
    </div>
  );
}
