export const MILESTONE1_CHARTER_URL = '';
export const MILESTONE1_INVENTORY_PATH = '';

export const MILESTONE1_GOALS: string[] = [];

export interface Milestone1Project {
  key: string;
  name: string;
  owners: string[];
  status: string;
  summary: string;
  next: string;
  inventoryDate: string;
  sourcePath: string;
  optional?: boolean;
}

export interface Milestone1Workstream {
  id: string;
  name: string;
  projects: Milestone1Project[];
}

export const MILESTONE1_WORKSTREAMS: Milestone1Workstream[] = [];

export interface Milestone1Dependency {
  from: string;
  to: string;
  label: string;
}

export const MILESTONE1_DEPENDENCIES: Milestone1Dependency[] = [];

export interface Milestone1Kpi {
  label: string;
  target: string;
  current: string;
  unit?: string;
}

export const MILESTONE1_KPIS: Milestone1Kpi[] = [];
