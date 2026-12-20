/* ============================================================
   /skills/:name — skill detail (redesign §5.5).
   Thin route: fetch + async states; composition lives in
   components/skills/SkillDetailView.
   ============================================================ */

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { api, ApiError, type SkillRecord } from '../lib/api';
import { SkillDetailView } from '../components/skills/SkillDetailView';
import { AsyncState } from '../ui';
import styles from './skill-detail.module.css';

export function SkillDetail() {
  const { name = '' } = useParams();
  const [skill, setSkill] = useState<SkillRecord | null>(null);
  const [err, setErr] = useState<Error | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let live = true;
    setSkill(null);
    setErr(null);
    api
      .getSkill(name)
      .then((s) => {
        if (live) setSkill(s);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) return; // api.ts bounces to sign-in
        if (live) setErr(e instanceof Error ? e : new Error(String(e)));
      });
    return () => {
      live = false;
    };
  }, [name, reloadKey]);

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);

  return (
    <div className={styles.page}>
      <p className={styles.eyebrow}>
        Skill
      </p>
      <AsyncState loading={!skill && !err} error={err} onRetry={retry} data={skill ?? undefined}>
        {skill ? <SkillDetailView skill={skill} /> : null}
      </AsyncState>
    </div>
  );
}
