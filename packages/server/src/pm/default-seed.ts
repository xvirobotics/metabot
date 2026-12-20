import type { DependencyType, KpiDirection } from './types.js';

export interface SeedMilestoneProject {
  slug: string;
  name: string;
  owners: string[];
  statusText: string;
  summary: string;
  nextStep: string;
  inventoryDate: string;
  sourcePath: string;
  optional?: boolean;
}

export interface SeedWorkstream {
  slug: string;
  name: string;
  projects: SeedMilestoneProject[];
}

export interface SeedMilestoneKpi {
  name: string;
  unit: string;
  baselineVal: number | null;
  currentVal: number | null;
  targetVal: number;
  direction: KpiDirection;
  note: string;
}

export interface SeedDependency {
  fromProject: string;
  toProject: string;
  depType: DependencyType;
  note: string;
}

/**
 * Personal Edition ships with no pre-seeded company roadmap or milestones.
 * Create your own milestones and projects via the Web UI or `metabot projects`.
 */
export const DEFAULT_MILESTONE_1_SEED: null = null;
