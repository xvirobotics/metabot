import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './Button';
import styles from './Dialog.module.css';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Optional trigger element; wiring it here keeps trigger/content paired. */
  trigger?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}

/**
 * Radix Dialog with the design system applied: dimmed overlay, focus trap,
 * ESC / outside-click close, title + description wired for a11y, and a close
 * button in the corner. Focus returns to the invoking element on close.
 */
export function Dialog({ open, onOpenChange, title, description, trigger, children, footer }: DialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      {trigger ? <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger> : null}
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={styles.overlay} />
        <DialogPrimitive.Content
          className={styles.content}
          // Explicit undefined: the documented opt-out of Radix's
          // missing-description warning when no description is rendered.
          // When a description IS rendered Radix wires its id automatically.
          aria-describedby={undefined}
        >
          <div className={styles.header}>
            <DialogPrimitive.Title className={styles.title}>{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className={styles.description}>
                {description}
              </DialogPrimitive.Description>
            ) : null}
          </div>
          {children ? <div className={styles.body}>{children}</div> : null}
          {footer ? <div className={styles.footer}>{footer}</div> : null}
          <DialogPrimitive.Close className={styles.close} aria-label="Close dialog">
            <X size={16} aria-hidden />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export interface AlertDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Full-chain naming (§2.2.6): the button, this dialog title and the
      resulting toast must use the same verb. */
  confirmLabel: string;
  cancelLabel?: string;
  /** Destructive confirm variant — kill / delete flows. */
  destructive?: boolean;
  onConfirm: () => void;
  trigger?: ReactNode;
}

/**
 * Confirmation dialog for consequential actions. Confirms via Button,
 * closes first, then fires onConfirm so callers stay stateless.
 */
export function AlertDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  trigger,
}: AlertDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      trigger={trigger}
      footer={
        <>
          <DialogPrimitive.Close asChild>
            <Button variant="ghost">{cancelLabel}</Button>
          </DialogPrimitive.Close>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
