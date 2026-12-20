import * as MenuPrimitive from '@radix-ui/react-dropdown-menu';
import type { ReactElement, ReactNode } from 'react';
import { Kbd } from './Kbd';
import styles from './DropdownMenu.module.css';

export interface DropdownMenuItem {
  label: ReactNode;
  /** Optional shortcut hint rendered as <kbd> on the right — write shortcuts
      on the UI (§2.2.3), don't hide them in docs. */
  shortcut?: string;
  icon?: ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}

export interface DropdownMenuProps {
  trigger: ReactElement;
  items: DropdownMenuItem[];
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'right' | 'bottom' | 'left';
}

/**
 * Radix DropdownMenu with an items API: portal-mounted, full keyboard
 * support (roving focus, typeahead, ESC), shortcuts shown as Kbd.
 */
export function DropdownMenu({ trigger, items, align = 'start', side = 'bottom' }: DropdownMenuProps) {
  return (
    <MenuPrimitive.Root>
      <MenuPrimitive.Trigger asChild>{trigger}</MenuPrimitive.Trigger>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Content className={styles.content} align={align} side={side} sideOffset={4}>
          {items.map((item, i) => (
            <MenuPrimitive.Item
              key={i}
              className={styles.item}
              data-destructive={item.destructive ? '' : undefined}
              disabled={item.disabled}
              onSelect={item.onSelect}
            >
              {item.icon ? <span className={styles.itemIcon} aria-hidden>{item.icon}</span> : null}
              <span className={styles.itemLabel}>{item.label}</span>
              {item.shortcut ? <Kbd className={styles.itemShortcut}>{item.shortcut}</Kbd> : null}
            </MenuPrimitive.Item>
          ))}
        </MenuPrimitive.Content>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}
