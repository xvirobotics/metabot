/* ============================================================
   SkillDetailView — /skills/:name (redesign §5.5).
   Header (name · version · author/owner · badges · sha), Install
   primary action, mono stats row, SKILL.md body, references.
   Presentational — the route owns fetching.
   ============================================================ */

import type { SkillRecord } from '../../lib/api';
import { formatAbsolute, formatRelative } from '../../lib/format';
import { renderMarkdown } from '../../lib/render-markdown';
import { Badge, type BadgeTone } from '../../ui';
import { InstallCommandButton } from './InstallCommandButton';
import { ReferencesSection } from './ReferencesSection';
import mdStyles from './markdown.module.css';
import styles from './SkillDetailView.module.css';

const VISIBILITY_TONE: Record<SkillRecord['visibility'], BadgeTone> = {
  published: 'success',
  shared: 'info',
  private: 'outline',
};

function Stat({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div className={styles.stat} title={title}>
      <dt className={styles.statLabel}>{label}</dt>
      <dd className={styles.statValue}>{value}</dd>
    </div>
  );
}

export function SkillDetailView({ skill }: { skill: SkillRecord }) {
  const owner = skill.ownerBotName || null;
  const shaShort = skill.contentHash ? skill.contentHash.slice(0, 12) : '—';

  return (
    <article className={styles.article}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>
            {skill.name} <span className={styles.version}>v{skill.version}</span>
          </h1>
          <div className={styles.headerAction}>
            <InstallCommandButton name={skill.name} />
          </div>
        </div>

        <div className={styles.badgeRow}>
          <Badge tone={VISIBILITY_TONE[skill.visibility]}>{skill.visibility}</Badge>
          {skill.userInvocable ? <Badge tone="info">user invocable</Badge> : null}
          {skill.tags.map((t) => (
            <Badge key={t} tone="outline">
              #{t}
            </Badge>
          ))}
        </div>

        <p className={styles.byline}>
          {skill.author ? `by ${skill.author}` : 'author unknown'}
          {owner ? (
            <>
              {' · '}owner bot <span className="ds-mono">{owner}</span>
            </>
          ) : null}
        </p>

        {skill.description ? <p className={styles.lead}>{skill.description}</p> : null}

        {/* TODO(api): SkillRecord exposes usageCount/lastUsedAt but no
            clickCount — the design's clickCount stat stays hidden until the
            server ships the field. */}
        <dl className={styles.stats}>
          <Stat
            label="Uses"
            value={skill.usageCount !== undefined ? String(skill.usageCount) : '—'}
          />
          <Stat
            label="Last used"
            value={skill.lastUsedAt ? formatRelative(skill.lastUsedAt) : '—'}
            title={skill.lastUsedAt ? formatAbsolute(skill.lastUsedAt) : undefined}
          />
          <Stat label="Content sha" value={shaShort} title={skill.contentHash || undefined} />
          <Stat
            label="Published"
            value={formatAbsolute(skill.publishedAt)}
          />
          <Stat
            label="Updated"
            value={formatAbsolute(skill.updatedAt)}
          />
        </dl>
      </header>

      <section
        aria-label="SKILL.md"
        className={mdStyles.md}
        dangerouslySetInnerHTML={{ __html: renderMarkdown(skill.skillMd || '') }}
      />

      {skill.hasReferences ? <ReferencesSection name={skill.name} version={skill.version} /> : null}
    </article>
  );
}
