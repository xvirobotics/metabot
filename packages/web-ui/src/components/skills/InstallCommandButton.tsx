/* ============================================================
   InstallCommandButton — one-click install for a skill (§5.5):
   copies the real CLI command (`metabot skills install <name>`)
   to the clipboard and confirms via toast. The command text stays
   visible next to the button so the action is never opaque.
   ============================================================ */

import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import { Button, useToast } from '../../ui';
import { SKILL_INSTALL_COMMAND } from './skill-utils';
import styles from './InstallCommandButton.module.css';

export function InstallCommandButton({ name }: { name: string }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);
  const command = SKILL_INSTALL_COMMAND(name);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      toast({ title: 'Install command copied — paste it into a terminal.', variant: 'success' });
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      toast({
        title: 'Copy failed — select the command text and copy it manually.',
        variant: 'error',
      });
    }
  };

  return (
    <span className={styles.wrap}>
      <Button onClick={copy} aria-label={`Copy install command for ${name}`}>
        {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        Install
      </Button>
      <code className={styles.command}>{command}</code>
    </span>
  );
}
