/* ============================================================
   RunCard — one agent run on the timeline: live streaming text,
   tool calls (collapsible), waiting_user answer form, Stop,
   output file cards. Status rides on a left bar + badge + label —
   never hue alone (§3.1).
   ============================================================ */

import { Square } from 'lucide-react';
import { useState } from 'react';
import type { ChatFile } from '../../lib/chat-api';
import { renderMarkdown } from '../../lib/render-markdown';
import { Badge, Button, cn } from '../../ui';
import {
  filesForRun,
  formatFileSize,
  liveRunText,
  liveRunTools,
  pendingRunQuestions,
  runIsActive,
  runStatusLabel,
  type LiveQuestion,
  type TimelineRun,
} from './chat-types';
import mdStyles from './markdown-body.module.css';
import styles from './RunCard.module.css';

export interface RunCardProps {
  run: TimelineRun;
  files: ChatFile[];
  /** Fetch historical events on first tools expand (lazy, kills the N+1). */
  onEnsureEvents: (runId: string) => void;
  onAnswer: (runId: string, toolUseId: string, answer: string) => Promise<void>;
  onCancel: (runId: string) => Promise<void>;
}

function statusTone(run: TimelineRun): 'info' | 'warning' | 'success' | 'error' | 'default' {
  if (run.status === 'waiting_user') return 'warning';
  if (run.status === 'completed') return 'success';
  if (run.status === 'failed' || run.status === 'canceled') return 'error';
  if (runIsActive(run)) return 'info';
  return 'default';
}

function QuestionCard({
  question,
  disabled,
  onAnswer,
}: {
  question: LiveQuestion;
  disabled: boolean;
  onAnswer: (answer: string) => void;
}) {
  const [custom, setCustom] = useState('');
  return (
    <div className={styles.question}>
      <span className={styles.questionHeader}>{question.header}</span>
      <p className={styles.questionText}>{question.question}</p>
      {question.options.length > 0 ? (
        <div className={styles.questionOptions}>
          {question.options.map((option) => (
            <button
              type="button"
              key={option.label}
              className={styles.questionOption}
              disabled={disabled}
              onClick={() => onAnswer(option.label)}
            >
              <strong>{option.label}</strong>
              {option.description ? <span>{option.description}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      <form
        className={styles.questionForm}
        onSubmit={(event) => {
          event.preventDefault();
          if (custom.trim()) onAnswer(custom.trim());
        }}
      >
        <input
          className={styles.questionInput}
          value={custom}
          disabled={disabled}
          onChange={(event) => setCustom(event.target.value)}
          placeholder="Type another answer"
          aria-label="Custom answer"
        />
        <Button variant="secondary" size="sm" type="submit" disabled={disabled || !custom.trim()}>
          Answer
        </Button>
      </form>
    </div>
  );
}

export function RunCard({ run, files, onEnsureEvents, onAnswer, onCancel }: RunCardProps) {
  const [busy, setBusy] = useState(false);
  const [controlError, setControlError] = useState<string | null>(null);
  const tools = liveRunTools(run);
  const questions = pendingRunQuestions(run);
  const text = liveRunText(run);
  const runFiles = filesForRun(files, run.id);
  const active = runIsActive(run);

  const control = async (action: () => Promise<void>) => {
    setBusy(true);
    setControlError(null);
    try {
      await action();
    } catch (error) {
      setControlError(
        `The action did not go through (${error instanceof Error ? error.message : 'unknown error'}). Nothing changed — try again.`,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.card} data-status={run.status} aria-label={`Run by ${run.targetAgentRef}`}>
      <header className={styles.head}>
        <strong className={styles.agent}>@{run.targetAgentRef}</strong>
        <Badge tone={statusTone(run)} dot>
          {runStatusLabel(run.status)}
        </Badge>
        {run.engine || run.model ? (
          <span className={cn(styles.engine, 'ds-mono')}>
            {[run.engine, run.model].filter(Boolean).join(' · ')}
          </span>
        ) : null}
        {active && !run.localOnly ? (
          <Button
            variant="ghost"
            size="sm"
            className={styles.stop}
            disabled={busy}
            onClick={() => void control(() => onCancel(run.id))}
          >
            <Square size={12} aria-hidden /> Stop
          </Button>
        ) : null}
      </header>

      {text && run.status !== 'completed' ? (
        <div
          className={cn(styles.stream, mdStyles.md)}
          // markdown sanitized upstream (renderMarkdown = marked + DOMPurify)
          dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }}
        />
      ) : null}

      {tools.length > 0 ? (
        <details
          className={styles.tools}
          open={tools.some((tool) => tool.status === 'running')}
          onToggle={(event) => {
            if ((event.target as HTMLDetailsElement).open && run.events.length === 0) {
              onEnsureEvents(run.id);
            }
          }}
        >
          <summary className={styles.toolsSummary}>
            {tools.some((tool) => tool.status === 'running')
              ? `Running ${tools.at(-1)?.name}`
              : `${tools.length} tool${tools.length === 1 ? '' : 's'} used`}
          </summary>
          <ul className={styles.toolsList}>
            {tools.map((tool, index) => (
              <li key={`${tool.name}-${index}`} className={styles.toolRow} data-status={tool.status}>
                <span className={styles.toolName}>{tool.name}</span>
                {tool.detail ? <span className={styles.toolDetail}>{tool.detail}</span> : null}
                <span className={styles.toolStatus}>{tool.status}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {questions.map((question) => (
        <QuestionCard
          key={`${question.toolUseId}:${question.question}`}
          question={question}
          disabled={busy}
          onAnswer={(answer) => void control(() => onAnswer(run.id, question.toolUseId, answer))}
        />
      ))}

      {runFiles.length > 0 ? (
        <ul className={styles.files}>
          {runFiles.map((file) => (
            <li key={file.id} className={styles.file}>
              <span className={styles.fileName}>{file.name}</span>
              <span className={cn(styles.fileMeta, 'ds-mono')}>
                {file.mimeType} · {formatFileSize(file.sizeBytes)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {controlError ? (
        <p className={styles.controlError} role="alert">
          {controlError}
        </p>
      ) : null}
    </section>
  );
}
