import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Bot, FileText, KanbanSquare, Package } from 'lucide-react';
import { entityLabel, parseEntityRef, resolveRoute, type EntityKind, type EntityRef } from '../lib/entityref';
import { Badge, cn } from '../ui';
import styles from './EntityRefChip.module.css';

/* ============================================================
   EntityRefChip — the visual twin of lib/entityref.ts: one chip for
   'memory:' / 'skill:' / 't5t:' / 'agent:' references, shared by the
   ⌘K palette, search results and upcoming chat @-mentions (§4.3).
   ============================================================ */

const KIND_ICON: Record<EntityKind, ReactNode> = {
  memory: <FileText size={12} aria-hidden />,
  skill: <Package size={12} aria-hidden />,
  t5t: <KanbanSquare size={12} aria-hidden />,
  agent: <Bot size={12} aria-hidden />,
};

export function EntityRefChip({
  er,
  parsed,
  label,
  className,
}: {
  /** Raw ref string ('memory:/notes/x'…) — parsed internally. */
  er?: string;
  /** Or an already-parsed ref (`er` wins when both are set). */
  parsed?: EntityRef;
  /** Override the visible label (defaults to the ref value). */
  label?: ReactNode;
  className?: string;
}) {
  const entity = er !== undefined ? parseEntityRef(er) : (parsed ?? null);
  if (!entity) {
    // Unparseable input still renders as a plain badge — callers composing
    // user text must never crash on a malformed ref.
    return (
      <Badge tone="outline" className={className}>
        {label ?? er ?? ''}
      </Badge>
    );
  }
  return (
    <Link to={resolveRoute(entity)} className={styles.link}>
      <Badge tone="outline" className={cn(styles.chip, className)}>
        <span className={styles.icon} aria-hidden>
          {KIND_ICON[entity.kind]}
        </span>
        {label ?? entityLabel(entity)}
      </Badge>
    </Link>
  );
}
