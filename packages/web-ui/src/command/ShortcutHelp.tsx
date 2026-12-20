import { Dialog, Kbd, cn } from '../ui';
import { useShortcuts } from '../lib/shortcuts';
import styles from './ShortcutHelp.module.css';

/* ============================================================
   ShortcutHelp — the `?` dialog. Renders the live shortcut registry
   (lib/shortcuts) grouped, so the help can never drift from what the
   keyboard actually does (§4.1).
   ============================================================ */

export function ShortcutHelp({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const groups = useShortcuts();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Keyboard shortcuts"
      description="Every shortcut works globally unless a field has focus — the ⌘K palette opens from anywhere."
    >
      <div className={styles.groups}>
        {groups.map(({ group, items }) => (
          <section key={group} className={styles.group}>
            <h3 className={cn(styles.groupTitle, 'ds-eyebrow')}>{group}</h3>
            <ul className={styles.list}>
              {items.map((item) => (
                <li key={`${group}:${item.keys}`} className={styles.row}>
                  <span className={styles.description}>{item.description}</span>
                  <span className={styles.keys}>
                    {item.keys.split(' ').map((key, i) => (
                      <Kbd key={i}>{key}</Kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  );
}
