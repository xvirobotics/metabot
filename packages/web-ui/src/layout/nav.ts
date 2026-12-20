import type { LucideIcon } from 'lucide-react';
import {
  Bot,
  KanbanSquare,
  LayoutDashboard,
  LibraryBig,
  MessageSquare,
  Package,
  Settings,
  Target,
} from 'lucide-react';

/* ============================================================
   nav.ts — the sidebar's item inventory, shared with the ⌘K palette
   (palette navigation actions are generated from this list, so nav
   and palette can never drift apart).
   ============================================================ */

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** react-router `end` — Overview matches only exactly '/'. */
  end?: boolean;
  /** Unread store key feeding the right-side badge (chat only so far). */
  unreadKey?: string;
}

export interface NavGroup {
  /** null = ungrouped top items; labels render with the ds-eyebrow grade. */
  label: string | null;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: null,
    items: [{ to: '/', label: 'Overview', icon: LayoutDashboard, end: true }],
  },
  {
    label: 'Workspace',
    items: [
      { to: '/chat', label: 'Chat', icon: MessageSquare, unreadKey: 'chat' },
      { to: '/t5t', label: 'T5T', icon: KanbanSquare },
      { to: '/milestone-1', label: 'Milestone-1', icon: Target },
      { to: '/memory', label: 'Memory', icon: LibraryBig },
    ],
  },
  {
    label: 'Manage',
    items: [
      { to: '/skills', label: 'Skills', icon: Package },
      { to: '/agents', label: 'Agents', icon: Bot },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
