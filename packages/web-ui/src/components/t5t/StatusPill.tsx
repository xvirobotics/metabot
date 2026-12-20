import { Badge, type BadgeTone } from '../../ui';
import type { ProjectStatus } from '../../lib/api';

const TONE: Record<ProjectStatus, BadgeTone> = {
  green: 'success',
  yellow: 'warning',
  red: 'error',
  killed: 'default',
  archived: 'default',
  unknown: 'outline',
};

/** Project status chip — Badge tone + dot; the status text rides alongside
    the hue (never hue alone, §3.1). 'unknown' shows nothing when compact. */
export function StatusPill({ status, showUnknown = false }: { status: ProjectStatus; showUnknown?: boolean }) {
  if (status === 'unknown' && !showUnknown) return null;
  return (
    <Badge tone={TONE[status]} dot>
      {status}
    </Badge>
  );
}

export const WIP_STATUS_TONE: Record<'queued' | 'doing' | 'done', BadgeTone> = {
  doing: 'info',
  queued: 'warning',
  done: 'success',
};
