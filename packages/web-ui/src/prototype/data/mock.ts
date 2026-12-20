/**
 * Prototype-facing view models.
 *
 * The uploaded prototype originally kept demo records in this module. The
 * records are intentionally gone: pages now receive real server data through
 * real-data.tsx. The filename is retained so the prototype component imports
 * and DOM structure stay stable while only the data source changes.
 */

export function relTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diff)) return '—';
  const min = Math.floor(Math.max(0, diff) / 60_000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} 小时前`;
  const d = Math.floor(h / 24);
  if (d === 1) return '昨天';
  if (d < 30) return `${d} 天前`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo} 个月前`;
  return `${Math.floor(mo / 12)} 年前`;
}

export type ContentType = 'md' | 'html';

export interface MemoryDoc {
  id: string;
  title: string;
  path: string;
  contentType: ContentType;
  tags: string[];
  updatedAt: string;
  starred: boolean;
  author: string;
  body?: string;
}

export interface FolderNode {
  id?: string;
  name: string;
  path: string;
  count: number;
  children?: FolderNode[];
}

export interface UserBucket {
  name: string;
  email: string;
  docs: number;
  recent7d: number;
  topDirs: string[];
  bots: string[];
}

export type SkillVisibility = 'private' | 'published' | 'shared';

export interface Skill {
  name: string;
  version: string;
  visibility: SkillVisibility;
  description: string;
  author: string;
  ownerBot: string;
  tags: string[];
  installs: number;
  updatedAt: string;
}

export type T5TStatus = 'ok' | 'warn' | 'danger' | 'terminated' | 'unknown';

export interface T5TBottleneck {
  text: string;
  stalledDays: number;
  markedBy: string;
  linkedTodo?: string;
}

export interface T5TAcceptance {
  text: string;
  done: boolean;
  doneAt?: string;
  evidence?: string;
}

export interface T5TTodo {
  id: string;
  no: number;
  text: string;
  done: boolean;
}

export interface T5TWipCard {
  id: string;
  title: string;
  no: string;
  column: 'queued' | 'doing' | 'done';
  acceptor: string;
  updatedAt: string;
}

export interface T5TEvent {
  id: string;
  time: string;
  timeLabel: string;
  type: 'comment' | 'change' | 'done' | 'question';
  text: string;
  projectSlug: string;
}

export interface T5TComment {
  id: string;
  author: string;
  authorType: 'user' | 'agent';
  time: string;
  body: string;
}

export interface T5TProject {
  slug: string;
  name: string;
  goal: string;
  owner: string | null;
  status: T5TStatus;
  updatedAt: string;
  parentSlug?: string;
  unresolvedBlockers: number;
  bottleneck?: T5TBottleneck;
  acceptance: T5TAcceptance[];
  todos: T5TTodo[];
  wip: T5TWipCard[];
  clicks: number;
  lastClickAt: string;
  createdAt: string;
  terminationCondition?: string;
  terminatedAt?: string;
  terminationReason?: string;
  comments: T5TComment[];
  collaborators: Array<{
    id: string;
    type: 'user' | 'agent';
    role: '负责人' | '验收人' | '协作者' | 'Agent';
  }>;
  linkedMemory: Array<{ title: string; path: string }>;
}

export type Engine = 'codex-cli' | 'kimi-code' | 'antigravity';

export interface AgentEntry {
  name: string;
  owner: string;
  description: string;
  visibility: 'public' | 'private';
  online: boolean;
  lastSeen: string;
  engine: Engine;
  model: string;
}

export interface ChatSession {
  id: string;
  kind: 'agent' | 'user' | 'group';
  name: string;
  unread: number;
  lastMessage: string;
  lastTime: string;
  running: boolean;
  online: boolean;
  engine: Engine;
  model: string;
  participants: string[];
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'agent' | 'system';
  author: string;
  text: string;
  time: string;
  readReceipt?: string;
}

export interface CliToken {
  id: string;
  masked: string;
  note: string;
  createdLabel: string;
}
