/* ============================================================
   MemoryLayout — the memory workspace's local two-level layout:
   local sidebar (quick links + FolderTree) beside the content area.
   The site-level sidebar/topbar/breadcrumb belong to AppShell (B4);
   this is only the page-local column (redesign §4.1 two-tier sidebars).

   ≤1024px the local sidebar collapses into a <details> disclosure above
   the content (native, keyboard-reachable) — the two app breakpoints
   (1024 / 640) come from AppShell's contract.

   ToastProvider is wrapped here so every memory surface (star, delete,
   create) can toast regardless of what the App root wires.
   ============================================================ */

import type { ReactNode } from 'react';
import { MemorySidebar } from '../MemorySidebar';
import type { TreeFocusRequest } from '../FolderTree';
import { ToastProvider } from '../../ui';
import styles from './MemoryLayout.module.css';

export type { TreeFocusRequest };

interface Props {
  activePath?: string;
  treeFocus?: TreeFocusRequest | null;
  children: ReactNode;
}

export function MemoryLayout({ activePath, treeFocus, children }: Props) {
  return (
    <ToastProvider>
      <div className={styles.layout}>
        <aside className={styles.side} aria-label="Memory navigation">
          <MemorySidebar activePath={activePath} focusRequest={treeFocus} />
        </aside>
        <details className={styles.sideDrawer}>
          <summary className={styles.sideDrawerSummary}>Folders</summary>
          <div className={styles.sideDrawerBody}>
            <MemorySidebar activePath={activePath} focusRequest={treeFocus} />
          </div>
        </details>
        <div className={styles.content}>{children}</div>
      </div>
    </ToastProvider>
  );
}
