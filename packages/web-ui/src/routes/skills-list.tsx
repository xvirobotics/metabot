/* ============================================================
   /skills — skills registry list (redesign §5.5).
   Thin route: fetch + async states; the table lives in
   components/skills/SkillsTable.
   ============================================================ */

import { useCallback, useEffect, useState } from 'react';
import { Puzzle } from 'lucide-react';
import { api, ApiError, type SkillSummary } from '../lib/api';
import { SkillsTable } from '../components/skills/SkillsTable';
import { SKILL_PUBLISH_COMMAND_HINT } from '../components/skills/skill-utils';
import { AsyncState, Button, EmptyState, useToast } from '../ui';
import styles from './skills-list.module.css';

function SkillsEmpty() {
  const { toast } = useToast();
  const copyPublish = async () => {
    try {
      await navigator.clipboard.writeText(SKILL_PUBLISH_COMMAND_HINT);
      toast({ title: 'Publish command copied — run it from your skill directory.', variant: 'success' });
    } catch {
      toast({ title: 'Copy failed — type the command manually in a terminal.', variant: 'error' });
    }
  };
  return (
    <EmptyState
      icon={<Puzzle size={24} aria-hidden />}
      title="No skills published yet"
      description="Skills are reusable instruction bundles. Publish one from your project and it appears here for everyone to install."
      action={<Button onClick={copyPublish}>Copy publish command</Button>}
    />
  );
}

export function SkillsList() {
  const [skills, setSkills] = useState<SkillSummary[] | null>(null);
  const [err, setErr] = useState<Error | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let live = true;
    api
      .listSkills()
      .then(({ skills }) => {
        if (live) setSkills(skills);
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
    setSkills(null);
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
          <h1 className={styles.title}>Skills</h1>
          {skills ? <span className={styles.count}>{skills.length}</span> : null}
        </div>
        <p className={styles.lead}>
          Reusable instruction bundles published to this hub. Open a skill for its SKILL.md,
          references and one-click install.
        </p>
      </header>

      <AsyncState
        loading={!skills && !err}
        error={err}
        onRetry={retry}
        empty={skills !== null && skills.length === 0 ? <SkillsEmpty /> : false}
        data={skills ?? undefined}
      >
        {skills && skills.length > 0 ? <SkillsTable skills={skills} /> : null}
      </AsyncState>
    </div>
  );
}
