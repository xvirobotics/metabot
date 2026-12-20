/* ============================================================
   /agents — bot registry, grouped by owner (redesign §5.6).
   Thin route: fetch + async states; the view lives in
   components/agents/AgentsView. Read-only — registration and
   visibility stay CLI-only until v2.
   ============================================================ */

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, type AgentSummary } from '../lib/api';
import { AgentsView } from '../components/agents/AgentsView';
import { AsyncState } from '../ui';
import styles from './agents.module.css';

export function AgentsList() {
  const [agents, setAgents] = useState<AgentSummary[] | null>(null);
  const [err, setErr] = useState<Error | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .listAgents()
      .then(({ agents }) => {
        if (live) setAgents(agents);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return; // api.ts bounces to sign-in
        if (live) setErr(e instanceof Error ? e : new Error(String(e)));
      });
    return () => {
      live = false;
    };
  }, [reloadKey]);

  const retry = useCallback(() => {
    setAgents(null);
    setErr(null);
    setReloadKey((k) => k + 1);
  }, []);

  return (
    <div className={styles.page}>
      <header className={styles.head}>
        <p className={styles.eyebrow}>
          Registry
        </p>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>Agents</h1>
          {agents ? <span className={styles.count}>{agents.length}</span> : null}
        </div>
        <p className={styles.lead}>
          Every bot registered on the agent bus. Pick an owner to see their agents, then jump into
          a chat or copy a mention reference.
        </p>
      </header>

      <AsyncState loading={!agents && !err} error={err} onRetry={retry} data={agents ?? undefined}>
        {agents ? <AgentsView agents={agents} /> : null}
      </AsyncState>
    </div>
  );
}
