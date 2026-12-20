import type { T5TProject, T5TStatus } from './mock';

export const STATUS_COLOR: Record<T5TStatus, string> = {
  ok: 'var(--ok)',
  warn: 'var(--warn)',
  danger: 'var(--danger)',
  terminated: 'var(--terminated)',
  unknown: 'var(--unknown)',
};

export const STATUS_ORDER: T5TStatus[] = ['ok', 'warn', 'danger', 'terminated', 'unknown'];

export interface T5TTreeNode {
  project: T5TProject;
  children: T5TTreeNode[];
}

export function buildT5TTree(projects: T5TProject[]): T5TTreeNode[] {
  const byParent = new Map<string | undefined, T5TProject[]>();
  for (const project of projects) {
    const key = project.parentSlug;
    byParent.set(key, [...(byParent.get(key) ?? []), project]);
  }
  const make = (project: T5TProject): T5TTreeNode => ({
    project,
    children: (byParent.get(project.slug) ?? []).map(make),
  });
  return (byParent.get(undefined) ?? []).map(make);
}

export interface AnomalyGroup {
  id: 'noOwner' | 'stalled' | 'terminationRisk' | 'noGoal' | 'blockerStalled';
  label: string;
  tone: 'danger' | 'warn';
  reason: (project: T5TProject) => string;
  projects: T5TProject[];
}

export type T5TTimelineType = 'comment' | 'change' | 'done' | 'question' | 'danger';

export interface DailyLogEntry {
  id: string;
  time: string;
  type: T5TTimelineType;
  text: string;
}

export interface DailyLogGroup {
  day: string;
  entries: DailyLogEntry[];
}

export interface MentionTarget {
  id: string;
  type: 'user' | 'agent';
  sub: string;
}
