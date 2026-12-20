/* ============================================================
   Composer — message input: autosizing textarea, @agent hint
   chips, engine/model pickers (DropdownMenu), Enter to send /
   Shift+Enter for a newline. `/model …` commands pass through as
   content and are resolved by the send handler locally.
   ============================================================ */

import { ChevronDown, SendHorizonal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, DropdownMenu } from '../../ui';
import { parseMentionedAgents } from './chat-types';
import { COMMON_MODELS, DEFAULT_MODELS, ENGINE_OPTIONS, type ChatEngine } from './model-command';
import styles from './Composer.module.css';

/** Legacy cap for the autosizing textarea (~6 lines of body text). */
const TEXTAREA_MAX_PX = 200;

export interface ComposerSeed {
  text: string;
  nonce: number;
}

export interface ComposerProps {
  disabled: boolean;
  knownAgents: string[];
  engine: ChatEngine;
  /** '' = engine default */
  model: string;
  onEngineModelChange: (engine: ChatEngine, model: string) => void;
  onSend: (content: string, mentionedAgentRefs: string[]) => Promise<void>;
  /** Optional draft seed (empty-conversation opener suggestions). */
  seed?: ComposerSeed | null;
}

export function Composer({
  disabled,
  knownAgents,
  engine,
  model,
  onEngineModelChange,
  onSend,
  seed,
}: ComposerProps) {
  const [value, setValue] = useState('');
  const [sending, setSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const seedNonceRef = useRef(0);
  const mentions = useMemo(() => parseMentionedAgents(value, knownAgents), [value, knownAgents]);

  useEffect(() => {
    if (seed && seed.nonce !== seedNonceRef.current) {
      seedNonceRef.current = seed.nonce;
      setValue(seed.text);
      textareaRef.current?.focus();
    }
  }, [seed]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, TEXTAREA_MAX_PX)}px`;
  }, [value]);

  const submit = async () => {
    const content = value.trim();
    if (!content || disabled || sending) return;
    setSending(true);
    try {
      await onSend(content, mentions);
      setValue('');
    } finally {
      setSending(false);
    }
  };

  const engineLabel = ENGINE_OPTIONS.find((item) => item.value === engine)?.label ?? engine;
  const modelLabel = model || 'Engine default';

  return (
    <div className={styles.composer}>
      {knownAgents.length > 0 ? (
        <div className={styles.agentChips}>
          {knownAgents.map((ref) => (
            <button
              key={ref}
              type="button"
              className={styles.agentChip}
              onClick={() =>
                setValue((current) => `${current}${current.endsWith(' ') || !current ? '' : ' '}@${ref} `)
              }
            >
              @{ref}
            </button>
          ))}
        </div>
      ) : null}

      <textarea
        ref={textareaRef}
        className={styles.textarea}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        disabled={disabled || sending}
        placeholder={knownAgents.length ? `Message @${knownAgents[0]}…` : 'Message…'}
        aria-label="Message"
        rows={1}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            void submit();
          }
        }}
      />

      <div className={styles.bar}>
        <div className={styles.pickers}>
          <DropdownMenu
            trigger={
              <button type="button" className={styles.picker} disabled={disabled || sending} aria-label="Engine">
                {engineLabel} <ChevronDown size={12} aria-hidden />
              </button>
            }
            items={ENGINE_OPTIONS.map((item) => ({
              label: item.label,
              onSelect: () => onEngineModelChange(item.value, DEFAULT_MODELS[item.value]),
            }))}
          />
          <DropdownMenu
            trigger={
              <button type="button" className={styles.picker} disabled={disabled || sending} aria-label="Model">
                {modelLabel} <ChevronDown size={12} aria-hidden />
              </button>
            }
            items={[
              { label: 'Engine default', onSelect: () => onEngineModelChange(engine, DEFAULT_MODELS[engine]) },
              ...COMMON_MODELS[engine].map((item) => ({
                label: item,
                onSelect: () => onEngineModelChange(engine, item),
              })),
            ]}
          />
        </div>

        <span className={styles.hint}>
          Enter to send · Shift+Enter for a new line · /model to switch model
        </span>

        <Button
          variant="primary"
          size="sm"
          className={styles.send}
          disabled={disabled || sending || !value.trim()}
          onClick={() => void submit()}
        >
          <SendHorizonal size={14} aria-hidden /> {sending ? 'Sending…' : 'Send'}
        </Button>
      </div>
    </div>
  );
}
